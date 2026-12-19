-- ============================================================================
-- Migration 0007: NotePulse Personalized Learning Engine & Mastery System
-- 100% additive & idempotent — preserves all existing user data & RLS.
-- Run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Concept-level Learning Profile (central learning engine state)
CREATE TABLE IF NOT EXISTS public.concept_mastery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  concept_key text NOT NULL,
  concept_title text NOT NULL,
  module_label text,
  understanding_score smallint NOT NULL DEFAULT 0 CHECK (understanding_score BETWEEN 0 AND 100),
  recall_score smallint NOT NULL DEFAULT 0 CHECK (recall_score BETWEEN 0 AND 100),
  application_score smallint NOT NULL DEFAULT 0 CHECK (application_score BETWEEN 0 AND 100),
  accuracy_score smallint NOT NULL DEFAULT 0 CHECK (accuracy_score BETWEEN 0 AND 100),
  confidence_score smallint NOT NULL DEFAULT 0 CHECK (confidence_score BETWEEN 0 AND 100),
  mastery_score smallint NOT NULL DEFAULT 0 CHECK (mastery_score BETWEEN 0 AND 100),
  mistake_count integer NOT NULL DEFAULT 0 CHECK (mistake_count >= 0),
  difficulty_level smallint NOT NULL DEFAULT 1 CHECK (difficulty_level BETWEEN 1 AND 5),
  review_interval_days integer NOT NULL DEFAULT 1 CHECK (review_interval_days >= 0),
  last_reviewed_at timestamptz,
  next_review_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, course_id, concept_key)
);

CREATE INDEX IF NOT EXISTS idx_concept_mastery_user_course
  ON public.concept_mastery(user_id, course_id, mastery_score ASC);

ALTER TABLE public.concept_mastery ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'concept_mastery' AND policyname = 'concept_mastery_select_own') THEN
    CREATE POLICY "concept_mastery_select_own" ON public.concept_mastery FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'concept_mastery' AND policyname = 'concept_mastery_insert_own') THEN
    CREATE POLICY "concept_mastery_insert_own" ON public.concept_mastery FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'concept_mastery' AND policyname = 'concept_mastery_update_own') THEN
    CREATE POLICY "concept_mastery_update_own" ON public.concept_mastery FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'concept_mastery' AND policyname = 'concept_mastery_delete_own') THEN
    CREATE POLICY "concept_mastery_delete_own" ON public.concept_mastery FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.concept_mastery TO authenticated;
GRANT ALL ON TABLE public.concept_mastery TO service_role;

-- 2. Recorded Mistakes & "Why Did I Get This Wrong?" Diagnostics
CREATE TABLE IF NOT EXISTS public.mistake_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  concept_title text NOT NULL,
  question text NOT NULL,
  user_answer text NOT NULL,
  correct_answer text NOT NULL,
  misconception text,
  memory_hook text,
  retry_passed boolean NOT NULL DEFAULT false,
  source_page integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mistake_logs_user_course
  ON public.mistake_logs(user_id, course_id, created_at DESC);

ALTER TABLE public.mistake_logs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mistake_logs' AND policyname = 'mistake_logs_select_own') THEN
    CREATE POLICY "mistake_logs_select_own" ON public.mistake_logs FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mistake_logs' AND policyname = 'mistake_logs_insert_own') THEN
    CREATE POLICY "mistake_logs_insert_own" ON public.mistake_logs FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mistake_logs' AND policyname = 'mistake_logs_update_own') THEN
    CREATE POLICY "mistake_logs_update_own" ON public.mistake_logs FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mistake_logs' AND policyname = 'mistake_logs_delete_own') THEN
    CREATE POLICY "mistake_logs_delete_own" ON public.mistake_logs FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mistake_logs TO authenticated;
GRANT ALL ON TABLE public.mistake_logs TO service_role;

-- 3. Distraction-Free Focused Study Sessions
CREATE TABLE IF NOT EXISTS public.study_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.courses(id) ON DELETE SET NULL,
  target_minutes integer NOT NULL DEFAULT 25 CHECK (target_minutes BETWEEN 5 AND 180),
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  accuracy_pct smallint CHECK (accuracy_pct IS NULL OR accuracy_pct BETWEEN 0 AND 100),
  concepts_improved integer NOT NULL DEFAULT 0,
  needs_review_count integer NOT NULL DEFAULT 0,
  missions jsonb NOT NULL DEFAULT '[]'::jsonb,
  completed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_sessions_user
  ON public.study_sessions(user_id, completed_at DESC);

ALTER TABLE public.study_sessions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'study_sessions' AND policyname = 'study_sessions_select_own') THEN
    CREATE POLICY "study_sessions_select_own" ON public.study_sessions FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'study_sessions' AND policyname = 'study_sessions_insert_own') THEN
    CREATE POLICY "study_sessions_insert_own" ON public.study_sessions FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'study_sessions' AND policyname = 'study_sessions_delete_own') THEN
    CREATE POLICY "study_sessions_delete_own" ON public.study_sessions FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, DELETE ON TABLE public.study_sessions TO authenticated;
GRANT ALL ON TABLE public.study_sessions TO service_role;

-- 4. Server-Side AI Response Cache (AI Cost Control & Instant Repeat Lookups)
CREATE TABLE IF NOT EXISTS public.ai_response_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cache_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('explanation', 'learn_topic', 'mistake_diagnosis')),
  payload jsonb NOT NULL,
  model_used text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, cache_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_response_cache_user_key
  ON public.ai_response_cache(user_id, cache_key);

ALTER TABLE public.ai_response_cache ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_response_cache' AND policyname = 'ai_response_cache_select_own') THEN
    CREATE POLICY "ai_response_cache_select_own" ON public.ai_response_cache FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_response_cache' AND policyname = 'ai_response_cache_insert_own') THEN
    CREATE POLICY "ai_response_cache_insert_own" ON public.ai_response_cache FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_response_cache' AND policyname = 'ai_response_cache_delete_own') THEN
    CREATE POLICY "ai_response_cache_delete_own" ON public.ai_response_cache FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, DELETE ON TABLE public.ai_response_cache TO authenticated;
GRANT ALL ON TABLE public.ai_response_cache TO service_role;

-- 5. Additive columns on existing tables
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS semester text;

ALTER TABLE public.flashcards
  ADD COLUMN IF NOT EXISTS card_mode text NOT NULL DEFAULT 'recall'
    CHECK (card_mode IN ('recall', 'explain', 'apply', 'compare'));

ALTER TABLE public.quiz_questions
  ADD COLUMN IF NOT EXISTS cognitive_level smallint NOT NULL DEFAULT 2
    CHECK (cognitive_level BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS concept_title text;
