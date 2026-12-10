import { NextResponse } from 'next/server'
import { pool, publicError } from '@/lib/db'
import { runStudentSelect } from '@/lib/sql-security'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!await isModuleEnabled('challengeArena')) return NextResponse.json({ error: 'Challenge Arena is currently hidden.' }, { status: 404 })
  let client
  try {
    const body = await request.json()
    client = await pool.connect()
    const started = performance.now()
    const result = await runStudentSelect(client, body?.query)
    return NextResponse.json({ ...result, executionMs: Math.round((performance.now() - started) * 100) / 100 })
  } catch (error) {
    const message = error instanceof Error && !(error as Error & { code?: string }).code ? error.message : publicError(error)
    const status = message.startsWith('Write a SELECT') || message.startsWith('Queries must') || message.startsWith('Use one SQL') || message.startsWith('Student queries') || message.startsWith('Only read-only') || message.startsWith('That operation') ? 400 : 422
    return NextResponse.json({ error: message }, { status })
  } finally {
    client?.release()
  }
}
