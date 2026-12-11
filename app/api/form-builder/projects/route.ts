import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const idPattern = /^[a-zA-Z0-9_-]{8,80}$/
const namePattern = /^[a-z_][a-z0-9_]{0,62}$/i
const supportedTypes = new Set(['text', 'email', 'password', 'number', 'textarea', 'heading', 'list', 'action'])
const supportedEvents = new Set(['onChange', 'onClick', 'onBlur'])
const controlNamePattern = /^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/
const controlIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function GET() {
  if (!await isModuleEnabled('formDesigner')) return NextResponse.json({ error: 'Form Designer is currently hidden.' }, { status: 404 })
  try {
    const result = await pool.query(
      'SELECT id, name, definition, updated_at FROM public.form_designer_projects ORDER BY updated_at DESC LIMIT 50',
    )
    return NextResponse.json({ projects: result.rows })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 503 })
  }
}

export async function POST(request: Request) {
  if (!await isModuleEnabled('formDesigner')) return NextResponse.json({ error: 'Form Designer is currently hidden.' }, { status: 404 })
  const origin = request.headers.get('origin')
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: 'This request must come from the form designer.' }, { status: 403 })
  }
  if (!await isAdminRequest()) {
    return NextResponse.json({ error: 'Sign in with the instructor password to save forms.' }, { status: 401 })
  }

  let body: unknown
  try {
    const rawBody = await request.text()
    if (rawBody.length > 24_000) return NextResponse.json({ error: 'Form definitions must be smaller than 24 KB.' }, { status: 413 })
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Send a valid form definition.' }, { status: 400 })
  }

  if (!isObject(body) || !isObject(body.definition)) {
    return NextResponse.json({ error: 'Send a valid form definition.' }, { status: 400 })
  }
  const { id, name, definition } = body
  if (typeof id !== 'string' || !idPattern.test(id) || typeof name !== 'string' || !name.trim() || name.length > 80) {
    return NextResponse.json({ error: 'Use a form name up to 80 characters long.' }, { status: 400 })
  }
  if (definition.mode !== 'data' || typeof definition.table !== 'string' || !namePattern.test(definition.table)) {
    return NextResponse.json({ error: 'Only database forms can be saved as executable forms.' }, { status: 400 })
  }
  if (!Array.isArray(definition.fields) || definition.fields.length > 30) {
    return NextResponse.json({ error: 'A form can contain up to 30 controls.' }, { status: 400 })
  }
  const controlIds = new Set<string>()
  const controlNames = new Set<string>()
  for (const field of definition.fields) {
    if (!isObject(field) || typeof field.id !== 'string' || !controlIdPattern.test(field.id) || typeof field.type !== 'string' || !supportedTypes.has(field.type)) {
      return NextResponse.json({ error: 'A form control is invalid.' }, { status: 400 })
    }
    if (typeof field.label !== 'string' || field.label.length > 80 || typeof field.placeholder !== 'string' || field.placeholder.length > 100 || typeof field.required !== 'boolean' || typeof field.column !== 'string' || (field.name !== undefined && (typeof field.name !== 'string' || !controlNamePattern.test(field.name))) || (field.sql !== undefined && (typeof field.sql !== 'string' || field.sql.length > 10_000))) {
      return NextResponse.json({ error: 'A form control has invalid properties.' }, { status: 400 })
    }
    const normalizedName = typeof field.name === 'string' ? field.name.toLowerCase().replace(/-/g, '_') : ''
    if (controlIds.has(field.id) || normalizedName && controlNames.has(normalizedName)) {
      return NextResponse.json({ error: 'Control IDs and names must be unique so SQL references are unambiguous.' }, { status: 400 })
    }
    controlIds.add(field.id)
    if (normalizedName) controlNames.add(normalizedName)
    if (field.events !== undefined && (!isObject(field.events) || Object.entries(field.events).some(([eventName, handler]) => !supportedEvents.has(eventName) || typeof handler !== 'string' || handler.length > 10_000))) {
      return NextResponse.json({ error: 'A form control has invalid event handlers.' }, { status: 400 })
    }
    if (field.column && !namePattern.test(field.column)) {
      return NextResponse.json({ error: 'A form control uses an invalid database column.' }, { status: 400 })
    }
  }

  try {
    const result = await pool.query(
      `INSERT INTO public.form_designer_projects (id, name, definition, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, definition = EXCLUDED.definition, updated_at = NOW()
       RETURNING id, name, definition, updated_at`,
      [id, name.trim(), JSON.stringify(definition)],
    )
    return NextResponse.json({ project: result.rows[0] })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 503 })
  }
}
