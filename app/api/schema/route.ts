import { NextResponse } from 'next/server'
import { pool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const result = await pool.query(
      `SELECT t.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable, c.ordinal_position
       FROM information_schema.tables t
       JOIN information_schema.columns c
         ON c.table_schema = t.table_schema AND c.table_name = t.table_name
       WHERE t.table_schema = 'public'
         AND t.table_type IN ('BASE TABLE', 'VIEW')
         AND t.table_name <> 'challenges'
       ORDER BY t.table_name, c.ordinal_position`,
    )
    const tableMap = new Map<string, { name: string; columns: Array<{ name: string; type: string; nullable: boolean }> }>()
    for (const row of result.rows) {
      if (!tableMap.has(row.table_name)) tableMap.set(row.table_name, { name: row.table_name, columns: [] })
      tableMap.get(row.table_name)!.columns.push({
        name: row.column_name,
        type: row.data_type === 'USER-DEFINED' ? row.udt_name : row.data_type,
        nullable: row.is_nullable === 'YES',
      })
    }
    return NextResponse.json({ tables: Array.from(tableMap.values()) })
  } catch {
    return NextResponse.json({ error: 'Could not load the database schema. Check the database connection.' }, { status: 503 })
  }
}
