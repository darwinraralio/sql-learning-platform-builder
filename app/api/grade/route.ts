import { NextResponse } from 'next/server'
import { pool, publicError } from '@/lib/db'
import { runStudentSelect } from '@/lib/sql-security'
import { isModuleEnabled } from '@/lib/module-visibility'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function normalize(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return `[${value.map(normalize).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${key}:${normalize(child)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export async function POST(request: Request) {
  if (!await isModuleEnabled('guidedLessons')) return NextResponse.json({ error: 'Guided lessons are currently hidden.' }, { status: 404 })
  let client
  try {
    const body = await request.json()
    if (!Number.isInteger(body?.challengeId) || body.challengeId < 1) {
      return NextResponse.json({ error: 'Choose a challenge before grading.' }, { status: 400 })
    }
    client = await pool.connect()
    const challengeResult = await client.query(
      'SELECT title, reference_query, hint FROM public.challenges WHERE id = $1',
      [body.challengeId],
    )
    const challenge = challengeResult.rows[0]
    if (!challenge) return NextResponse.json({ error: 'That challenge is no longer available. Refresh the challenge list.' }, { status: 404 })

    const startedAt = performance.now()
    const student = await runStudentSelect(client, body?.query)
    const reference = await runStudentSelect(client, challenge.reference_query)
    const sameColumns = JSON.stringify(student.columns) === JSON.stringify(reference.columns)
    const normalizedStudent = student.rows.map(normalize)
    const normalizedReference = reference.rows.map(normalize)
    const sameOrder = normalizedStudent.length === normalizedReference.length
      && normalizedStudent.every((row, index) => row === normalizedReference[index])
    const sameRowsIgnoringOrder = normalizedStudent.length === normalizedReference.length
      && [...normalizedStudent].sort().every((row, index) => row === [...normalizedReference].sort()[index])
    const passed = sameColumns && sameOrder

    let feedback = 'Not quite yet. Compare your selected columns, filters, and sort order with the prompt.'
    if (passed) feedback = 'Exactly right. Your columns and results match the expected answer.'
    else if (!sameColumns) feedback = `The result columns do not match. Expected: ${reference.columns.join(', ') || 'no columns'}.`
    else if (student.rowCount !== reference.rowCount) feedback = `Your query returned ${student.rowCount} rows; the expected result has ${reference.rowCount}. Check your filters and joins.`
    else if (sameRowsIgnoringOrder) feedback = 'Your rows are right, but the order is different. Add or adjust ORDER BY.'

    return NextResponse.json({
      passed,
      feedback,
      hint: passed ? null : challenge.hint,
      expectedRows: reference.rowCount,
      result: { ...student, executionMs: Math.round((performance.now() - startedAt) * 100) / 100 },
    })
  } catch (error) {
    const message = error instanceof Error && !(error as Error & { code?: string }).code
      ? error.message
      : publicError(error)
    return NextResponse.json({ error: message }, { status: 422 })
  } finally {
    client?.release()
  }
}
