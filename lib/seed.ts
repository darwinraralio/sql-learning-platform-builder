import type { Pool } from 'pg'
import { ensureStudentDatabaseRole } from '@/lib/student-role'

const starterSchema = [
  `CREATE TABLE IF NOT EXISTS public.departments (
    department_id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    building TEXT NOT NULL,
    budget NUMERIC(12,2) NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS public.courses (
    course_id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    department_id INTEGER NOT NULL REFERENCES public.departments(department_id) ON DELETE RESTRICT,
    credits INTEGER NOT NULL,
    semester TEXT NOT NULL,
    capacity INTEGER NOT NULL DEFAULT 30
  )`,
  `CREATE TABLE IF NOT EXISTS public.students (
    student_id SERIAL PRIMARY KEY,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    major TEXT NOT NULL,
    department_id INTEGER NOT NULL REFERENCES public.departments(department_id) ON DELETE RESTRICT,
    enrolled_on DATE NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.enrollments (
    enrollment_id SERIAL PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES public.students(student_id) ON DELETE CASCADE,
    course_id INTEGER NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
    semester TEXT NOT NULL,
    grade TEXT,
    enrolled_at DATE NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS public.challenges (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL UNIQUE,
    topic TEXT NOT NULL,
    difficulty TEXT NOT NULL CHECK (difficulty IN ('Beginner', 'Intermediate', 'Advanced')),
    prompt TEXT NOT NULL,
    reference_query TEXT NOT NULL,
    hint TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
]

const seedStatements = [
  `INSERT INTO public.departments (name, building, budget) VALUES
    ('Computer Science', 'Mercer Hall', 482000.00),
    ('Mathematics', 'Newton Center', 315000.00),
    ('Biology', 'Fielding Science', 527500.00),
    ('History', 'Founders Hall', 198000.00)
    ON CONFLICT (name) DO NOTHING`,
  `INSERT INTO public.courses (title, department_id, credits, semester, capacity)
   SELECT seed.title, departments.department_id, seed.credits, seed.semester, seed.capacity
   FROM (VALUES
     ('Database Systems', 'Computer Science', 4, 'Fall 2026', 32),
     ('Data Structures', 'Computer Science', 4, 'Fall 2026', 36),
     ('Discrete Mathematics', 'Mathematics', 3, 'Fall 2026', 28),
     ('Introduction to Statistics', 'Mathematics', 3, 'Fall 2026', 40),
     ('Molecular Biology', 'Biology', 4, 'Fall 2026', 24),
     ('Modern World History', 'History', 3, 'Fall 2026', 30)
   ) AS seed(title, department_name, credits, semester, capacity)
   JOIN public.departments ON departments.name = seed.department_name
   WHERE NOT EXISTS (SELECT 1 FROM public.courses c WHERE c.title = seed.title AND c.semester = seed.semester)`,
  `INSERT INTO public.students (first_name, last_name, email, major, department_id, enrolled_on)
   SELECT seed.first_name, seed.last_name, seed.email, seed.major, departments.department_id, seed.enrolled_on::date
   FROM (VALUES
     ('Maya', 'Chen', 'maya.chen@northstar.edu', 'Computer Science', 'Computer Science', '2024-08-26'),
     ('Ethan', 'Brooks', 'ethan.brooks@northstar.edu', 'Applied Mathematics', 'Mathematics', '2023-08-28'),
     ('Sofia', 'Patel', 'sofia.patel@northstar.edu', 'Computer Science', 'Computer Science', '2025-01-13'),
     ('Noah', 'Williams', 'noah.williams@northstar.edu', 'Biology', 'Biology', '2022-08-29'),
     ('Amara', 'Okafor', 'amara.okafor@northstar.edu', 'History', 'History', '2024-01-16'),
     ('Leo', 'Martinez', 'leo.martinez@northstar.edu', 'Computer Science', 'Computer Science', '2023-01-17'),
     ('Ivy', 'Thompson', 'ivy.thompson@northstar.edu', 'Biology', 'Biology', '2025-08-25'),
     ('Caleb', 'Kim', 'caleb.kim@northstar.edu', 'Applied Mathematics', 'Mathematics', '2024-08-26')
   ) AS seed(first_name, last_name, email, major, department_name, enrolled_on)
   JOIN public.departments ON departments.name = seed.department_name
   ON CONFLICT (email) DO NOTHING`,
  `INSERT INTO public.enrollments (student_id, course_id, semester, grade, enrolled_at)
   SELECT students.student_id, courses.course_id, seed.semester, seed.grade, seed.enrolled_at::date
   FROM (VALUES
     ('maya.chen@northstar.edu', 'Database Systems', 'Fall 2026', 'A', '2026-08-28'),
     ('maya.chen@northstar.edu', 'Data Structures', 'Fall 2026', 'A-', '2026-08-28'),
     ('ethan.brooks@northstar.edu', 'Discrete Mathematics', 'Fall 2026', 'B+', '2026-08-29'),
     ('ethan.brooks@northstar.edu', 'Introduction to Statistics', 'Fall 2026', 'A', '2026-08-29'),
     ('sofia.patel@northstar.edu', 'Database Systems', 'Fall 2026', 'A-', '2026-08-28'),
     ('sofia.patel@northstar.edu', 'Data Structures', 'Fall 2026', 'B+', '2026-08-28'),
     ('noah.williams@northstar.edu', 'Molecular Biology', 'Fall 2026', NULL, '2026-08-30'),
     ('amara.okafor@northstar.edu', 'Modern World History', 'Fall 2026', 'A', '2026-08-27'),
     ('leo.martinez@northstar.edu', 'Database Systems', 'Fall 2026', 'B', '2026-08-28'),
     ('ivy.thompson@northstar.edu', 'Molecular Biology', 'Fall 2026', NULL, '2026-08-30'),
     ('caleb.kim@northstar.edu', 'Discrete Mathematics', 'Fall 2026', 'A-', '2026-08-29')
   ) AS seed(student_email, course_title, semester, grade, enrolled_at)
   JOIN public.students ON students.email = seed.student_email
   JOIN public.courses ON courses.title = seed.course_title
   WHERE NOT EXISTS (
     SELECT 1 FROM public.enrollments e
     WHERE e.student_id = students.student_id AND e.course_id = courses.course_id AND e.semester = seed.semester
   )`,
]

const starterChallenges = [
  {
    title: 'Find every student', topic: 'SELECT · WHERE · ORDER BY · LIMIT', difficulty: 'Beginner',
    prompt: 'Show each student\'s first name, last name, and major. Sort the results by last name A–Z.',
    reference: 'SELECT first_name, last_name, major FROM students ORDER BY last_name ASC',
    hint: 'Choose only the three requested columns, then sort by last_name.',
  },
  {
    title: 'Large course sections', topic: 'SELECT · WHERE · ORDER BY · LIMIT', difficulty: 'Beginner',
    prompt: 'Find courses with a capacity of at least 30 seats. Return the title and capacity, largest sections first.',
    reference: 'SELECT title, capacity FROM courses WHERE capacity >= 30 ORDER BY capacity DESC',
    hint: 'Use a comparison in WHERE, then sort capacity in descending order.',
  },
  {
    title: 'Students per major', topic: 'COUNT · GROUP BY', difficulty: 'Intermediate',
    prompt: 'Count how many students are in each major. Return major and student_count, sorted from most to fewest.',
    reference: 'SELECT major, COUNT(*) AS student_count FROM students GROUP BY major ORDER BY student_count DESC, major ASC',
    hint: 'Group by major and give COUNT(*) the alias student_count.',
  },
  {
    title: 'Average credits by department', topic: 'AVG · GROUP BY · HAVING', difficulty: 'Intermediate',
    prompt: 'For each department offering at least two courses, show its name and average course credits. Round to one decimal place.',
    reference: 'SELECT d.name AS department, ROUND(AVG(c.credits), 1) AS average_credits FROM departments d JOIN courses c ON c.department_id = d.department_id GROUP BY d.name HAVING COUNT(c.course_id) >= 2 ORDER BY d.name',
    hint: 'Join departments to courses, group by department name, and filter groups with HAVING.',
  },
  {
    title: 'Join students and courses', topic: 'INNER JOIN', difficulty: 'Intermediate',
    prompt: 'List the student first and last name, course title, and grade for every enrollment. Sort by student last name, then course title.',
    reference: 'SELECT s.first_name, s.last_name, c.title, e.grade FROM students s INNER JOIN enrollments e ON e.student_id = s.student_id INNER JOIN courses c ON c.course_id = e.course_id ORDER BY s.last_name, c.title',
    hint: 'Connect enrollments to students by student_id and to courses by course_id.',
  },
  {
    title: 'Courses with no enrollments', topic: 'LEFT JOIN · NULL', difficulty: 'Advanced',
    prompt: 'Find any courses without an enrollment. Return the course title and course_id.',
    reference: 'SELECT c.title, c.course_id FROM courses c LEFT JOIN enrollments e ON e.course_id = c.course_id WHERE e.enrollment_id IS NULL ORDER BY c.title',
    hint: 'Use a LEFT JOIN and keep rows where the enrollment-side key IS NULL.',
  },
  {
    title: 'Students without a grade', topic: 'NULL handling', difficulty: 'Beginner',
    prompt: 'Show each student and course where a grade has not been recorded yet. Return first name, course title, and grade.',
    reference: 'SELECT s.first_name, c.title, e.grade FROM enrollments e JOIN students s ON s.student_id = e.student_id JOIN courses c ON c.course_id = e.course_id WHERE e.grade IS NULL ORDER BY s.first_name, c.title',
    hint: 'Check for missing grades with IS NULL rather than = NULL.',
  },
  {
    title: 'Above-average course credits', topic: 'Subqueries', difficulty: 'Advanced',
    prompt: 'Find courses with more credits than the average course. Return the title and credits, highest first.',
    reference: 'SELECT title, credits FROM courses WHERE credits > (SELECT AVG(credits) FROM courses) ORDER BY credits DESC, title',
    hint: 'Use a scalar subquery that calculates AVG(credits) in the WHERE condition.',
  },
]

export async function seedStarterDatabase(pool: Pool) {
  for (const statement of starterSchema) await pool.query(statement)
  for (const statement of seedStatements) await pool.query(statement)
  await ensureStudentDatabaseRole(pool)
  for (let index = 0; index < starterChallenges.length; index += 1) {
    const challenge = starterChallenges[index]
    await pool.query(
      `INSERT INTO public.challenges (title, topic, difficulty, prompt, reference_query, hint, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (title) DO NOTHING`,
      [challenge.title, challenge.topic, challenge.difficulty, challenge.prompt, challenge.reference, challenge.hint, index + 1],
    )
  }
}
