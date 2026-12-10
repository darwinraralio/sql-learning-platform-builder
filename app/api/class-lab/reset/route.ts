import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError, quoteIdentifier } from '@/lib/db'
import { ensureClassLabSchema } from '@/lib/class-lab-db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!await isModuleEnabled('classLab')) return NextResponse.json({ error: 'Class Lab is currently hidden.' }, { status: 404 })
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: 'This reset request must come from the classroom page.' }, { status: 403 })
  }
  if (!await isAdminRequest()) {
    return NextResponse.json({ error: 'Sign in with the instructor password before resetting the lab.' }, { status: 401 })
  }

  let client
  let transactionOpen = false
  try {
    await ensureClassLabSchema()
    client = await pool.connect()
    await client.query('BEGIN')
    transactionOpen = true
    await client.query('SET LOCAL ROLE class_lab_student')
    await client.query("SET LOCAL statement_timeout = '5s'")
    const result = await client.query(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'class_lab' AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
    )
    const names = result.rows.map((row) => String(row.table_name))

    if (names.length) {
      const targets = names.map((name) => `class_lab.${quoteIdentifier(name)}`).join(', ')
      await client.query(`DROP TABLE ${targets}`)
    }

    await client.query('COMMIT')
    transactionOpen = false
    return NextResponse.json({ droppedTables: names.length, message: names.length ? `${names.length} class_lab ${names.length === 1 ? 'table was' : 'tables were'} reset.` : 'class_lab is already empty.' })
  } catch (error) {
    if (transactionOpen) await client?.query('ROLLBACK').catch(() => undefined)
    return NextResponse.json({ error: publicError(error) }, { status: 422 })
  } finally {
    client?.release()
  }
}
