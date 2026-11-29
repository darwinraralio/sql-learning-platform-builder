import { NextResponse } from 'next/server'
import { pool, publicError, quoteIdentifier } from '@/lib/db'
import { beginClassLabTransaction, ensureClassLabSchema } from '@/lib/class-lab-db'
import { normalizeClassLabTableName } from '@/lib/class-lab-sql'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const requestedTable = new URL(request.url).searchParams.get('table')
  let selectedTable: string | null = null
  if (requestedTable) {
    try {
      selectedTable = normalizeClassLabTableName(requestedTable)
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Choose a valid class_lab table.' }, { status: 400 })
    }
  }

  let client
  let transactionOpen = false
  try {
    await ensureClassLabSchema()
    client = await pool.connect()
    await beginClassLabTransaction(client, true)
    transactionOpen = true

    const result = await client.query(
      `SELECT t.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable,
              c.column_default, c.is_identity, c.ordinal_position,
              kcu.ordinal_position AS primary_key_position
       FROM information_schema.tables AS t
       JOIN information_schema.columns AS c
         ON c.table_catalog = t.table_catalog
        AND c.table_schema = t.table_schema
        AND c.table_name = t.table_name
       LEFT JOIN information_schema.table_constraints AS tc
         ON tc.table_catalog = t.table_catalog
        AND tc.table_schema = t.table_schema
        AND tc.table_name = t.table_name
        AND tc.constraint_type = 'PRIMARY KEY'
       LEFT JOIN information_schema.key_column_usage AS kcu
         ON kcu.constraint_catalog = tc.constraint_catalog
        AND kcu.constraint_schema = tc.constraint_schema
        AND kcu.constraint_name = tc.constraint_name
        AND kcu.table_catalog = tc.table_catalog
        AND kcu.table_schema = tc.table_schema
        AND kcu.table_name = tc.table_name
        AND kcu.column_name = c.column_name
       WHERE t.table_schema = 'class_lab' AND t.table_type = 'BASE TABLE'
       ORDER BY t.table_name, c.ordinal_position`,
    )

    const tableMap = new Map<string, { name: string; columns: Array<{ name: string; type: string; nullable: boolean; hasDefault: boolean; primaryKey: boolean }> }>()
    for (const row of result.rows) {
      if (!tableMap.has(row.table_name)) tableMap.set(row.table_name, { name: row.table_name, columns: [] })
      tableMap.get(row.table_name)!.columns.push({
        name: row.column_name,
        type: row.data_type === 'USER-DEFINED' ? row.udt_name : row.data_type,
        nullable: row.is_nullable === 'YES',
        hasDefault: row.column_default !== null || row.is_identity === 'YES',
        primaryKey: row.primary_key_position !== null,
      })
    }

    const tables = Array.from(tableMap.values())
    let rows: Record<string, unknown>[] = []
    let rowCount = 0
    let truncated = false

    if (selectedTable) {
      const table = tables.find((item) => item.name === selectedTable)
      if (!table) {
        await client.query('ROLLBACK')
        transactionOpen = false
        return NextResponse.json({ error: 'That table is not available in class_lab.' }, { status: 404 })
      }

      const data = await client.query(`SELECT * FROM class_lab.${quoteIdentifier(selectedTable)} LIMIT 201`)
      rows = data.rows.slice(0, 200)
      rowCount = rows.length
      truncated = data.rows.length > 200
    }

    await client.query('ROLLBACK')
    transactionOpen = false
    return NextResponse.json({
      schema: 'class_lab',
      tables,
      selectedTable,
      rows,
      rowCount,
      truncated,
    })
  } catch (error) {
    if (transactionOpen) await client?.query('ROLLBACK').catch(() => undefined)
    return NextResponse.json({ error: publicError(error) }, { status: 503 })
  } finally {
    client?.release()
  }
}
