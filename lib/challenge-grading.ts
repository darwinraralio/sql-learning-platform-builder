import type { PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { validateStudentSelect } from '@/lib/sql-security'

function canonicalize(columns: string[], rows: Record<string, unknown>[]) {
  const sortedColumns = columns.map((column) => column.trim().toLowerCase()).sort()
  const normalizedRows = rows.map((row) => sortedColumns.map((column) => {
    const key = Object.keys(row).find((candidate) => candidate.trim().toLowerCase() === column)
    const value = key === undefined ? null : row[key]
    return value instanceof Date ? value.toISOString() : value
  })).map((row) => JSON.stringify(row)).sort()
  return { columns: sortedColumns, rows: normalizedRows }
}

export async function compareStudentQuery(input: unknown, referenceQuery: string) {
  const studentQuery = validateStudentSelect(input)
  const client = await pool.connect()
  try {
    await client.query('BEGIN TRANSACTION READ ONLY')
    await client.query('SET LOCAL ROLE northstar_sql_student')
    await client.query("SET LOCAL statement_timeout = '5s'")
    const student = await client.query(`SELECT * FROM (${studentQuery}) AS _student_result LIMIT 501`)
    const reference = await client.query(`SELECT * FROM (${validateStudentSelect(referenceQuery)}) AS _reference_result LIMIT 501`)
    const studentResult = canonicalize(student.fields.map((field) => field.name), student.rows)
    const referenceResult = canonicalize(reference.fields.map((field) => field.name), reference.rows)
    const sameColumns = JSON.stringify(studentResult.columns) === JSON.stringify(referenceResult.columns)
    const complete = student.rows.length <= 500 && reference.rows.length <= 500
    const correct = sameColumns && complete && JSON.stringify(studentResult.rows) === JSON.stringify(referenceResult.rows)
    await client.query('ROLLBACK')
    return { correct, truncated: !complete }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}
