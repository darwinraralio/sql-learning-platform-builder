import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  if (!await isModuleEnabled('challengeArena')) return NextResponse.json({ error: 'Challenge Arena is currently hidden.' }, { status: 404 })
  try {
    const result = await pool.query(
      `SELECT id, title, topic, difficulty, points, prompt, hint, COALESCE(order_index, sort_order) AS order_index
       FROM public.challenges
       WHERE arena_visible = TRUE
       ORDER BY COALESCE(order_index, sort_order), id`,
    )
    const difficultyLabels: Record<string, string> = { Beginner: 'Easy', Intermediate: 'Medium', Advanced: 'Hard' }
    return NextResponse.json({ challenges: result.rows.map((challenge) => ({ ...challenge, difficulty: difficultyLabels[challenge.difficulty] ?? challenge.difficulty })) })
  } catch {
    return NextResponse.json({ error: 'Could not load SQL challenges.' }, { status: 503 })
  }
}
