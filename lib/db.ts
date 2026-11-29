import { Pool, type PoolClient, type QueryResultRow } from 'pg'

const globalForPostgres = globalThis as typeof globalThis & { postgresPool?: Pool }

export const pool = globalForPostgres.postgresPool ?? new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
})

if (process.env.NODE_ENV !== 'production') globalForPostgres.postgresPool = pool

export function quoteIdentifier(identifier: string) {
  return `"${identifier.replaceAll('"', '""')}"`
}

export async function inReadOnlyTransaction<T extends QueryResultRow = QueryResultRow>(
  client: PoolClient,
  sql: string,
) {
  await client.query('BEGIN TRANSACTION READ ONLY')
  try {
    await client.query('SET LOCAL ROLE northstar_sql_student')
    await client.query("SET LOCAL statement_timeout = '5s'")
    const result = await client.query<T>(sql)
    await client.query('ROLLBACK')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  }
}

export function publicError(error: unknown) {
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : ''
  if (code === '42601') return 'There is a SQL syntax issue. Check commas, quotes, and clause order.'
  if (code === '42703') return 'A column in this query was not found. Check the column names in the schema explorer.'
  if (code === '42P01') return 'A table in this query was not found. Check the table names in the schema explorer.'
  if (code === '57014') return 'This query took too long. Try narrowing the results or simplifying the query.'
  if (code === '23503') return 'That record references a related row that does not exist.'
  if (code === '23505') return 'A record with that unique value already exists.'
  if (code.startsWith('22')) return 'One of the values is not in the format expected by its column.'
  return 'The database could not run that request. Check the query and try again.'
}
