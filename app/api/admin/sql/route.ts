import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError } from '@/lib/db'
import { ensureStudentDatabaseRole } from '@/lib/student-role'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode to run instructor SQL.' }, { status: 401 })
  let client
  try {
    const body = await request.json()
    if (typeof body?.sql !== 'string' || !body.sql.trim() || body.sql.length > 20_000) {
      return NextResponse.json({ error: 'Enter one SQL statement under 20,000 characters.' }, { status: 400 })
    }
    const sql = body.sql.trim()
    if (/[;]|--|\/\*|\*\//.test(sql)) {
      return NextResponse.json({ error: 'Run one statement at a time, without semicolons or SQL comments.' }, { status: 400 })
    }
    if (/^(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE|PREPARE\s+TRANSACTION)\b/i.test(sql)) {
      return NextResponse.json({ error: 'Transaction-control commands are managed by the instructor console.' }, { status: 400 })
    }
    client = await pool.connect()
    await client.query('BEGIN')
    try {
      await client.query("SET LOCAL statement_timeout = '10s'")
      const result = await client.query(sql)
      await ensureStudentDatabaseRole(client)
      await client.query('COMMIT')
      return NextResponse.json({
        columns: result.fields.map((field: { name: string }) => field.name),
        rows: result.rows.slice(0, 200),
        rowCount: result.rowCount ?? result.rows.length,
        command: result.command,
        truncated: result.rows.length > 200,
      })
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined)
      throw error
    }
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 422 })
  } finally {
    client?.release()
  }
}
