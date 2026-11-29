# Deploy Northstar SQL Studio

## 1. Connect a PostgreSQL database

1. Open the project in v0 and select **Settings → Integrations** (or the project’s **Storage** section).
2. Choose **Neon** from the Vercel Marketplace and connect or provision a PostgreSQL database. The project uses `process.env.DATABASE_URL` and is compatible with other providers that supply a standard PostgreSQL connection string.
3. Confirm the integration has added `DATABASE_URL` to the project’s Development, Preview, and Production environments.

## 2. Set the instructor password

1. Open **Settings → Vars** in v0, or the project’s Environment Variables in Vercel.
2. Add `ADMIN_PASSWORD` with a long, unique password. Add it to every environment where instructor access is needed.
3. Do not prefix either variable with `NEXT_PUBLIC_`.

`.env.example` documents the local variable names. Never commit actual credentials.

## 3. Deploy

1. Publish the project to Vercel from v0 or import the connected Git repository in Vercel.
2. Select the default Next.js build settings and deploy.
3. After deployment, open the app and select **Instructor mode → Sign in securely → Seed database**. This creates the sample `departments`, `courses`, `students`, `enrollments`, and `challenges` tables and idempotently inserts example records and guided lessons.
4. Use **Instructor mode** to run one-off SQL, create tables and records, or add and edit challenges. The student workspace discovers public tables and columns from PostgreSQL’s information schema.
5. To enable the shared classroom, run `database/class-lab-setup.sql` once in the connected PostgreSQL provider’s SQL editor as the database owner. This creates the isolated `class_lab` schema, restricted `class_lab_student` role, and a private `public.class_lab_settings` row-change setting (off by default). Students can open `/class-lab`; share that URL with the class. The instructor can sign in there to enable or disable row updates and deletes across student browsers. Reset still requires the `ADMIN_PASSWORD` and only drops tables inside `class_lab`.

## Database and security notes

- Student queries run under a dedicated `NOLOGIN` PostgreSQL role with `SELECT` access to public course tables and no access to the challenge answer table. Instructor SQL and the table builder refresh those grants after schema changes. Student queries accept one `SELECT` or `WITH` statement, execute in a read-only transaction with a five-second statement timeout, and return at most 500 rows.
- Instructor sessions use a signed, HTTP-only, SameSite cookie. Keep `ADMIN_PASSWORD` private and rotate it if it is exposed; rotating the value invalidates existing sessions.
- The instructor SQL console runs a single statement in a transaction with a ten-second statement timeout. Use it only for trusted course administration.
- The database initializer is available at `POST /api/admin/seed` and requires a valid instructor session.
- In production, grant the app’s database role only the privileges it needs. The app’s student transaction guard is defense-in-depth, not a replacement for database access controls.
