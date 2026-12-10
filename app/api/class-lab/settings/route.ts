import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function hasSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

export async function GET() {
  if (!await isModuleEnabled('classLab')) return NextResponse.json({ error: 'Class Lab is currently hidden.' }, { status: 404 })
  try {
    const result = await pool.query(
      'SELECT allow_student_row_changes FROM public.class_lab_settings WHERE id = 1',
    )
    return NextResponse.json({ allowStudentRowChanges: Boolean(result.rows[0]?.allow_student_row_changes) })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 503 })
  }
}

export async function PATCH(request: Request) {
  if (!await isModuleEnabled('classLab')) return NextResponse.json({ error: 'Class Lab is currently hidden.' }, { status: 404 })
  if (!hasSameOrigin(request)) {
    return NextResponse.json({ error: 'This setting can only be changed from the class lab.' }, { status: 403 })
  }
  if (!await isAdminRequest()) {
    return NextResponse.json({ error: 'Sign in with the instructor password to change this setting.' }, { status: 401 })
  }

  let body: { allowStudentRowChanges?: unknown }
  try {
    const rawBody = await request.text()
    if (rawBody.length > 2_048) return NextResponse.json({ error: 'The settings request is too large.' }, { status: 413 })
    const parsed: unknown = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Send a valid class-lab setting.' }, { status: 400 })
    }
    body = parsed as { allowStudentRowChanges?: unknown }
  } catch {
    return NextResponse.json({ error: 'Send a valid class-lab setting.' }, { status: 400 })
  }

  if (typeof body.allowStudentRowChanges !== 'boolean') {
    return NextResponse.json({ error: 'Choose whether student row changes are on or off.' }, { status: 400 })
  }

  let client
  try {
    client = await pool.connect()
    await client.query('BEGIN')
    await client.query("SET LOCAL statement_timeout = '5s'")
    await client.query('INSERT INTO public.class_lab_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING')
    const result = await client.query(
      `UPDATE public.class_lab_settings
       SET allow_student_row_changes = $1, updated_at = NOW()
       WHERE id = 1
       RETURNING allow_student_row_changes`,
      [body.allowStudentRowChanges],
    )
    await client.query('COMMIT')
    return NextResponse.json({ allowStudentRowChanges: Boolean(result.rows[0]?.allow_student_row_changes) })
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined)
    return NextResponse.json({ error: publicError(error) }, { status: 503 })
  } finally {
    client?.release()
  }
}
