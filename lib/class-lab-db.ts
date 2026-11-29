import type { PoolClient } from 'pg'
import { pool } from '@/lib/db'

type ClassLabGlobal = typeof globalThis & { classLabSchemaReady?: Promise<void> }
const globalForClassLab = globalThis as ClassLabGlobal

export function ensureClassLabSchema() {
  if (!globalForClassLab.classLabSchemaReady) {
    globalForClassLab.classLabSchemaReady = pool.query('CREATE SCHEMA IF NOT EXISTS class_lab')
      .then(() => undefined)
      .catch((error) => {
        globalForClassLab.classLabSchemaReady = undefined
        throw error
      })
  }
  return globalForClassLab.classLabSchemaReady
}

export async function beginClassLabTransaction(client: PoolClient, readOnly: boolean) {
  await client.query(readOnly ? 'BEGIN TRANSACTION READ ONLY' : 'BEGIN')
  try {
    await client.query('SET LOCAL ROLE class_lab_student')
    await client.query('SET LOCAL search_path TO class_lab, public')
    await client.query("SET LOCAL statement_timeout = '5s'")
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  }
}
