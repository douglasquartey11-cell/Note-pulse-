-- ============================================================================
-- Lecture-to-Study Platform: Initial Schema, RLS Policies, Storage & Quota RPC
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Utility trigger: keep updated_at fresh
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  weekly_availability_minutes jsonb NOT NULL DEFAULT '{
    "mon": 45,
    "tue": 45,
    "wed": 45,
    "thu": 45,
    "fri": 45,
    "sat": 60,
    "sun": 60
  }'::jsonb,
  daily_new_card_limit integer NOT NULL DEFAULT 20 CHECK (daily_new_card_limit BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Auto-create a profile row when a new auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''), split_part(NEW.email, '@', 1))
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. courses
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120),
  description text,
  exam_date date,
  color text NOT NULL DEFAULT 'indigo' CHECK (color IN ('indigo', 'emerald', 'amber', 'rose', 'sky', 'violet')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_courses_user_id ON public.courses(user_id);
CREATE INDEX IF NOT EXISTS idx_courses_user_exam_date ON public.courses(user_id, exam_date);

CREATE TRIGGER trg_courses_updated_at
  BEFORE UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. documents (PDFs in private bucket `lecture-pdfs`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  file_name text NOT NULL CHECK (char_length(trim(file_name)) BETWEEN 1 AND 255),
  storage_path text NOT NULL UNIQUE,
  file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 20971520),
  page_count integer CHECK (page_count IS NULL OR (page_count >= 1 AND page_count <= 50)),
  status text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploading', 'uploaded', 'processing', 'ready', 'failed')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_documents_user_course ON public.documents(user_id, course_id);

CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. generation_jobs (Inngest background job progress & error states)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
  job_type text NOT NULL CHECK (job_type IN ('flashcards', 'quiz')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'extracting', 'generating', 'validating', 'completed', 'failed')),
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  stage_message text,
  result_count integer NOT NULL DEFAULT 0 CHECK (result_count >= 0),
  result_id uuid,
  error_message text,
  model_used text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  inngest_event_id text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_generation_jobs_user_created ON public.generation_jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_course ON public.generation_jobs(course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generation_jobs_document ON public.generation_jobs(document_id, created_at DESC);

CREATE TRIGGER trg_generation_jobs_updated_at
  BEFORE UPDATE ON public.generation_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. flashcards (source-cited cards + ts-fsrs scheduling state)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.flashcards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  front text NOT NULL CHECK (char_length(trim(front)) > 0),
  back text NOT NULL CHECK (char_length(trim(back)) > 0),
  source_page integer NOT NULL CHECK (source_page >= 1 AND source_page <= 50),
  source_excerpt text,
  due_at timestamptz NOT NULL DEFAULT now(),
  stability double precision NOT NULL DEFAULT 0,
  difficulty double precision NOT NULL DEFAULT 0,
  elapsed_days integer NOT NULL DEFAULT 0,
  scheduled_days integer NOT NULL DEFAULT 0,
  learning_steps integer NOT NULL DEFAULT 0,
  reps integer NOT NULL DEFAULT 0,
  lapses integer NOT NULL DEFAULT 0,
  state smallint NOT NULL DEFAULT 0 CHECK (state IN (0, 1, 2, 3)),
  last_review_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_flashcards_user_course ON public.flashcards(user_id, course_id);
CREATE INDEX IF NOT EXISTS idx_flashcards_user_due ON public.flashcards(user_id, due_at);
CREATE INDEX IF NOT EXISTS idx_flashcards_document ON public.flashcards(document_id);

CREATE TRIGGER trg_flashcards_updated_at
  BEFORE UPDATE ON public.flashcards
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. review_logs (immutable FSRS study history)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.review_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  flashcard_id uuid NOT NULL REFERENCES public.flashcards(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating IN (1, 2, 3, 4)),
  state smallint NOT NULL CHECK (state IN (0, 1, 2, 3)),
  due_at timestamptz NOT NULL,
  stability double precision NOT NULL,
  difficulty double precision NOT NULL,
  elapsed_days integer NOT NULL,
  scheduled_days integer NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_review_logs_user_reviewed ON public.review_logs(user_id, reviewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_review_logs_flashcard ON public.review_logs(flashcard_id);

-- ----------------------------------------------------------------------------
-- 7. quizzes, quiz_questions, quiz_attempts
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quizzes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  question_count integer NOT NULL DEFAULT 0 CHECK (question_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quizzes_user_course ON public.quizzes(user_id, course_id);

CREATE TABLE IF NOT EXISTS public.quiz_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  question text NOT NULL CHECK (char_length(trim(question)) > 0),
  options jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) = 4),
  correct_index smallint NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  explanation text NOT NULL CHECK (char_length(trim(explanation)) > 0),
  source_page integer NOT NULL CHECK (source_page >= 1 AND source_page <= 50)
);

CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_pos ON public.quiz_questions(quiz_id, position);

CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  answers jsonb NOT NULL,
  score integer NOT NULL CHECK (score >= 0),
  total_questions integer NOT NULL CHECK (total_questions > 0),
  completed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_quiz ON public.quiz_attempts(user_id, quiz_id, completed_at DESC);

-- ----------------------------------------------------------------------------
-- 8. daily_usage (per-user daily AI generation rate limit)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.daily_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  generation_count integer NOT NULL DEFAULT 0 CHECK (generation_count >= 0),
  PRIMARY KEY (user_id, usage_date)
);

CREATE OR REPLACE FUNCTION public.consume_daily_generation_quota(p_limit integer DEFAULT 10)
RETURNS TABLE(allowed boolean, used integer, remaining integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'UTC')::date;
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  INSERT INTO public.daily_usage (user_id, usage_date, generation_count)
  VALUES (v_uid, v_today, 0)
  ON CONFLICT (user_id, usage_date) DO NOTHING;

  UPDATE public.daily_usage
  SET generation_count = generation_count + 1
  WHERE user_id = v_uid
    AND usage_date = v_today
    AND generation_count < p_limit
  RETURNING generation_count INTO v_count;

  IF FOUND THEN
    RETURN QUERY SELECT true, v_count, GREATEST(p_limit - v_count, 0);
  ELSE
    SELECT generation_count INTO v_count
    FROM public.daily_usage
    WHERE user_id = v_uid AND usage_date = v_today;

    RETURN QUERY SELECT false, COALESCE(v_count, p_limit), 0;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_daily_generation_quota(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_daily_generation_quota(integer) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. schedule_completions (checked-off weekly revision blocks)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.schedule_completions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  scheduled_date date NOT NULL,
  block_type text NOT NULL CHECK (block_type IN ('review_cards', 'new_cards', 'practice_quiz')),
  completed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id, scheduled_date, block_type)
);

CREATE INDEX IF NOT EXISTS idx_schedule_completions_user_date ON public.schedule_completions(user_id, scheduled_date);

-- ============================================================================
-- TABLE GRANTS (least-privilege for authenticated; RLS enforces row ownership)
-- ============================================================================

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.courses,
  public.documents,
  public.generation_jobs,
  public.flashcards
  TO authenticated;
GRANT SELECT, INSERT ON
  public.review_logs,
  public.quiz_questions,
  public.quiz_attempts
  TO authenticated;
GRANT SELECT, INSERT, DELETE ON
  public.quizzes,
  public.schedule_completions
  TO authenticated;
GRANT SELECT ON public.daily_usage TO authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- ============================================================================
-- ROW-LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flashcards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.review_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_completions ENABLE ROW LEVEL SECURITY;

-- profiles
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT USING (auth.uid() = id);
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- courses
CREATE POLICY "courses_select_own" ON public.courses
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "courses_insert_own" ON public.courses
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "courses_update_own" ON public.courses
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "courses_delete_own" ON public.courses
  FOR DELETE USING (auth.uid() = user_id);

-- documents
CREATE POLICY "documents_select_own" ON public.documents
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "documents_insert_own" ON public.documents
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.user_id = auth.uid())
  );
CREATE POLICY "documents_update_own" ON public.documents
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.user_id = auth.uid())
  );
CREATE POLICY "documents_delete_own" ON public.documents
  FOR DELETE USING (auth.uid() = user_id);

-- generation_jobs
CREATE POLICY "generation_jobs_select_own" ON public.generation_jobs
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "generation_jobs_insert_own" ON public.generation_jobs
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.user_id = auth.uid())
  );
CREATE POLICY "generation_jobs_update_own" ON public.generation_jobs
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "generation_jobs_delete_own" ON public.generation_jobs
  FOR DELETE USING (auth.uid() = user_id);

-- flashcards
CREATE POLICY "flashcards_select_own" ON public.flashcards
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "flashcards_insert_own" ON public.flashcards
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.user_id = auth.uid())
  );
CREATE POLICY "flashcards_update_own" ON public.flashcards
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.user_id = auth.uid())
  );
CREATE POLICY "flashcards_delete_own" ON public.flashcards
  FOR DELETE USING (auth.uid() = user_id);

-- review_logs
CREATE POLICY "review_logs_select_own" ON public.review_logs
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "review_logs_insert_own" ON public.review_logs
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.flashcards f WHERE f.id = flashcard_id AND f.user_id = auth.uid())
  );

-- quizzes
CREATE POLICY "quizzes_select_own" ON public.quizzes
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "quizzes_insert_own" ON public.quizzes
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.user_id = auth.uid())
  );
CREATE POLICY "quizzes_delete_own" ON public.quizzes
  FOR DELETE USING (auth.uid() = user_id);

-- quiz_questions
CREATE POLICY "quiz_questions_select_own" ON public.quiz_questions
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "quiz_questions_insert_own" ON public.quiz_questions
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.quizzes q WHERE q.id = quiz_id AND q.user_id = auth.uid())
  );

-- quiz_attempts
CREATE POLICY "quiz_attempts_select_own" ON public.quiz_attempts
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "quiz_attempts_insert_own" ON public.quiz_attempts
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.quizzes q WHERE q.id = quiz_id AND q.user_id = auth.uid())
  );

-- daily_usage (read-only for authenticated users; mutated via consume_daily_generation_quota RPC)
CREATE POLICY "daily_usage_select_own" ON public.daily_usage
  FOR SELECT USING (auth.uid() = user_id);

-- schedule_completions
CREATE POLICY "schedule_completions_select_own" ON public.schedule_completions
  FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "schedule_completions_insert_own" ON public.schedule_completions
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_id AND c.user_id = auth.uid())
  );
CREATE POLICY "schedule_completions_delete_own" ON public.schedule_completions
  FOR DELETE USING (auth.uid() = user_id);

-- ============================================================================
-- SUPABASE STORAGE: PRIVATE BUCKET `lecture-pdfs` + FOLDER-SCOPED RLS
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'lecture-pdfs',
  'lecture-pdfs',
  false,
  20971520,
  ARRAY[
    'application/pdf',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/octet-stream'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "lecture_pdfs_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'lecture-pdfs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "lecture_pdfs_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'lecture-pdfs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "lecture_pdfs_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'lecture-pdfs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'lecture-pdfs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "lecture_pdfs_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'lecture-pdfs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
