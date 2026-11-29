import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError } from '@/lib/db'
import { seedStarterDatabase } from '@/lib/seed'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST() {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode to seed the database.' }, { status: 401 })
  try {
    await seedStarterDatabase(pool)
    return NextResponse.json({ message: 'Starter tables, sample records, and challenges are ready.' })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 422 })
  }
}
