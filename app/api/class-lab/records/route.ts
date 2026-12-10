import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { pool, publicError, quoteIdentifier } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const identifierPattern = /^[a-z_][a-z0-9_]{0,62}$/i

type JsonObject = Record<string, unknown>
type ColumnMetadata = { name: string; nullable: boolean; primaryKey: boolean }
type Mutation = 'update' | 'delete'

class RequestProblem extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeName(value: unknown, label: string) {
  if (typeof value !== 'string' || !identifierPattern.test(value)) {
    throw new RequestProblem(`Choose a valid ${label}.`, 400)
  }
  return value.toLowerCase()
}

function validateValue(value: unknown, label: string) {
  if (value === null || typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.length <= 10_000) return value
  throw new RequestProblem(`${label} must be text, a number, TRUE/FALSE, or NULL.`, 400)
}

function hasSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

async function parseBody(request: Request) {
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 16_384) throw new RequestProblem('Row changes must be smaller than 16 KB.', 413)

  let parsed: unknown
  try {
    const rawBody = await request.text()
    if (rawBody.length > 16_384) throw new RequestProblem('Row changes must be smaller than 16 KB.', 413)
    parsed = JSON.parse(rawBody)
  } catch (error) {
    if (error instanceof RequestProblem) throw error
    throw new RequestProblem('Send a valid row change request.', 400)
  }

  if (!isObject(parsed)) throw new RequestProblem('Send a valid row change request.', 400)
  return parsed
}

async function getTableMetadata(client: PoolClient, table: string) {
  const result = await client.query(
    `SELECT c.column_name, c.is_nullable
     FROM information_schema.tables AS t
     JOIN information_schema.columns AS c
       ON c.table_catalog = t.table_catalog
      AND c.table_schema = t.table_schema
      AND c.table_name = t.table_name
     WHERE t.table_schema = 'class_lab'
       AND t.table_name = $1
       AND t.table_type = 'BASE TABLE'
     ORDER BY c.ordinal_position`,
    [table],
  )

  if (!result.rows.length) throw new RequestProblem('That table is not available in class_lab.', 404)

  const primaryKeyResult = await client.query(
    `SELECT kcu.column_name
     FROM information_schema.table_constraints AS tc
     JOIN information_schema.key_column_usage AS kcu
       ON kcu.constraint_catalog = tc.constraint_catalog
      AND kcu.constraint_schema = tc.constraint_schema
      AND kcu.constraint_name = tc.constraint_name
      AND kcu.table_catalog = tc.table_catalog
      AND kcu.table_schema = tc.table_schema
      AND kcu.table_name = tc.table_name
     WHERE tc.table_schema = 'class_lab'
       AND tc.table_name = $1
       AND tc.constraint_type = 'PRIMARY KEY'
     ORDER BY kcu.ordinal_position`,
    [table],
  )
  const primaryKeys = primaryKeyResult.rows.map((row) => String(row.column_name))
  const columns: ColumnMetadata[] = result.rows.map((row) => ({
    name: String(row.column_name),
    nullable: row.is_nullable === 'YES',
    primaryKey: primaryKeys.includes(String(row.column_name)),
  }))

  if (!primaryKeys.length) {
    throw new RequestProblem('This table has no primary key, so records cannot be safely updated or deleted.', 422)
  }
  return { columns, primaryKeys }
}

function getKeyValues(keyValue: unknown, primaryKeys: string[]) {
  if (!isObject(keyValue)) throw new RequestProblem('The selected row key is missing.', 400)
  const keys = Object.keys(keyValue)
  if (keys.length !== primaryKeys.length || primaryKeys.some((name) => !Object.hasOwn(keyValue, name))) {
    throw new RequestProblem('The selected row key does not match this table.', 400)
  }

  return primaryKeys.map((name) => {
    const value = validateValue(keyValue[name], `Key ${name}`)
    if (value === null) throw new RequestProblem('Primary key values cannot be NULL.', 400)
    return value
  })
}

async function mutateRecord(request: Request, mutation: Mutation) {
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'This request must come from the class lab.' }, { status: 403 })
  }

  let body: JsonObject
  try {
    body = await parseBody(request)
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Send a valid row change request.' },
      { status: error instanceof RequestProblem ? error.status : 400 },
    )
  }

  let table: string
  let requestedValues: Array<{ name: string; value: string | number | boolean | null }> = []
  try {
    table = normalizeName(body.table, 'table inside class_lab')
    if (!isObject(body.key)) throw new RequestProblem('The selected row key is missing.', 400)
    if (mutation === 'update' && !isObject(body.values)) {
      throw new RequestProblem('Choose at least one field to update.', 400)
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Check the row change request.' },
      { status: error instanceof RequestProblem ? error.status : 400 },
    )
  }

  let client: PoolClient | undefined
  let transactionOpen = false
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    transactionOpen = true
    await client.query("SET LOCAL statement_timeout = '5s'")

    const setting = await client.query(
      'SELECT allow_student_row_changes FROM public.class_lab_settings WHERE id = 1 FOR SHARE',
    )
    if (!setting.rows[0]?.allow_student_row_changes) {
      throw new RequestProblem('The instructor has turned off student record changes.', 403)
    }

    await client.query('SET LOCAL ROLE class_lab_student')
    const { columns, primaryKeys } = await getTableMetadata(client, table)
    const values = getKeyValues(body.key, primaryKeys)

    const validColumns = new Map(columns.map((column) => [column.name, column]))
    if (mutation === 'update') {
      const rawValues = body.values as JsonObject
      const entries = Object.entries(rawValues)
      if (!entries.length) throw new RequestProblem('Choose at least one field to update.', 400)
      requestedValues = entries.map(([rawName, value]) => {
        const name = normalizeName(rawName, 'column')
        const column = validColumns.get(name)
        if (!column || column.primaryKey) throw new RequestProblem('Primary key and unknown columns cannot be changed.', 400)
        if (value === null && !column.nullable) throw new RequestProblem(`${name} cannot be NULL.`, 400)
        return { name, value: validateValue(value, name) }
      })
    }

    const whereSql = primaryKeys
      .map((name, index) => `${quoteIdentifier(name)} = $${requestedValues.length + index + 1}`)
      .join(' AND ')
    const parameters = [
      ...requestedValues.map((entry) => entry.value),
      ...values,
    ]
    const tableSql = `class_lab.${quoteIdentifier(table)}`

    if (mutation === 'update') {
      const setSql = requestedValues
        .map((entry, index) => `${quoteIdentifier(entry.name)} = $${index + 1}`)
        .join(', ')
      const result = await client.query(
        `UPDATE ${tableSql} SET ${setSql} WHERE ${whereSql} RETURNING ${primaryKeys.map(quoteIdentifier).join(', ')}`,
        parameters,
      )
      if (!result.rowCount) throw new RequestProblem('That row is no longer available. Refresh the table and try again.', 404)
      await client.query('COMMIT')
      transactionOpen = false
      return NextResponse.json({ message: `Record updated in ${table}.` })
    }

    const deleteResult = await client.query(
      `DELETE FROM ${tableSql} WHERE ${primaryKeys.map((name, index) => `${quoteIdentifier(name)} = $${index + 1}`).join(' AND ')} RETURNING ${primaryKeys.map(quoteIdentifier).join(', ')}`,
      values,
    )
    if (!deleteResult.rowCount) throw new RequestProblem('That row is no longer available. Refresh the table and try again.', 404)
    await client.query('COMMIT')
    transactionOpen = false
    return NextResponse.json({ message: `Record deleted from ${table}.` })
  } catch (error) {
    if (transactionOpen) await client?.query('ROLLBACK').catch(() => undefined)
    const status = error instanceof RequestProblem ? error.status : 422
    const message = error instanceof RequestProblem ? error.message : publicError(error)
    return NextResponse.json({ error: message }, { status })
  } finally {
    client?.release()
  }
}

export async function PATCH(request: Request) {
  if (!await isModuleEnabled('classLab')) return NextResponse.json({ error: 'Class Lab is currently hidden.' }, { status: 404 })
  return mutateRecord(request, 'update')
}

export async function DELETE(request: Request) {
  if (!await isModuleEnabled('classLab')) return NextResponse.json({ error: 'Class Lab is currently hidden.' }, { status: 404 })
  return mutateRecord(request, 'delete')
}
