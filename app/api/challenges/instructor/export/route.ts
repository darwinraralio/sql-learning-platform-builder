import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function csvCell(value: unknown) {
  const text = String(value ?? '')
  const safe = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

export async function GET() {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode.' }, { status: 401 })
  try {
    const challenges = await pool.query(
      'SELECT id, title FROM public.challenges WHERE arena_visible = TRUE ORDER BY COALESCE(order_index, sort_order), id',
    )
    const challengeIds = challenges.rows.map((challenge) => challenge.id)
    const [students, submissions] = await Promise.all([
      pool.query(
        `SELECT l.id, l.student_code, l.full_name, l.section,
           COUNT(cs.id) FILTER (WHERE cs.is_correct)::int AS challenges_solved,
           COUNT(cs.id)::int AS challenges_attempted,
           COALESCE(SUM(cs.attempts), 0)::int AS total_attempts,
           COALESCE(SUM(cs.points_earned) FILTER (WHERE cs.is_correct), 0)::int AS total_points,
           MAX(cs.solved_at) FILTER (WHERE cs.is_correct) AS last_solved_at
         FROM public.lab_students l
         LEFT JOIN public.challenge_submissions cs ON cs.student_id = l.id AND cs.challenge_id = ANY($1::int[])
         GROUP BY l.id, l.student_code, l.full_name, l.section
         ORDER BY l.section, total_points DESC, l.full_name`,
        [challengeIds],
      ),
      pool.query(
        'SELECT student_id, challenge_id, is_correct, attempts, points_earned FROM public.challenge_submissions WHERE challenge_id = ANY($1::int[])',
        [challengeIds],
      ),
    ])
    const byStudent = new Map<number, Map<number, (typeof submissions.rows)[number]>>()
    for (const submission of submissions.rows) {
      const progress = byStudent.get(submission.student_id) ?? new Map()
      progress.set(submission.challenge_id, submission)
      byStudent.set(submission.student_id, progress)
    }
    const header = [
      'Student Code', 'Student Name', 'Section', 'Challenges Solved', 'Challenges Attempted', 'Total Attempts', 'Total Points', 'Last Solved',
      ...challenges.rows.flatMap((challenge) => [`${challenge.title} Status`, `${challenge.title} Attempts`, `${challenge.title} Points`]),
    ]
    const lines = [header, ...students.rows.map((student) => {
      const progress = byStudent.get(student.id)
      const perChallenge = challenges.rows.flatMap((challenge) => {
        const submission = progress?.get(challenge.id)
        return [!submission ? 'Not Started' : submission.is_correct ? 'Solved' : 'Attempted', submission?.attempts ?? 0, submission?.points_earned ?? 0]
      })
      return [student.student_code, student.full_name, student.section, student.challenges_solved, student.challenges_attempted, student.total_attempts, student.total_points, student.last_solved_at ?? '', ...perChallenge]
    })]
    return new NextResponse(lines.map((line) => line.map(csvCell).join(',')).join('\r\n'), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="itp113_sql_challenges_scores.csv"', 'Cache-Control': 'no-store' },
    })
  } catch {
    return NextResponse.json({ error: 'Could not export class scores.' }, { status: 503 })
  }
}
