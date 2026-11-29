import type { Pool, PoolClient } from 'pg'

const roleName = 'northstar_sql_student'

export async function ensureStudentDatabaseRole(database: Pool | PoolClient) {
  await database.query(`
    DO $northstar$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${roleName}') THEN
        CREATE ROLE ${roleName} NOLOGIN;
      END IF;
      EXECUTE format('GRANT ${roleName} TO %I', current_user);
    END
    $northstar$
  `)
  await database.query('GRANT USAGE ON SCHEMA public TO northstar_sql_student')
  await database.query('GRANT SELECT ON ALL TABLES IN SCHEMA public TO northstar_sql_student')
  await database.query(`
    DO $northstar$
    BEGIN
      IF to_regclass('public.challenges') IS NOT NULL THEN
        REVOKE ALL PRIVILEGES ON TABLE public.challenges FROM northstar_sql_student;
      END IF;
    END
    $northstar$
  `)
}

export async function grantStudentTableRead(database: Pool | PoolClient, tableName: string) {
  const identifier = `"${tableName.replaceAll('"', '""')}"`
  await database.query(`GRANT SELECT ON TABLE public.${identifier} TO northstar_sql_student`)
}
