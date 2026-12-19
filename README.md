# NotePulse — Lecture PDFs to Flashcards, Quizzes & Revision Schedules

Turn student lecture-note PDFs into source-cited flashcards, multiple-choice quizzes, `ts-fsrs` spaced-repetition study sessions, and deterministic weekly revision schedules.

## Tech Stack

- **Framework**: Next.js (App Router), TypeScript, Tailwind CSS
- **Database, Auth & Storage**: Supabase (Postgres with Row-Level Security, Auth, private Storage bucket)
- **AI Generation**: Anthropic Claude API (server-only, model configured via `ANTHROPIC_MODEL`, default `claude-sonnet-5-5`)
- **Background Jobs**: Inngest
- **Spaced Repetition**: `ts-fsrs` (`Again`, `Hard`, `Good`, `Easy`)
- **Validation**: Zod (validates all AI output with 1 automatic retry)
- **Hosting**: Vercel

## Prerequisites

- Node.js 20+
- A [Supabase](https://supabase.com) project
- An [Anthropic](https://console.anthropic.com) API key
- An [Inngest](https://www.inngest.com) account (for production; local dev uses the free Inngest Dev Server)

## Local Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

> **Security**: Never expose `SUPABASE_SERVICE_ROLE_KEY` or `ANTHROPIC_API_KEY` to the browser. They are only accessed in server-only modules.

### 3. Apply the Supabase database migrations & RLS policies

Open the **SQL Editor** in your Supabase dashboard (or use the Supabase CLI) and run the migrations in order:

```text
supabase/migrations/0001_initial_schema.sql
supabase/migrations/0002_allow_powerpoint_uploads.sql
supabase/migrations/0003_document_summaries.sql
supabase/migrations/0004_webauthn_passkeys.sql
supabase/migrations/0005_increase_upload_limits.sql
supabase/migrations/0006_academic_coach_upgrade.sql
supabase/migrations/0007_learning_engine_mastery.sql
```

This creates:
- Core tables (`profiles`, `courses`, `documents`, `generation_jobs`, `flashcards`, `review_logs`, `quizzes`, `quiz_questions`, `quiz_attempts`, `daily_usage`, `schedule_completions`, `document_summaries`, `user_passkeys`)
- Academic Coach & Learning Engine tables (`ai_conversations`, `ai_messages`, `study_artifacts`, `mock_exams`, `user_achievements`, `user_notifications`, `concept_mastery`, `mistake_logs`, `study_sessions`, `ai_response_cache`) plus course module tagging, cognitive quiz levels, and onboarding/notification preferences on `profiles`
- Automatic `profiles` row creation trigger on user sign-up
- Strict Row-Level Security (RLS) policies on every table
- Private Storage bucket `lecture-pdfs` (up to 100 MB, PDF/PPT/PPTX/EPUB/TXT) with per-user folder RLS policies
- Atomic `consume_daily_generation_quota` RPC for per-user daily AI generation limits

In **Supabase Dashboard → Authentication → URL Configuration**, add:
- Site URL: `http://localhost:3000`
- Redirect URLs: `http://localhost:3000/auth/callback`

### 4. Run the development servers

Start Next.js:

```bash
npm run dev
```

In a second terminal, start the local Inngest Dev Server (required for Stage 3+ background jobs):

```bash
npx inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

Open [http://localhost:3000](http://localhost:3000).

## Running Tests & Checks

```bash
npm run typecheck
npm test
npm run build
```

## Deploying to Vercel

1. Push the repository to GitHub/GitLab/Bitbucket and import it into Vercel.
2. Add all environment variables from `.env.example` in **Vercel → Project Settings → Environment Variables** (setting `NEXT_PUBLIC_APP_URL` to your production URL).
3. Update **Supabase Authentication → URL Configuration** with your production URL and `https://<your-domain>/auth/callback`.
4. Connect your deployed `/api/inngest` endpoint in the **Inngest Cloud** dashboard (or install the Inngest Vercel integration) and set `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`.
