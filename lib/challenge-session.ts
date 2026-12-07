import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { pool } from '@/lib/db'

const COOKIE = 'sql_arena_student'
const SESSION_SECONDS = 60 * 60 * 24 * 14

type Student = { id: number; student_code: string; full_name: string; section: string }

function signature(payload: string) {
  const secret = process.env.ADMIN_PASSWORD
  if (!secret) throw new Error('Student session signing is not configured.')
  return createHmac('sha256', secret).update(`student:${payload}`).digest('base64url')
}

export function createStudentSession(id: number) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS
  const payload = `${id}.${expires}`
  return { value: `${payload}.${signature(payload)}`, maxAge: SESSION_SECONDS }
}

export async function getStudent() {
  const value = (await cookies()).get(COOKIE)?.value
  if (!value) return null
  const [idText, expiresText, supplied, ...extra] = value.split('.')
  const id = Number(idText)
  const expires = Number(expiresText)
  if (extra.length || !Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(expires) || expires <= Math.floor(Date.now() / 1000) || !supplied) return null
  let expected: string
  try { expected = signature(`${id}.${expires}`) } catch { return null }
  const left = Buffer.from(supplied)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  const result = await pool.query<Student>('SELECT id, student_code, full_name, section FROM public.lab_students WHERE id = $1 LIMIT 1', [id])
  return result.rows[0] ?? null
}

export { COOKIE as STUDENT_COOKIE }
