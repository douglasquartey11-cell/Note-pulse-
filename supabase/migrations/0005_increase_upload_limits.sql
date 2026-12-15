-- ============================================================================
-- Migration 0005: Increase lecture upload limits to 100 MB & 100 pages/slides
-- Safe & idempotent: can be run multiple times in Supabase SQL Editor.
-- Note: Supabase Free Plan caps Storage object uploads at 50 MB project-wide;
-- Supabase Pro supports 100 MB+ objects automatically.
-- ============================================================================

-- 1. Update public.documents CHECK constraints (100 MB & 100 pages/slides)
ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS documents_file_size_bytes_check;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_file_size_bytes_check
  CHECK (file_size_bytes > 0 AND file_size_bytes <= 104857600);

ALTER TABLE public.documents
  DROP CONSTRAINT IF EXISTS documents_page_count_check;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_page_count_check
  CHECK (page_count IS NULL OR (page_count >= 1 AND page_count <= 100));

-- 2. Update public.flashcards source_page constraint (1..100)
ALTER TABLE public.flashcards
  DROP CONSTRAINT IF EXISTS flashcards_source_page_check;

ALTER TABLE public.flashcards
  ADD CONSTRAINT flashcards_source_page_check
  CHECK (source_page >= 1 AND source_page <= 100);

-- 3. Update public.quiz_questions source_page constraint (1..100)
ALTER TABLE public.quiz_questions
  DROP CONSTRAINT IF EXISTS quiz_questions_source_page_check;

ALTER TABLE public.quiz_questions
  ADD CONSTRAINT quiz_questions_source_page_check
  CHECK (source_page >= 1 AND source_page <= 100);

-- 4. Raise private storage bucket `lecture-pdfs` file size limit to 100 MB
UPDATE storage.buckets
SET file_size_limit = 104857600
WHERE id = 'lecture-pdfs';
