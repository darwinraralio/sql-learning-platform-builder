import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { pool, publicError, quoteIdentifier } from '@/lib/db'
import { beginClassLabTransaction, ensureClassLabSchema } from '@/lib/class-lab-db'
import { isDefaultClassLabValue, parseClassLabStatement } from '@/lib/class-lab-sql'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const maxTables = 50
const maxRowsPerTable = 200

class RequestProblem extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

function safeExecutionError(error: unknown) {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : ''
  if (code === '42P07') return 'That table already exists. Choose a new name or use CREATE TABLE IF NOT EXISTS.'
  if (code === '42P01') return 'That class_lab table was not found. Refresh the table list and check its name.'
  if (code === '42501') return 'That request is not permitted. Student SQL can only create or insert inside class_lab.'
  if (code === '23505') return 'A row with that unique value already exists.'
  if (code === '23502') return 'A required column is missing a value.'
  if (code === '57014') return 'The query took longer than five seconds. Narrow the results or simplify the query.'
  return publicError(error)
}

function isRequestError(error: unknown): error is Error {
  return error instanceof Error && !('code' in error)
}

async function executeCreate(client: PoolClient, statement: Extract<ReturnType<typeof parseClassLabStatement>, { action: 'create' }>) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('northstar.class_lab.writes'))")
  const exists = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'class_lab' AND table_name = $1 AND table_type = 'BASE TABLE'
     ) AS exists`,
    [statement.table],
  )
  if (exists.rows[0]?.exists) {
    if (statement.ifNotExists) return { message: `Table ${statement.table} already exists; it was left unchanged.`, rowCount: 0 }
    const error = new Error('That table already exists.') as Error & { code: string }
    error.code = '42P07'
    throw error
  }

  const tableCount = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM information_schema.tables
     WHERE table_schema = 'class_lab' AND table_type = 'BASE TABLE'`,
  )
  if (tableCount.rows[0]?.count >= maxTables) {
    throw new Error(`This class_lab schema has reached its ${maxTables}-table limit. Ask the instructor to reset the lab.`)
  }

  await client.query(statement.sql)
  return { message: `Table ${statement.table} was created in class_lab.`, rowCount: 0 }
}

async function executeInsert(client: PoolClient, statement: Extract<ReturnType<typeof parseClassLabStatement>, { action: 'insert' }>, groupLabel: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('northstar.class_lab.writes'))")
  const tableExists = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'class_lab' AND table_name = $1 AND table_type = 'BASE TABLE'
     ) AS exists`,
    [statement.table],
  )
  if (!tableExists.rows[0]?.exists) {
    throw new Error(`Table ${statement.table} was not found in class_lab. Create it first or choose it from the table list.`)
  }

  const tableName = `class_lab.${quoteIdentifier(statement.table)}`
  await client.query(`LOCK TABLE ${tableName} IN EXCLUSIVE MODE`)
  const currentRows = await client.query(
    `SELECT COUNT(*)::int AS count
     FROM (SELECT 1 FROM ${tableName} LIMIT ${maxRowsPerTable + 1}) AS bounded_rows`,
  )
  const count = Number(currentRows.rows[0]?.count ?? 0)
  if (count + statement.rowCount > maxRowsPerTable) {
    throw new Error(`Each class_lab table is limited to ${maxRowsPerTable} rows. The insert was not applied.`)
  }

  const columnResult = await client.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'class_lab' AND table_name = $1
     ORDER BY ordinal_position`,
    [statement.table],
  )
  const allColumns = columnResult.rows.map((row) => String(row.column_name))
  const hasGroupLabelColumn = allColumns.includes('group_label')
  if (groupLabel && !hasGroupLabelColumn) {
    throw new Error('This table was created before group labels were enabled. Create a new class_lab table to store labels with rows.')
  }

  const userColumns = statement.defaultValues ? [] : statement.columns ?? allColumns.filter((column) => column !== 'group_label')
  const availableColumns = new Set(allColumns.filter((column) => column !== 'group_label'))
  if (userColumns.some((column) => !availableColumns.has(column))) {
    throw new Error('An INSERT column was not found in this class_lab table.')
  }
  if (!statement.defaultValues && statement.rows.some((row) => row.length !== userColumns.length)) {
    throw new Error('The number of values must match the table columns or INSERT column list.')
  }

  const includeLabel = Boolean(groupLabel)
  const finalColumns = includeLabel ? [...userColumns, 'group_label'] : userColumns
  const parameters: Array<string | boolean | null> = []
  const valueSql = statement.rows.map((row) => {
    const cells = row.map((value) => {
      if (isDefaultClassLabValue(value)) return 'DEFAULT'
      parameters.push(value)
      return `$${parameters.length}`
    })
    if (includeLabel) {
      parameters.push(groupLabel)
      cells.push(`$${parameters.length}`)
    }
    return `(${cells.join(', ')})`
  }).join(', ')
  const insertSql = statement.defaultValues && !includeLabel
    ? `INSERT INTO ${tableName} DEFAULT VALUES`
    : `INSERT INTO ${tableName} (${finalColumns.map(quoteIdentifier).join(', ')}) VALUES ${valueSql}`
  const result = await client.query(insertSql, parameters)
  return {
    message: `${result.rowCount ?? statement.rowCount} ${result.rowCount === 1 ? 'row' : 'rows'} added to ${statement.table}.`,
    rowCount: result.rowCount ?? statement.rowCount,
  }
}

async function executeMutation(client: PoolClient, statement: Extract<ReturnType<typeof parseClassLabStatement>, { action: 'update' | 'delete' }>) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('northstar.class_lab.writes'))")
  const metadata = await client.query(
    `SELECT c.column_name,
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
     WHERE t.table_schema = 'class_lab' AND t.table_name = $1 AND t.table_type = 'BASE TABLE'`,
    [statement.table],
  )
  if (!metadata.rows.length) throw new RequestProblem('That class_lab table was not found. Check the table name.', 404)
  const primaryKeys = metadata.rows.filter((row) => row.primary_key === true).map((row) => String(row.column_name))
  const writableColumns = new Set(metadata.rows.map((row) => String(row.column_name)))
  if (!(statement.action === 'delete' && statement.unfiltered) && (primaryKeys.length !== 1 || primaryKeys[0] !== statement.whereColumn)) {
    throw new RequestProblem('For safety, UPDATE and filtered DELETE must target a table with one primary key and match that key in the WHERE clause.', 400)
  }

  const tableSql = `class_lab.${quoteIdentifier(statement.table)}`
  if (statement.action === 'delete' && statement.unfiltered) {
    await client.query(`LOCK TABLE ${tableSql} IN EXCLUSIVE MODE`)
    const result = await client.query(`DELETE FROM ${tableSql}`)
    return { message: `Deleted ${result.rowCount ?? 0} rows from ${statement.table}.`, rowCount: result.rowCount ?? 0 }
  }
  const keyParameter = statement.action === 'update' ? statement.assignments.length + 1 : 1
  if (statement.action === 'update') {
    if (statement.assignments.some(({ column }) => !writableColumns.has(column) || column === statement.whereColumn || column === 'group_label')) {
      throw new RequestProblem('UPDATE can change existing non-key columns only. group_label is managed by the lab.', 400)
    }
    const setSql = statement.assignments.map(({ column }, index) => `${quoteIdentifier(column)} = $${index + 1}`).join(', ')
    const parameters = [...statement.assignments.map(({ value }) => value), statement.whereValue]
    const result = await client.query(
      `UPDATE ${tableSql} SET ${setSql} WHERE ${quoteIdentifier(statement.whereColumn)} = $${keyParameter} RETURNING ${quoteIdentifier(statement.whereColumn)}`,
      parameters,
    )
    return { message: `Updated ${result.rowCount ?? 0} row in ${statement.table}.`, rowCount: result.rowCount ?? 0 }
  }

  const result = await client.query(
    `DELETE FROM ${tableSql} WHERE ${quoteIdentifier(statement.whereColumn)} = $1 RETURNING ${quoteIdentifier(statement.whereColumn)}`,
    [statement.whereValue],
  )
  return { message: `Deleted ${result.rowCount ?? 0} row from ${statement.table}.`, rowCount: result.rowCount ?? 0 }
}

async function executeSelect(client: PoolClient, sql: string, params: Array<string | boolean | null> = []) {
  const result = await client.query(`SELECT * FROM (${sql}) AS _class_lab_result LIMIT 201`, params)
  const rows = result.rows.slice(0, 200)
  return {
    message: `Query completed with ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}.`,
    rowCount: rows.length,
    columns: result.fields.map((field) => field.name),
    rows,
    truncated: result.rows.length > 200,
  }
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (contentLength > 16_384) return NextResponse.json({ error: 'SQL requests must be smaller than 16 KB.' }, { status: 413 })

  let body: { sql?: unknown; label?: unknown; params?: unknown; allowUnfilteredDelete?: unknown }
  try {
    const rawBody = await request.text()
    if (rawBody.length > 16_384) return NextResponse.json({ error: 'SQL requests must be smaller than 16 KB.' }, { status: 413 })
    const parsed: unknown = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Send a JSON object with a SQL statement.' }, { status: 400 })
    }
    body = parsed as { sql?: unknown; label?: unknown; params?: unknown; allowUnfilteredDelete?: unknown }
  } catch {
    return NextResponse.json({ error: 'Send a valid JSON request.' }, { status: 400 })
  }

  let statement
  try {
    statement = parseClassLabStatement(body?.sql, body?.params, { allowUnfilteredDelete: body?.allowUnfilteredDelete === true })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Check the SQL statement and try again.' }, { status: 400 })
  }

  if (typeof body.label === 'string' && body.label.trim().length > 48) {
    return NextResponse.json({ error: 'Group labels must be 48 characters or shorter.' }, { status: 400 })
  }
  const groupLabel = typeof body.label === 'string'
    ? body.label.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 48)
    : ''

  let client: PoolClient | undefined
  let transactionOpen = false
  try {
    await ensureClassLabSchema()
    client = await pool.connect()
    const isMutation = statement.action === 'insert' || statement.action === 'update' || statement.action === 'delete'
    if (isMutation) {
      await client.query('BEGIN')
      transactionOpen = true
      await client.query("SET LOCAL statement_timeout = '5s'")
      const setting = await client.query('SELECT allow_student_row_changes FROM public.class_lab_settings WHERE id = 1 FOR SHARE')
      if (!setting.rows[0]?.allow_student_row_changes) throw new RequestProblem('The instructor has turned off student record changes.', 403)
      await client.query('SET LOCAL ROLE class_lab_student')
      await client.query('SET LOCAL search_path TO class_lab, public')
    } else {
      await beginClassLabTransaction(client, statement.action === 'select')
      transactionOpen = true
    }

    const startedAt = performance.now()
    let result: Record<string, unknown>
    if (statement.action === 'create') {
      result = await executeCreate(client, statement)
    } else if (statement.action === 'insert') {
      result = await executeInsert(client, statement, groupLabel)
    } else if (statement.action === 'update' || statement.action === 'delete') {
      result = await executeMutation(client, statement)
    } else {
      result = await executeSelect(client, statement.sql, statement.params)
    }

    await client.query('COMMIT')
    transactionOpen = false
    return NextResponse.json({
      ...result,
      action: statement.action,
      table: statement.action === 'select' ? null : statement.table,
      groupLabel: groupLabel || null,
      executionMs: Math.round((performance.now() - startedAt) * 100) / 100,
    })
  } catch (error) {
    if (transactionOpen) await client?.query('ROLLBACK').catch(() => undefined)
    const message = isRequestError(error) ? error.message : safeExecutionError(error)
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : ''
    const status = error instanceof RequestProblem ? error.status : code === '42P07' ? 409 : isRequestError(error) ? 400 : 422
    return NextResponse.json({ error: message }, { status })
  } finally {
    client?.release()
  }
}
