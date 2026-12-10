import { NextResponse } from 'next/server'
import { pool, quoteIdentifier } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!await isModuleEnabled('sqlWorkspace')) return NextResponse.json({ error: 'The SQL learning workspace is currently hidden.' }, { status: 404 })
  let client
  try {
    const body = await request.json()
    if (typeof body?.table !== 'string' || body.table === 'challenges') {
      return NextResponse.json({ error: 'Choose a public table from the schema explorer.' }, { status: 400 })
    }
    const known = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type IN ('BASE TABLE', 'VIEW') AND table_name = $1 AND table_name <> 'challenges'`,
      [body.table],
    )
    if (!known.rowCount) return NextResponse.json({ error: 'That table is not available in the public schema.' }, { status: 404 })
    client = await pool.connect()
    await client.query('BEGIN TRANSACTION READ ONLY')
    try {
      await client.query('SET LOCAL ROLE northstar_sql_student')
      await client.query("SET LOCAL statement_timeout = '5s'")
      const result = await client.query(`SELECT * FROM public.${quoteIdentifier(body.table)} LIMIT 5`)
      await client.query('ROLLBACK')
      return NextResponse.json({ columns: result.fields.map((field) => field.name), rows: result.rows })
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined)
      throw error
    }
  } catch {
    return NextResponse.json({ error: 'Could not preview those rows. Refresh the schema and try again.' }, { status: 422 })
  } finally {
    client?.release()
  }
}
