import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'

export const ADMIN_COOKIE = 'sql_instructor_session'
const SESSION_SECONDS = 60 * 60 * 8

function sign(expiration: string) {
  const secret = process.env.ADMIN_PASSWORD
  if (!secret) throw new Error('Admin authentication is not configured.')
  return createHmac('sha256', secret).update(expiration).digest('hex')
}

function safeEqual(left: string, right: string) {
  const leftHash = createHash('sha256').update(left).digest()
  const rightHash = createHash('sha256').update(right).digest()
  return timingSafeEqual(leftHash, rightHash)
}

export function checkAdminPassword(password: unknown) {
  const expected = process.env.ADMIN_PASSWORD
  return typeof expected === 'string' && expected.length > 0 && typeof password === 'string' && safeEqual(password, expected)
}

export function createAdminToken() {
  const expiresAt = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS)
  return { value: `${expiresAt}.${sign(expiresAt)}`, maxAge: SESSION_SECONDS }
}

export async function isAdminRequest() {
  const value = (await cookies()).get(ADMIN_COOKIE)?.value
  if (!value) return false
  const [expiresAt, signature, ...rest] = value.split('.')
  if (rest.length || !expiresAt || !signature || Number(expiresAt) <= Math.floor(Date.now() / 1000)) return false
  try {
    return safeEqual(signature, sign(expiresAt))
  } catch {
    return false
  }
}
