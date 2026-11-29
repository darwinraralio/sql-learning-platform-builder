CREATE SCHEMA IF NOT EXISTS class_lab;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'class_lab_student') THEN
    EXECUTE 'CREATE ROLE class_lab_student NOLOGIN';
  END IF;
  EXECUTE format('GRANT class_lab_student TO %I', current_user);
END
$$;

GRANT USAGE, CREATE ON SCHEMA class_lab TO class_lab_student;
GRANT USAGE ON SCHEMA public TO class_lab_student;
GRANT SELECT ON TABLE public.courses, public.departments, public.enrollments, public.students TO class_lab_student;
