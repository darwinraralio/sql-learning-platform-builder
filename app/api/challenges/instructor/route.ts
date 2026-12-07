import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool } from '@/lib/db'
import { validateStudentSelect } from '@/lib/sql-security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const difficultyToStorage: Record<string, string> = { Easy: 'Beginner', Medium: 'Intermediate', Hard: 'Advanced' }
const difficultyToDisplay: Record<string, string> = { Beginner: 'Easy', Intermediate: 'Medium', Advanced: 'Hard' }
const difficulties = new Set(Object.keys(difficultyToStorage))

function validateChallenge(body: any, allowSavedReference = false) {
  const title = typeof body?.title === 'string' ? body.title.trim() : ''
  const topic = typeof body?.topic === 'string' ? body.topic.trim() : ''
  const difficulty = body?.difficulty
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
  const hint = typeof body?.hint === 'string' ? body.hint.trim() : ''
  const referenceQuery = typeof body?.referenceQuery === 'string' ? body.referenceQuery.trim() : ''
  const points = Number(body?.points)
  if (!title || title.length > 150 || !topic || topic.length > 80 || !difficulties.has(difficulty) || !prompt || prompt.length > 4000 || hint.length > 1000 || (!referenceQuery && !allowSavedReference) || !Number.isInteger(points) || points < 20 || points > 1000) return null
  let safeReferenceQuery = ''
  if (referenceQuery) {
    try { safeReferenceQuery = validateStudentSelect(referenceQuery) } catch { return null }
  }
  return { title, topic, difficulty: difficultyToStorage[difficulty], prompt, hint, referenceQuery: safeReferenceQuery, points }
}

export async function GET() {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode.' }, { status: 401 })
  try {
    const [challenges, students, submissions] = await Promise.all([
      pool.query('SELECT id, title, topic, difficulty, points, prompt, hint, COALESCE(order_index, sort_order) AS order_index FROM public.challenges WHERE arena_visible = TRUE ORDER BY COALESCE(order_index, sort_order), id'),
      pool.query('SELECT id, student_code, full_name, section FROM public.lab_students ORDER BY section, full_name'),
      pool.query('SELECT student_id, challenge_id, is_correct, attempts, points_earned, hint_used FROM public.challenge_submissions WHERE challenge_id IN (SELECT id FROM public.challenges WHERE arena_visible = TRUE)'),
    ])
    const matrix = students.rows.map((student) => ({
      ...student,
      totalPoints: submissions.rows.filter((submission) => submission.student_id === student.id && submission.is_correct).reduce((sum, submission) => sum + Number(submission.points_earned), 0),
      progress: challenges.rows.map((challenge) => {
        const submission = submissions.rows.find((item) => item.student_id === student.id && item.challenge_id === challenge.id)
        return { challengeId: challenge.id, status: !submission ? 'Not Started' : submission.is_correct ? 'Solved' : 'Attempted', attempts: submission?.attempts ?? 0, points: submission?.points_earned ?? 0 }
      }),
    }))
    return NextResponse.json({ challenges: challenges.rows.map((challenge) => ({ ...challenge, difficulty: difficultyToDisplay[challenge.difficulty] ?? challenge.difficulty })), students: matrix })
  } catch {
    return NextResponse.json({ error: 'Could not load instructor records.' }, { status: 503 })
  }
}

export async function POST(request: Request) {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode.' }, { status: 401 })
  try {
    const body = await request.json()
    const item = validateChallenge(body)
    if (!item?.referenceQuery) return NextResponse.json({ error: 'Check the challenge fields, points, difficulty, and read-only reference query.' }, { status: 400 })
    const next = await pool.query('SELECT COALESCE(MAX(order_index), MAX(sort_order), 0) + 1 AS order_index FROM public.challenges WHERE arena_visible = TRUE')
    const inserted = await pool.query(
      `INSERT INTO public.challenges (title, topic, difficulty, points, prompt, hint, reference_query, sort_order, order_index, arena_visible)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,TRUE) RETURNING id`,
      [item.title, item.topic, item.difficulty, item.points, item.prompt, item.hint || 'Try selecting the requested columns first.', item.referenceQuery, next.rows[0].order_index],
    )
    return NextResponse.json({ id: inserted.rows[0].id }, { status: 201 })
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    return NextResponse.json({ error: code === '23505' ? 'A challenge with that title already exists.' : 'Could not save the challenge.' }, { status: code === '23505' ? 409 : 503 })
  }
}

export async function PUT(request: Request) {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode.' }, { status: 401 })
  try {
    const body = await request.json()
    const id = Number(body?.id)
    const item = validateChallenge(body, true)
    if (!Number.isSafeInteger(id) || id < 1 || !item) return NextResponse.json({ error: 'Check the challenge fields and selected challenge.' }, { status: 400 })
    const result = await pool.query(
      `UPDATE public.challenges SET title=$2, topic=$3, difficulty=$4, points=$5, prompt=$6, hint=$7, reference_query=COALESCE(NULLIF($8, ''), reference_query) WHERE id=$1 AND arena_visible=TRUE RETURNING id`,
      [id, item.title, item.topic, item.difficulty, item.points, item.prompt, item.hint || 'Try selecting the requested columns first.', item.referenceQuery],
    )
    if (!result.rowCount) return NextResponse.json({ error: 'Challenge not found.' }, { status: 404 })
    return NextResponse.json({ id })
  } catch {
    return NextResponse.json({ error: 'Could not update the challenge.' }, { status: 503 })
  }
}
