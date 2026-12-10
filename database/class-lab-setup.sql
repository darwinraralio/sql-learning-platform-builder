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

CREATE TABLE IF NOT EXISTS public.class_lab_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  allow_student_row_changes BOOLEAN NOT NULL DEFAULT FALSE,
  module_visibility JSONB NOT NULL DEFAULT '{"sqlWorkspace": true, "guidedLessons": true, "challengeArena": true, "classLab": true, "formDesigner": true, "leaderboard": true}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.class_lab_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
REVOKE ALL ON TABLE public.class_lab_settings FROM PUBLIC;
REVOKE ALL ON TABLE public.class_lab_settings FROM class_lab_student;
