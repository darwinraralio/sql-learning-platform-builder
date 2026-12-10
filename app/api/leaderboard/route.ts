import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!await isModuleEnabled('leaderboard')) return NextResponse.json({ error: 'Leaderboard is currently hidden.' }, { status: 404 })
  try {
    const params = new URL(request.url).searchParams
    const section = params.get('section')?.trim().slice(0, 50) ?? ''
    const search = params.get('search')?.trim().slice(0, 100) ?? ''
    const values: string[] = []
    const filters: string[] = []
    if (section) { values.push(section); filters.push(`l.section = $${values.length}`) }
    if (search) { values.push(`%${search}%`); filters.push(`l.full_name ILIKE $${values.length}`) }
    const result = await pool.query(
      `SELECT l.id, l.full_name, l.section,
         COUNT(cs.id) FILTER (WHERE cs.is_correct)::int AS challenges_solved,
         COUNT(cs.id)::int AS challenges_attempted,
         COALESCE(SUM(cs.attempts), 0)::int AS total_attempts,
         COALESCE(SUM(cs.points_earned) FILTER (WHERE cs.is_correct), 0)::int AS total_points,
         COUNT(cs.id) FILTER (WHERE cs.is_correct AND NOT cs.hint_used)::int AS no_hint_solves,
         MAX(cs.solved_at) FILTER (WHERE cs.is_correct) AS last_solved_at
       FROM public.lab_students l
       LEFT JOIN public.challenge_submissions cs ON cs.student_id = l.id AND cs.challenge_id IN (SELECT id FROM public.challenges WHERE arena_visible = TRUE)
       ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
       GROUP BY l.id, l.full_name, l.section
       ORDER BY total_points DESC, challenges_solved DESC, last_solved_at ASC NULLS LAST, l.full_name ASC`,
      values,
    )
    const total = await pool.query('SELECT COUNT(*)::int AS total FROM public.challenges WHERE arena_visible = TRUE')
    const rows = result.rows.map((row) => {
      const solved = Number(row.challenges_solved)
      const badges = []
      if (solved >= 1) badges.push('First Query')
      if (solved >= 3) badges.push('Streak Solver')
      if (Number(row.no_hint_solves) >= 3) badges.push('No-Hint Pro')
      if (Number(total.rows[0]?.total ?? 0) > 0 && solved >= Number(total.rows[0].total)) badges.push('SQL Champion')
      return { ...row, badges }
    })
    const sections = await pool.query('SELECT DISTINCT section FROM public.lab_students WHERE section IS NOT NULL ORDER BY section')
    return NextResponse.json({ students: rows, sections: sections.rows.map((row) => row.section) })
  } catch {
    return NextResponse.json({ error: 'Could not load the leaderboard.' }, { status: 503 })
  }
}
