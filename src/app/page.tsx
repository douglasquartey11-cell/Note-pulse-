import Link from "next/link";
import {
  Brain,
  CalendarClock,
  CheckCircle2,
  FileText,
  Layers,
} from "lucide-react";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { NotePulseLogo } from "@/components/ui/notepulse-logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default async function HomePage() {
  let isSignedIn = false;
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      isSignedIn = Boolean(user);
    } catch {
      isSignedIn = false;
    }
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip text-[#070141]">
      <header className="glass-header safe-top sticky top-0 z-30 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-4">
          <Link
            href="/"
            aria-label="NotePulse home"
            className="flex min-w-0 shrink items-center rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7cc0ff]"
          >
            <NotePulseLogo variant="on-dark" size="md" showTagline />
          </Link>

          <nav aria-label="Primary" className="flex shrink-0 items-center gap-1.5 sm:gap-3">
            <ThemeToggle variant="dark-bar" />
            {isSignedIn ? (
              <Link
                href="/dashboard"
                className="btn-highlight !h-10 !px-3.5 !text-[13px] whitespace-nowrap sm:!h-11 sm:!px-[18px] sm:!text-[0.9375rem]"
              >
                Dashboard
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="type-nav inline-flex h-10 items-center whitespace-nowrap rounded-[8px] px-2.5 text-[13px] text-[#f6f8fc] transition hover:bg-[#1259cd] sm:h-11 sm:px-4 sm:text-[0.9375rem]"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="btn-highlight !h-10 !px-3 !text-[13px] whitespace-nowrap sm:!h-11 sm:!px-[18px] sm:!text-[0.9375rem]"
                >
                  Get started
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto max-w-6xl px-4 py-8 pb-[calc(3rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-16"
      >
        <section className="hero-card relative overflow-hidden !p-6 sm:!p-12">
          <div className="max-w-3xl">
            <h1 className="type-h1 !text-white">
              Turn lecture PDFs into flashcards, quizzes &amp; a weekly revision plan
            </h1>

            <p className="type-body mt-5 max-w-2xl text-[#edf1fb]">
              Upload your course slides and notes, generate page-cited study cards in the
              background, review with FSRS spaced repetition, and follow a weekly schedule
              built from your exam dates and available hours.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href={isSignedIn ? "/dashboard" : "/signup"}
                className="btn-highlight"
              >
                {isSignedIn ? "Go to Dashboard" : "Create free account"}
              </Link>
              {!isSignedIn && (
                <Link
                  href="/login"
                  className="type-nav inline-flex h-11 items-center justify-center rounded-[8px] border border-[#7cc0ff]/50 bg-[#070141]/40 px-5 text-white transition hover:bg-[#070141]"
                >
                  Log in to your notes
                </Link>
              )}
            </div>
          </div>
        </section>

        <section
          aria-labelledby="capabilities-heading"
          className="mt-16"
        >
          <h2 id="capabilities-heading" className="type-h2">
            Built for focused exam preparation
          </h2>
          <p className="type-body mt-2 max-w-2xl text-[#46507a]">
            Every study tool stays anchored to the pages you uploaded so you can verify
            every answer quickly.
          </p>

          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <FeatureCard
              icon={<FileText className="h-5 w-5 text-[#070141]" aria-hidden="true" />}
              title="Course PDFs & Slides"
              description="Organise up to 100 MB and 100-page/slide lecture PDFs and PowerPoints by course with optional exam dates."
            />
            <FeatureCard
              icon={<Layers className="h-5 w-5 text-[#070141]" aria-hidden="true" />}
              title="Page-Cited Cards"
              description="Background generation extracts key concepts strictly from your notes with source page numbers."
            />
            <FeatureCard
              icon={<Brain className="h-5 w-5 text-[#070141]" aria-hidden="true" />}
              title="FSRS Study & Quizzes"
              description="Review with Again, Hard, Good, and Easy ratings plus multiple-choice quizzes with explanations."
            />
            <FeatureCard
              icon={<CalendarClock className="h-5 w-5 text-[#070141]" aria-hidden="true" />}
              title="Weekly Schedule"
              description="Deterministic weekly plan balancing due cards, upcoming exams, and your daily study time."
            />
          </div>
        </section>

        <section className="panel mt-12">
          <h3 className="type-h3">Built for privacy &amp; reliability</h3>
          <ul className="type-body mt-4 grid gap-4 text-[#46507a] sm:grid-cols-3">
            <li className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-1 h-4 w-4 shrink-0 text-[#1259cd]"
                aria-hidden="true"
              />
              Row-level security isolates every student&apos;s notes, cards, and scores.
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-1 h-4 w-4 shrink-0 text-[#1259cd]"
                aria-hidden="true"
              />
              Server-only AI calls with strict Zod schema validation and automatic retry.
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-1 h-4 w-4 shrink-0 text-[#1259cd]"
                aria-hidden="true"
              />
              Generated decks and quizzes are saved permanently so you never regenerate.
            </li>
          </ul>
        </section>
      </main>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="panel flex flex-col">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[10px] bg-[#0a6de4]/15">
        {icon}
      </div>
      <h3 className="type-h3">{title}</h3>
      <p className="type-body mt-2 text-[#46507a]">{description}</p>
    </div>
  );
}
