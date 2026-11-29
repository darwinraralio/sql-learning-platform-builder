import type { PoolClient } from 'pg'
import { inReadOnlyTransaction } from '@/lib/db'

const BLOCKED_SQL = /\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|MERGE|COPY|CALL|DO|EXECUTE|PREPARE|DEALLOCATE|VACUUM|ANALYZE|REFRESH|REINDEX|CLUSTER|COMMENT|SECURITY|INTO|SET|RESET|SHOW|LOCK|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|DECLARE|FETCH|MOVE|CLOSE|LISTEN|NOTIFY|UNLISTEN)\b/i
const BLOCKED_FUNCTIONS = /\b(?:pg_sleep|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_logdir_ls|pg_terminate_backend|pg_cancel_backend|pg_advisory_[a-z_]+|nextval|setval|lo_import|lo_export|dblink[a-z_]*)\s*\(/i

export function validateStudentSelect(input: unknown): string {
  if (typeof input !== 'string' || input.trim().length === 0) throw new Error('Write a SELECT query before running it.')
  const sql = input.trim()
  if (sql.length > 10_000) throw new Error('Queries must be shorter than 10,000 characters.')
  if (/[;]|--|\/\*|\*\//.test(sql)) throw new Error('Use one SQL statement without semicolons or comments.')
  if (!/^(SELECT|WITH)\b/i.test(sql)) throw new Error('Student queries can only start with SELECT or WITH.')
  const scan = sql.replace(/'(?:''|[^'])*'/g, "''").replace(/"(?:""|[^"])*"/g, '""')
  if (BLOCKED_SQL.test(scan)) throw new Error('Only read-only SELECT queries are allowed in the student workspace.')
  if (BLOCKED_FUNCTIONS.test(scan) || /\bFOR\s+(?:UPDATE|SHARE|NO\s+KEY\s+UPDATE|KEY\s+SHARE)\b/i.test(scan)) {
    throw new Error('That operation is not available in the student workspace.')
  }
  return sql
}

export async function runStudentSelect(client: PoolClient, input: unknown) {
  const sql = validateStudentSelect(input)
  const result = await inReadOnlyTransaction(client, `SELECT * FROM (${sql}) AS _student_result LIMIT 501`)
  const truncated = result.rows.length > 500
  return {
    columns: result.fields.map((field) => field.name),
    rows: result.rows.slice(0, 500),
    rowCount: Math.min(result.rows.length, 500),
    truncated,
  }
}
