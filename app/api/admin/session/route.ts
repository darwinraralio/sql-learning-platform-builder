import { NextResponse } from 'next/server'
import { ADMIN_COOKIE, checkAdminPassword, createAdminToken, isAdminRequest } from '@/lib/admin-auth'

export const runtime = 'nodejs'

export async function GET() {
  return NextResponse.json({ authenticated: await isAdminRequest() })
}

export async function POST(request: Request) {
  if (!process.env.ADMIN_PASSWORD) {
    return NextResponse.json({ error: 'Instructor mode is not configured yet.' }, { status: 503 })
  }
  try {
    const body = await request.json()
    if (!checkAdminPassword(body?.password)) {
      return NextResponse.json({ error: 'That password did not match. Try again.' }, { status: 401 })
    }
    const token = createAdminToken()
    const response = NextResponse.json({ authenticated: true })
    response.cookies.set(ADMIN_COOKIE, token.value, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: token.maxAge,
    })
    return response
  } catch {
    return NextResponse.json({ error: 'Could not start an instructor session.' }, { status: 400 })
  }
}

export async function DELETE() {
  const response = NextResponse.json({ authenticated: false })
  response.cookies.set(ADMIN_COOKIE, '', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 0 })
  return response
}
