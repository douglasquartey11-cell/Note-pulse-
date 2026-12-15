-- ============================================================================
-- Migration 0006: NotePulse Academic Coach & Study Companion Upgrade
-- 100% additive & idempotent — preserves all existing user data & RLS.
-- Run once in Supabase SQL Editor.
-- ============================================================================

-- 1. Profile onboarding, teaching mode & notification preferences
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS study_level text
    CHECK (study_level IS NULL OR study_level IN ('university', 'high_school', 'self_learning')),
  ADD COLUMN IF NOT EXISTS subjects text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS daily_study_minutes integer NOT NULL DEFAULT 60
    CHECK (daily_study_minutes BETWEEN 15 AND 480),
  ADD COLUMN IF NOT EXISTS preferred_teaching_mode text NOT NULL DEFAULT 'professor'
    CHECK (preferred_teaching_mode IN ('professor', 'beginner', 'exam', 'buddy', 'socratic')),
  ADD COLUMN IF NOT EXISTS notification_preferences jsonb NOT NULL
    DEFAULT '{"due_cards":true,"exam_reminders":true,"streak_reminders":true,"progress_updates":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz;

-- 2. Course module / week organization & document kind tagging
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS module_label text NOT NULL DEFAULT 'Week 1',
  ADD COLUMN IF NOT EXISTS document_kind text NOT NULL DEFAULT 'lecture'
    CHECK (document_kind IN ('lecture', 'past_paper', 'notes'));

CREATE INDEX IF NOT EXISTS idx_documents_course_module
  ON public.documents(user_id, course_id, module_label);

-- 3. AI Study Tutor & "Ask My Notes" conversations
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.courses(id) ON DELETE SET NULL,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT 'New Study Chat',
  teaching_mode text NOT NULL DEFAULT 'professor'
    CHECK (teaching_mode IN ('professor', 'beginner', 'exam', 'buddy', 'socratic')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_user
  ON public.ai_conversations(user_id, updated_at DESC);

ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_conversations' AND policyname = 'ai_conversations_select_own') THEN
    CREATE POLICY "ai_conversations_select_own" ON public.ai_conversations FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_conversations' AND policyname = 'ai_conversations_insert_own') THEN
    CREATE POLICY "ai_conversations_insert_own" ON public.ai_conversations FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_conversations' AND policyname = 'ai_conversations_update_own') THEN
    CREATE POLICY "ai_conversations_update_own" ON public.ai_conversations FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_conversations' AND policyname = 'ai_conversations_delete_own') THEN
    CREATE POLICY "ai_conversations_delete_own" ON public.ai_conversations FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_conversations TO authenticated;
GRANT ALL ON TABLE public.ai_conversations TO service_role;

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  citations jsonb NOT NULL DEFAULT '[]'::jsonb,
  teaching_mode text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conv
  ON public.ai_messages(user_id, conversation_id, created_at ASC);

ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_messages' AND policyname = 'ai_messages_select_own') THEN
    CREATE POLICY "ai_messages_select_own" ON public.ai_messages FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_messages' AND policyname = 'ai_messages_insert_own') THEN
    CREATE POLICY "ai_messages_insert_own" ON public.ai_messages FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'ai_messages' AND policyname = 'ai_messages_delete_own') THEN
    CREATE POLICY "ai_messages_delete_own" ON public.ai_messages FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, DELETE ON TABLE public.ai_messages TO authenticated;
GRANT ALL ON TABLE public.ai_messages TO service_role;

-- 4. Study Artifacts (Formula Sheets, Key Definitions, Past Paper Analyses)
CREATE TABLE IF NOT EXISTS public.study_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  artifact_type text NOT NULL CHECK (artifact_type IN ('formula_sheet', 'key_definitions', 'past_paper_analysis')),
  title text NOT NULL,
  payload jsonb NOT NULL,
  model_used text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_artifacts_user_type
  ON public.study_artifacts(user_id, artifact_type, created_at DESC);

ALTER TABLE public.study_artifacts ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'study_artifacts' AND policyname = 'study_artifacts_select_own') THEN
    CREATE POLICY "study_artifacts_select_own" ON public.study_artifacts FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'study_artifacts' AND policyname = 'study_artifacts_insert_own') THEN
    CREATE POLICY "study_artifacts_insert_own" ON public.study_artifacts FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'study_artifacts' AND policyname = 'study_artifacts_delete_own') THEN
    CREATE POLICY "study_artifacts_delete_own" ON public.study_artifacts FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, DELETE ON TABLE public.study_artifacts TO authenticated;
GRANT ALL ON TABLE public.study_artifacts TO service_role;

-- 5. Timed Mock Exams & Exam Mode
CREATE TABLE IF NOT EXISTS public.mock_exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  difficulty text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  question_types text[] NOT NULL DEFAULT ARRAY['mcq'],
  time_limit_minutes integer NOT NULL DEFAULT 30 CHECK (time_limit_minutes BETWEEN 5 AND 180),
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  answers jsonb,
  score integer,
  total_questions integer NOT NULL DEFAULT 0,
  elapsed_seconds integer,
  topic_breakdown jsonb,
  style_source text NOT NULL DEFAULT 'course_notes'
    CHECK (style_source IN ('course_notes', 'past_papers', 'lecturer_style')),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mock_exams_user_course
  ON public.mock_exams(user_id, course_id, created_at DESC);

ALTER TABLE public.mock_exams ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mock_exams' AND policyname = 'mock_exams_select_own') THEN
    CREATE POLICY "mock_exams_select_own" ON public.mock_exams FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mock_exams' AND policyname = 'mock_exams_insert_own') THEN
    CREATE POLICY "mock_exams_insert_own" ON public.mock_exams FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mock_exams' AND policyname = 'mock_exams_update_own') THEN
    CREATE POLICY "mock_exams_update_own" ON public.mock_exams FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mock_exams' AND policyname = 'mock_exams_delete_own') THEN
    CREATE POLICY "mock_exams_delete_own" ON public.mock_exams FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mock_exams TO authenticated;
GRANT ALL ON TABLE public.mock_exams TO service_role;

-- 6. Achievements & In-App Notifications
CREATE TABLE IF NOT EXISTS public.user_achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  achievement_key text NOT NULL,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, achievement_key)
);

ALTER TABLE public.user_achievements ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_achievements' AND policyname = 'user_achievements_select_own') THEN
    CREATE POLICY "user_achievements_select_own" ON public.user_achievements FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_achievements' AND policyname = 'user_achievements_insert_own') THEN
    CREATE POLICY "user_achievements_insert_own" ON public.user_achievements FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT ON TABLE public.user_achievements TO authenticated;
GRANT ALL ON TABLE public.user_achievements TO service_role;

CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  action_href text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user
  ON public.user_notifications(user_id, created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_notifications' AND policyname = 'user_notifications_select_own') THEN
    CREATE POLICY "user_notifications_select_own" ON public.user_notifications FOR SELECT USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_notifications' AND policyname = 'user_notifications_insert_own') THEN
    CREATE POLICY "user_notifications_insert_own" ON public.user_notifications FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_notifications' AND policyname = 'user_notifications_update_own') THEN
    CREATE POLICY "user_notifications_update_own" ON public.user_notifications FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_notifications' AND policyname = 'user_notifications_delete_own') THEN
    CREATE POLICY "user_notifications_delete_own" ON public.user_notifications FOR DELETE USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_notifications TO authenticated;
GRANT ALL ON TABLE public.user_notifications TO service_role;
