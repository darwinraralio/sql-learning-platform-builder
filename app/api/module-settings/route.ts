import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError } from '@/lib/db'
import { defaultModuleVisibility, moduleKeys, type ModuleKey } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function hasSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  return Boolean(origin && origin === new URL(request.url).origin)
}

export async function GET() {
  try {
    const result = await pool.query('SELECT module_visibility FROM public.class_lab_settings WHERE id = 1')
    return NextResponse.json({ modules: { ...defaultModuleVisibility, ...(result.rows[0]?.module_visibility ?? {}) } })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 503 })
  }
}

export async function PATCH(request: Request) {
  if (!hasSameOrigin(request)) return NextResponse.json({ error: 'This setting can only be changed from this site.' }, { status: 403 })
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in with the instructor password to change module visibility.' }, { status: 401 })

  let body: { module?: unknown; enabled?: unknown }
  try {
    const rawBody = await request.text()
    if (rawBody.length > 2_048) return NextResponse.json({ error: 'The settings request is too large.' }, { status: 413 })
    const parsed: unknown = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'Send a valid module setting.' }, { status: 400 })
    body = parsed as { module?: unknown; enabled?: unknown }
  } catch {
    return NextResponse.json({ error: 'Send a valid module setting.' }, { status: 400 })
  }

  if (typeof body.module !== 'string' || !moduleKeys.includes(body.module as ModuleKey) || typeof body.enabled !== 'boolean') {
    return NextResponse.json({ error: 'Choose a valid module and visibility state.' }, { status: 400 })
  }

  try {
    await pool.query('INSERT INTO public.class_lab_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING')
    const result = await pool.query(
      `UPDATE public.class_lab_settings
       SET module_visibility = jsonb_set(COALESCE(module_visibility, $1::jsonb), ARRAY[$2]::text[], to_jsonb($3::boolean), true),
           updated_at = NOW()
       WHERE id = 1
       RETURNING module_visibility`,
      [JSON.stringify(defaultModuleVisibility), body.module, body.enabled],
    )
    return NextResponse.json({ modules: { ...defaultModuleVisibility, ...(result.rows[0]?.module_visibility ?? {}) } })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 503 })
  }
}
