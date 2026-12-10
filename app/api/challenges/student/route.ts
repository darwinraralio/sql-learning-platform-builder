import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { createStudentSession, getStudent, STUDENT_COOKIE } from '@/lib/challenge-session'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  if (!await isModuleEnabled('challengeArena')) return NextResponse.json({ error: 'Challenge Arena is currently hidden.' }, { status: 404 })
  try {
    const student = await getStudent()
    if (!student) return NextResponse.json({ student: null })
    const progress = await pool.query(
      `SELECT s.challenge_id, s.is_correct, s.attempts, s.hint_used, s.points_earned, s.solved_at
       FROM public.challenge_submissions s WHERE s.student_id = $1 AND s.challenge_id IN (SELECT id FROM public.challenges WHERE arena_visible = TRUE) ORDER BY s.solved_at DESC`,
      [student.id],
    )
    return NextResponse.json({ student: { id: student.id, studentCode: student.student_code, fullName: student.full_name, section: student.section }, submissions: progress.rows })
  } catch {
    return NextResponse.json({ error: 'Could not load student progress.' }, { status: 503 })
  }
}

export async function DELETE() {
  if (!await isModuleEnabled('challengeArena')) return NextResponse.json({ error: 'Challenge Arena is currently hidden.' }, { status: 404 })
  const response = NextResponse.json({ student: null })
  response.cookies.set(STUDENT_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 })
  return response
}

export async function POST(request: Request) {
  if (!await isModuleEnabled('challengeArena')) return NextResponse.json({ error: 'Challenge Arena is currently hidden.' }, { status: 404 })
  try {
    const body = await request.json()
    const studentCode = typeof body?.studentCode === 'string' ? body.studentCode.trim().toUpperCase() : ''
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim().replace(/\s+/g, ' ') : ''
    const section = typeof body?.section === 'string' && body.section.trim() ? body.section.trim() : 'ITP 113'
    if (!/^[A-Z0-9_-]{3,50}$/.test(studentCode)) return NextResponse.json({ error: 'Student code must be 3–50 letters, numbers, hyphens, or underscores.' }, { status: 400 })
    if (fullName.length < 2 || fullName.length > 100) return NextResponse.json({ error: 'Enter a full name between 2 and 100 characters.' }, { status: 400 })
    if (section.length > 50) return NextResponse.json({ error: 'Section must be 50 characters or fewer.' }, { status: 400 })

    const inserted = await pool.query(
      `INSERT INTO public.lab_students (student_code, full_name, section)
       VALUES ($1, $2, $3) ON CONFLICT (student_code) DO NOTHING
       RETURNING id, student_code, full_name, section`,
      [studentCode, fullName, section],
    )
    const student = inserted.rows[0] ?? (await pool.query(
      'SELECT id, student_code, full_name, section FROM public.lab_students WHERE student_code = $1 LIMIT 1', [studentCode],
    )).rows[0]
    if (!student) return NextResponse.json({ error: 'Could not register this student.' }, { status: 503 })
    if (student.full_name.trim().toLocaleLowerCase() !== fullName.toLocaleLowerCase()) {
      return NextResponse.json({ error: 'That student code is already registered with a different name. Check with your instructor.' }, { status: 409 })
    }
    const session = createStudentSession(student.id)
    const response = NextResponse.json({ student: { id: student.id, studentCode: student.student_code, fullName: student.full_name, section: student.section } })
    response.cookies.set(STUDENT_COOKIE, session.value, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: session.maxAge })
    return response
  } catch {
    return NextResponse.json({ error: 'Could not check in. Please try again.' }, { status: 503 })
  }
}
