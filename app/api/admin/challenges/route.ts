import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError } from '@/lib/db'
import { validateStudentSelect } from '@/lib/sql-security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode to manage challenges.' }, { status: 401 })
  try {
    const result = await pool.query(
      `SELECT id, title, topic, difficulty, prompt, hint FROM public.challenges ORDER BY sort_order, id`,
    )
    return NextResponse.json({ challenges: result.rows })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 422 })
  }
}

function validateChallenge(body: Record<string, unknown>, allowSavedReference = false) {
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const topic = typeof body.topic === 'string' ? body.topic.trim() : ''
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
  const hint = typeof body.hint === 'string' ? body.hint.trim() : ''
  const difficulty = body.difficulty
  if (!title || title.length > 120 || !topic || topic.length > 120 || !prompt || prompt.length > 2000 || !hint || hint.length > 1000) {
    throw new Error('Add a title, topic, prompt, and hint within the field length limits.')
  }
  if (!['Beginner', 'Intermediate', 'Advanced'].includes(String(difficulty))) {
    throw new Error('Choose Beginner, Intermediate, or Advanced difficulty.')
  }
  const rawReference = typeof body.referenceQuery === 'string' ? body.referenceQuery.trim() : ''
  if (!rawReference && !allowSavedReference) throw new Error('Add a read-only reference query for the new challenge.')
  const reference = rawReference ? validateStudentSelect(rawReference) : null
  return { title, topic, prompt, hint, difficulty, reference }
}

export async function POST(request: Request) {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode to manage challenges.' }, { status: 401 })
  try {
    const body = await request.json()
    const challenge = validateChallenge(body)
    const result = await pool.query(
      `INSERT INTO public.challenges (title, topic, difficulty, prompt, reference_query, hint, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE((SELECT MAX(sort_order) + 1 FROM public.challenges), 1))
       RETURNING id`,
      [challenge.title, challenge.topic, challenge.difficulty, challenge.prompt, challenge.reference, challenge.hint],
    )
    return NextResponse.json({ id: result.rows[0].id, message: 'Challenge added.' }, { status: 201 })
  } catch (error) {
    const message = error instanceof Error && !(error as Error & { code?: string }).code ? error.message : publicError(error)
    return NextResponse.json({ error: message }, { status: 422 })
  }
}

export async function PUT(request: Request) {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode to manage challenges.' }, { status: 401 })
  try {
    const body = await request.json()
    if (!Number.isInteger(body?.id) || body.id < 1) return NextResponse.json({ error: 'Choose a challenge to update.' }, { status: 400 })
    const challenge = validateChallenge(body, true)
    const result = await pool.query(
      `UPDATE public.challenges
       SET title = $1, topic = $2, difficulty = $3, prompt = $4, reference_query = COALESCE($5, reference_query), hint = $6
       WHERE id = $7 RETURNING id`,
      [challenge.title, challenge.topic, challenge.difficulty, challenge.prompt, challenge.reference, challenge.hint, body.id],
    )
    if (!result.rowCount) return NextResponse.json({ error: 'That challenge could not be found.' }, { status: 404 })
    return NextResponse.json({ message: 'Challenge updated.' })
  } catch (error) {
    const message = error instanceof Error && !(error as Error & { code?: string }).code ? error.message : publicError(error)
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
