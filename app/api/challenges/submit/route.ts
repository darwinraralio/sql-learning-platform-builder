import { NextResponse } from 'next/server'
import { pool, publicError } from '@/lib/db'
import { getStudent } from '@/lib/challenge-session'
import { compareStudentQuery } from '@/lib/challenge-grading'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!await isModuleEnabled('challengeArena')) return NextResponse.json({ error: 'Challenge Arena is currently hidden.' }, { status: 404 })
  try {
    const student = await getStudent()
    if (!student) return NextResponse.json({ error: 'Check in before submitting a challenge.' }, { status: 401 })
    const body = await request.json()
    const challengeId = Number(body?.challengeId)
    if (!Number.isSafeInteger(challengeId) || challengeId < 1 || typeof body?.query !== 'string' || typeof body?.hintUsed !== 'boolean') {
      return NextResponse.json({ error: 'Submit a challenge, a SQL query, and hint status.' }, { status: 400 })
    }
    const challenge = await pool.query(
      'SELECT id, points, reference_query FROM public.challenges WHERE id = $1 AND arena_visible = TRUE LIMIT 1', [challengeId],
    )
    if (!challenge.rows[0]) return NextResponse.json({ error: 'Challenge not found.' }, { status: 404 })

    const prior = await pool.query(
      'SELECT is_correct FROM public.challenge_submissions WHERE student_id = $1 AND challenge_id = $2 LIMIT 1', [student.id, challengeId],
    )
    const alreadySolved = Boolean(prior.rows[0]?.is_correct)
    const grade = await compareStudentQuery(body.query, challenge.rows[0].reference_query)
    const points = grade.correct ? Number(challenge.rows[0].points) + (body.hintUsed ? 0 : 20) : 0
    const saved = await pool.query(
      `INSERT INTO public.challenge_submissions
         (student_id, challenge_id, submitted_query, is_correct, attempts, hint_used, points_earned, solved_at)
       VALUES ($1, $2, $3, $4, 1, $5, $6, CASE WHEN $4 THEN NOW() ELSE NULL END)
       ON CONFLICT (student_id, challenge_id) DO UPDATE SET
         submitted_query = CASE WHEN challenge_submissions.is_correct THEN challenge_submissions.submitted_query ELSE EXCLUDED.submitted_query END,
         is_correct = challenge_submissions.is_correct OR EXCLUDED.is_correct,
         attempts = challenge_submissions.attempts + 1,
         hint_used = challenge_submissions.hint_used OR EXCLUDED.hint_used,
         points_earned = CASE WHEN challenge_submissions.is_correct THEN challenge_submissions.points_earned
           WHEN challenge_submissions.hint_used OR EXCLUDED.hint_used THEN EXCLUDED.points_earned - 20
           ELSE EXCLUDED.points_earned END,
         solved_at = CASE WHEN challenge_submissions.is_correct THEN challenge_submissions.solved_at
           WHEN EXCLUDED.is_correct THEN NOW() ELSE challenge_submissions.solved_at END
       RETURNING is_correct, attempts, hint_used, points_earned, solved_at`,
      [student.id, challengeId, body.query, grade.correct, body.hintUsed, points],
    )
    return NextResponse.json({
      ...saved.rows[0], correct: grade.correct, solved: saved.rows[0].is_correct, alreadySolved,
      pointsAwarded: grade.correct && !alreadySolved ? Number(saved.rows[0].points_earned) : 0,
      truncated: grade.truncated,
      message: grade.truncated ? 'Results exceeded 500 rows. Narrow your query and try again.' : undefined,
    })
  } catch (error) {
    const message = error instanceof Error && !(error as Error & { code?: string }).code ? error.message : publicError(error)
    const status = message.startsWith('Write a SELECT') || message.startsWith('Queries must') || message.startsWith('Use one SQL') || message.startsWith('Student queries') || message.startsWith('Only read-only') || message.startsWith('That operation') ? 400 : 422
    return NextResponse.json({ error: message }, { status })
  }
}
