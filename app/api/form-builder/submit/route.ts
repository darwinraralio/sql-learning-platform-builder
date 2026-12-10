import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { pool, publicError, quoteIdentifier } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const identifierPattern = /^[a-z_][a-z0-9_]{0,62}$/i
const maxRowsPerTable = 200

class RequestProblem extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

function normalizeIdentifier(value: unknown, label: string) {
  if (typeof value !== 'string' || !identifierPattern.test(value)) throw new RequestProblem(`Choose a valid ${label}.`, 400)
  return value.toLowerCase()
}

export async function POST(request: Request) {
  if (!await isModuleEnabled('formDesigner')) return NextResponse.json({ error: 'Form Designer is currently hidden.' }, { status: 404 })
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'This request must come from the form designer.' }, { status: 403 })

  let body: unknown
  try {
    const raw = await request.text()
    if (raw.length > 16_384) return NextResponse.json({ error: 'Form submissions must be smaller than 16 KB.' }, { status: 413 })
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Send a valid form submission.' }, { status: 400 })
  }
  if (!isObject(body) || !isObject(body.values)) return NextResponse.json({ error: 'Send a valid form submission.' }, { status: 400 })

  let table: string
  let values: Array<{ name: string; value: string }>
  try {
    table = normalizeIdentifier(body.table, 'class_lab table')
    const entries = Object.entries(body.values)
    if (!entries.length || entries.length > 30) throw new RequestProblem('Map between one and 30 form fields to database columns.', 400)
    const seen = new Set<string>()
    values = entries.map(([rawName, value]) => {
      const name = normalizeIdentifier(rawName, 'column')
      if (seen.has(name)) throw new RequestProblem('Each database column can only be mapped once.', 400)
      seen.add(name)
      if (name === 'group_label' || typeof value !== 'string' || value.length > 2_000) {
        throw new RequestProblem(`The value for ${name} is not valid.`, 400)
      }
      return { name, value }
    })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Check the form fields.' }, { status: error instanceof RequestProblem ? error.status : 400 })
  }

  let client: PoolClient | undefined
  let transactionOpen = false
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    transactionOpen = true
    await client.query("SET LOCAL statement_timeout = '5s'")
    await client.query("SELECT pg_advisory_xact_lock(hashtext('northstar.class_lab.writes'))")

    const setting = await client.query('SELECT allow_student_row_changes FROM public.class_lab_settings WHERE id = 1 FOR SHARE')
    if (!setting.rows[0]?.allow_student_row_changes) throw new RequestProblem('The instructor has turned off student record changes.', 403)

    await client.query('SET LOCAL ROLE class_lab_student')
    await client.query('SET LOCAL search_path TO class_lab, public')
    const metadata = await client.query(
      `SELECT c.column_name, c.is_nullable, c.column_default, c.is_identity,
              EXISTS (
                SELECT 1 FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON kcu.constraint_catalog = tc.constraint_catalog
                 AND kcu.constraint_schema = tc.constraint_schema
                 AND kcu.constraint_name = tc.constraint_name
                 AND kcu.table_catalog = tc.table_catalog
                 AND kcu.table_schema = tc.table_schema
                 AND kcu.table_name = tc.table_name
                WHERE tc.table_schema = 'class_lab' AND tc.table_name = $1
                  AND tc.constraint_type = 'PRIMARY KEY' AND kcu.column_name = c.column_name
              ) AS primary_key
       FROM information_schema.tables t
       JOIN information_schema.columns c ON c.table_catalog = t.table_catalog
        AND c.table_schema = t.table_schema AND c.table_name = t.table_name
       WHERE t.table_schema = 'class_lab' AND t.table_name = $1 AND t.table_type = 'BASE TABLE'
       ORDER BY c.ordinal_position`,
      [table],
    )
    if (!metadata.rows.length) throw new RequestProblem('That table is not available in class_lab.', 404)

    const allowed = new Map<string, { nullable: boolean; hasDefault: boolean; primaryKey: boolean }>(metadata.rows.map((row) => [
      String(row.column_name),
      { nullable: row.is_nullable === 'YES', hasDefault: row.column_default !== null || row.is_identity === 'YES', primaryKey: row.primary_key === true },
    ]))
    for (const entry of values) {
      const column = allowed.get(entry.name)
      if (!column || column.primaryKey || entry.name === 'group_label') throw new RequestProblem(`${entry.name} cannot be written by this form.`, 400)
      if (!entry.value && !column.nullable && !column.hasDefault) throw new RequestProblem(`${entry.name} needs a value.`, 400)
    }
    const submittedNames = new Set(values.map((entry) => entry.name))
    for (const [name, column] of allowed) {
      if (!column.nullable && !column.hasDefault && !column.primaryKey && name !== 'group_label' && !submittedNames.has(name)) {
        throw new RequestProblem(`${name} is required by the selected table but is not mapped to this form.`, 400)
      }
    }

    const tableSql = `class_lab.${quoteIdentifier(table)}`
    await client.query(`LOCK TABLE ${tableSql} IN EXCLUSIVE MODE`)
    const count = await client.query(`SELECT COUNT(*)::int AS count FROM (SELECT 1 FROM ${tableSql} LIMIT ${maxRowsPerTable + 1}) AS bounded_rows`)
    if (Number(count.rows[0]?.count ?? 0) >= maxRowsPerTable) throw new RequestProblem(`This table is limited to ${maxRowsPerTable} records in the class lab.`, 409)

    const columns = values.map((entry) => entry.name)
    const parameters = values.map((entry) => entry.value)
    const placeholders = parameters.map((_, index) => `$${index + 1}`)
    const result = await client.query(
      `INSERT INTO ${tableSql} (${columns.map(quoteIdentifier).join(', ')}) VALUES (${placeholders.join(', ')})`,
      parameters,
    )
    await client.query('COMMIT')
    transactionOpen = false
    return NextResponse.json({ message: `Record added to ${table}.`, rowCount: result.rowCount ?? 1 })
  } catch (error) {
    if (transactionOpen) await client?.query('ROLLBACK').catch(() => undefined)
    const status = error instanceof RequestProblem ? error.status : 422
    const message = error instanceof RequestProblem ? error.message : publicError(error)
    return NextResponse.json({ error: message }, { status })
  } finally {
    client?.release()
  }
}
