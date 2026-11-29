import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError, quoteIdentifier } from '@/lib/db'

export const runtime = 'nodejs'
const validIdentifier = (value: unknown): value is string => typeof value === 'string' && /^[a-z_][a-z0-9_]{0,62}$/.test(value)

export async function POST(request: Request) {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode to add records.' }, { status: 401 })
  try {
    const body = await request.json()
    if (!validIdentifier(body?.table) || !body.values || typeof body.values !== 'object' || Array.isArray(body.values)) {
      return NextResponse.json({ error: 'Choose a table and provide its column values.' }, { status: 400 })
    }
    const metadata = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' AND is_identity = 'NO'`,
      [body.table],
    )
    const available = new Set(metadata.rows.map((row) => row.column_name as string))
    if (available.size === 0) return NextResponse.json({ error: 'That public table does not exist.' }, { status: 404 })
    const entries = Object.entries(body.values as Record<string, unknown>).filter(([, value]) => value !== '' && value !== undefined)
    if (!entries.length || entries.some(([name, value]) => !available.has(name) || !(value === null || ['string', 'number', 'boolean'].includes(typeof value)))) {
      return NextResponse.json({ error: 'Add at least one value using columns from the selected table.' }, { status: 400 })
    }
    const columns = entries.map(([name]) => quoteIdentifier(name)).join(', ')
    const placeholders = entries.map((_, index) => `$${index + 1}`).join(', ')
    const result = await pool.query(
      `INSERT INTO public.${quoteIdentifier(body.table)} (${columns}) VALUES (${placeholders}) RETURNING *`,
      entries.map(([, value]) => value),
    )
    return NextResponse.json({ message: 'Record added.', row: result.rows[0] }, { status: 201 })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 422 })
  }
}
