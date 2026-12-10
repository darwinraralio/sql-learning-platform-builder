import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  if (!await isModuleEnabled('guidedLessons')) return NextResponse.json({ challenges: [] })
  try {
    const result = await pool.query(
      `SELECT id, title, topic, difficulty, points, prompt, hint, COALESCE(order_index, sort_order) AS order_index
       FROM public.challenges ORDER BY COALESCE(order_index, sort_order), id`,
    )
    return NextResponse.json({ challenges: result.rows })
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    if (code === '42P01') return NextResponse.json({ challenges: [] })
    return NextResponse.json({ error: 'Could not load the challenge list.' }, { status: 503 })
  }
}
