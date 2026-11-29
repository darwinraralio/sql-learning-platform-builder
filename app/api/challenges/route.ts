import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const result = await pool.query(
      `SELECT id, title, topic, difficulty, prompt, hint
       FROM public.challenges ORDER BY sort_order, id`,
    )
    return NextResponse.json({ challenges: result.rows })
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    if (code === '42P01') return NextResponse.json({ challenges: [] })
    return NextResponse.json({ error: 'Could not load the challenge list.' }, { status: 503 })
  }
}
