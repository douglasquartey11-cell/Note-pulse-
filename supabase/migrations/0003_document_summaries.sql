-- ============================================================================
-- NotePulse — Document / Book / PPT / PDF Summaries (Gemini 4 Neon)
-- Run in Supabase SQL Editor after 0001_initial_schema.sql
-- ============================================================================

create table if not exists public.document_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid references public.courses(id) on delete set null,
  document_id uuid references public.documents(id) on delete set null,
  source_name text not null,
  source_kind text not null check (source_kind in ('pdf', 'pptx', 'ppt', 'epub', 'txt')),
  unit_label text not null default 'page' check (unit_label in ('page', 'slide', 'chapter', 'section')),
  page_count integer not null check (page_count >= 1),
  depth text not null default 'comprehensive' check (depth in ('executive', 'comprehensive', 'deep_dive')),
  title text not null,
  overview text not null,
  key_takeaways jsonb not null default '[]'::jsonb,
  sections jsonb not null default '[]'::jsonb,
  key_terms jsonb not null default '[]'::jsonb,
  study_questions jsonb not null default '[]'::jsonb,
  calculations jsonb not null default '[]'::jsonb,
  diagrams jsonb not null default '[]'::jsonb,
  source_images jsonb not null default '[]'::jsonb,
  model_used text not null,
  created_at timestamptz not null default now()
);

-- Safe upgrade if 0003 was already run earlier
alter table public.document_summaries
  add column if not exists calculations jsonb not null default '[]'::jsonb;
alter table public.document_summaries
  add column if not exists diagrams jsonb not null default '[]'::jsonb;
alter table public.document_summaries
  add column if not exists source_images jsonb not null default '[]'::jsonb;

create index if not exists idx_document_summaries_user_created
  on public.document_summaries(user_id, created_at desc);

alter table public.document_summaries enable row level security;

create policy "document_summaries_select_own" on public.document_summaries
  for select using (auth.uid() = user_id);

create policy "document_summaries_insert_own" on public.document_summaries
  for insert with check (auth.uid() = user_id);

create policy "document_summaries_delete_own" on public.document_summaries
  for delete using (auth.uid() = user_id);

grant select, insert, delete on table public.document_summaries to authenticated;
grant all on table public.document_summaries to service_role;
