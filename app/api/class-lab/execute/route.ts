import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import { pool, publicError, quoteIdentifier } from '@/lib/db'
import { beginClassLabTransaction, ensureClassLabSchema } from '@/lib/class-lab-db'
import { isDefaultClassLabValue, parseClassLabStatement } from '@/lib/class-lab-sql'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const maxTables = 50
const maxRowsPerTable = 200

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

async function executeSelect(client: PoolClient, sql: string) {
  const result = await client.query(`SELECT * FROM (${sql}) AS _class_lab_result LIMIT 201`)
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

  let body: { sql?: unknown; label?: unknown }
  try {
    const rawBody = await request.text()
    if (rawBody.length > 16_384) return NextResponse.json({ error: 'SQL requests must be smaller than 16 KB.' }, { status: 413 })
    const parsed: unknown = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Send a JSON object with a SQL statement.' }, { status: 400 })
    }
    body = parsed as { sql?: unknown; label?: unknown }
  } catch {
    return NextResponse.json({ error: 'Send a valid JSON request.' }, { status: 400 })
  }

  let statement
  try {
    statement = parseClassLabStatement(body?.sql)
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
    await beginClassLabTransaction(client, statement.action === 'select')
    transactionOpen = true

    const startedAt = performance.now()
    let result: Record<string, unknown>
    if (statement.action === 'create') {
      result = await executeCreate(client, statement)
    } else if (statement.action === 'insert') {
      result = await executeInsert(client, statement, groupLabel)
    } else {
      result = await executeSelect(client, statement.sql)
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
    const status = code === '42P07' ? 409 : isRequestError(error) ? 400 : 422
    return NextResponse.json({ error: message }, { status })
  } finally {
    client?.release()
  }
}
