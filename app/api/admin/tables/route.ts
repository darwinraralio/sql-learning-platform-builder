import { NextResponse } from 'next/server'
import { isAdminRequest } from '@/lib/admin-auth'
import { pool, publicError, quoteIdentifier } from '@/lib/db'
import { ensureStudentDatabaseRole } from '@/lib/student-role'

export const runtime = 'nodejs'
const allowedTypes = new Set(['TEXT', 'INTEGER', 'NUMERIC', 'BOOLEAN', 'DATE', 'TIMESTAMP', 'SERIAL'])
const validIdentifier = (value: unknown): value is string => typeof value === 'string' && /^[a-z_][a-z0-9_]{0,62}$/.test(value)

export async function POST(request: Request) {
  if (!await isAdminRequest()) return NextResponse.json({ error: 'Sign in to instructor mode to create a table.' }, { status: 401 })
  try {
    const body = await request.json()
    if (!validIdentifier(body?.table) || body.table === 'challenges') {
      return NextResponse.json({ error: 'Use a table name beginning with a lowercase letter or underscore.' }, { status: 400 })
    }
    if (!Array.isArray(body.columns) || body.columns.length < 1 || body.columns.length > 40) {
      return NextResponse.json({ error: 'Add between 1 and 40 columns.' }, { status: 400 })
    }
    const names = new Set<string>()
    const definitions: string[] = []
    let primaryKeys = 0
    for (const column of body.columns) {
      if (!validIdentifier(column?.name) || !allowedTypes.has(column?.type)) {
        return NextResponse.json({ error: 'Check each column name and choose a supported type.' }, { status: 400 })
      }
      if (names.has(column.name)) return NextResponse.json({ error: 'Column names must be unique.' }, { status: 400 })
      names.add(column.name)
      if (column.primaryKey === true) primaryKeys += 1
      const type = column.type as string
      definitions.push(`${quoteIdentifier(column.name)} ${type}${column.primaryKey ? ' PRIMARY KEY' : ''}${column.notNull && !column.primaryKey ? ' NOT NULL' : ''}`)
    }
    if (primaryKeys > 1) return NextResponse.json({ error: 'Choose one primary key column at most.' }, { status: 400 })
    await pool.query(`CREATE TABLE public.${quoteIdentifier(body.table)} (${definitions.join(', ')})`)
    await ensureStudentDatabaseRole(pool)
    return NextResponse.json({ message: `Table ${body.table} is ready.` }, { status: 201 })
  } catch (error) {
    return NextResponse.json({ error: publicError(error) }, { status: 422 })
  }
}
