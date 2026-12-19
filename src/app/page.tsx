import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Brain,
  CalendarClock,
  ClipboardCheck,
  GraduationCap,
  Layers,
  MessageSquareText,
  Target,
} from "lucide-react";
import { isSupabaseConfigured } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { NotePulseLogo } from "@/components/ui/notepulse-logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { HeroWorkflowDemo } from "@/components/landing/hero-workflow-demo";

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Upload",
    description:
      "Upload lecture PDFs and PowerPoint decks organized by course and week.",
  },
  {
    step: "02",
    title: "Understand",
    description:
      "NotePulse parses your pages, identifies key topics, formulas, and definitions, and maps your workload.",
  },
  {
    step: "03",
    title: "Practice",
    description:
      "Generate page-cited flashcards, distinct quizzes, PDF summaries, and targeted exam questions.",
  },
  {
    step: "04",
    title: "Master",
    description:
      "Track recall across every topic so NotePulse always tells you exactly what to study next.",
  },
] as const;

const FEATURES = [
  {
    icon: Layers,
    title: "AI Flashcards",
    description:
      "Turn dense lecture slides into clear, page-cited flashcards you can edit, export, and review anywhere.",
  },
  {
    icon: ClipboardCheck,
    title: "Smart Quizzes",
    description:
      "Generate non-repeating practice questions grounded in your uploaded notes with instant slide references.",
  },
  {
    icon: Brain,
    title: "Spaced Repetition",
    description:
      "FSRS schedules every review at the optimal moment so concepts stick without cramming.",
  },
  {
    icon: CalendarClock,
    title: "Personalized Study Plans",
    description:
      "Deterministic weekly revision schedules built from your due cards, exam dates, and daily study hours.",
  },
  {
    icon: MessageSquareText,
    title: "AI Study Tutor",
    description:
      "Ask questions about your own lecture materials and get clear explanations anchored to exact pages.",
  },
  {
    icon: Target,
    title: "Weak Topic Detection",
    description:
      "Automatically surfaces the courses and concepts you miss most so every revision session counts.",
  },
  {
    icon: GraduationCap,
    title: "Exam Mode",
    description:
      "Prepare systematically with exam readiness tracking, timed practice, and focused revision blocks.",
  },
  {
    icon: BarChart3,
    title: "Progress Tracking",
    description:
      "See real study streaks, quiz accuracy, weekly reviews, and mastery trends from your own study history.",
  },
] as const;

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

          <nav
            aria-label="Primary"
            className="flex shrink-0 items-center gap-1.5 sm:gap-3"
          >
            <a
              href="#how-it-works"
              className="type-nav hidden h-10 items-center rounded-[8px] px-3 text-[#d5e2ff] transition hover:text-white md:inline-flex"
            >
              How it works
            </a>
            <a
              href="#features"
              className="type-nav hidden h-10 items-center rounded-[8px] px-3 text-[#d5e2ff] transition hover:text-white md:inline-flex"
            >
              Features
            </a>
            <ThemeToggle variant="dark-bar" />
            {isSignedIn ? (
              <Link
                href="/dashboard"
                className="btn-highlight !h-10 !px-3.5 !text-[13px] whitespace-nowrap sm:!h-11 sm:!px-[18px] sm:!text-[0.9375rem]"
              >
                Open Dashboard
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
                  Start free
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto max-w-6xl px-4 py-10 pb-[calc(3rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-16"
      >
        {/* Hero Section */}
        <section className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-6 lg:col-span-6">
            <p className="type-badge inline-flex items-center gap-2 rounded-full border border-[#d8e0f5] bg-white px-3.5 py-1.5 text-[#1259cd]">
              <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
              NotePulse knows what you need to study next
            </p>

            <h1 className="type-h1 text-[#070141]">
              Stop rereading. Start remembering.
            </h1>

            <p className="type-body max-w-xl text-[#46507a]">
              Upload your lecture notes and let NotePulse turn them into a
              personalized study system that teaches you, tests you, finds your
              weak areas, and tells you what to study next.
            </p>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
              <Link
                href={isSignedIn ? "/dashboard" : "/signup"}
                className="btn-primary"
              >
                {isSignedIn ? "Open Today's Plan" : "Start Studying Free"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <a href="#how-it-works" className="btn-secondary">
                See How It Works
              </a>
            </div>
          </div>

          <div className="lg:col-span-6">
            <HeroWorkflowDemo />
          </div>
        </section>

        {/* How It Works — 4 Steps */}
        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="mt-20 scroll-mt-24 sm:mt-24"
        >
          <div className="max-w-2xl">
            <p className="type-badge uppercase tracking-wider text-[#1259cd]">
              How it works
            </p>
            <h2 id="how-it-works-heading" className="type-h2 mt-2">
              From lecture slides to exam readiness in four steps
            </h2>
          </div>

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS.map((item) => (
              <div key={item.step} className="panel flex flex-col justify-between">
                <div>
                  <span
                    className="font-bold text-[#0a6de4]"
                    style={{ fontFamily: "var(--font-heading)", fontSize: "1.5rem" }}
                  >
                    {item.step}
                  </span>
                  <h3 className="type-h3 mt-3">{item.title}</h3>
                  <p className="type-body mt-2 text-sm text-[#46507a]">
                    {item.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Features Grid — 8 Capabilities */}
        <section
          id="features"
          aria-labelledby="features-heading"
          className="mt-20 scroll-mt-24 sm:mt-24"
        >
          <div className="max-w-2xl">
            <p className="type-badge uppercase tracking-wider text-[#1259cd]">
              Built for real coursework
            </p>
            <h2 id="features-heading" className="type-h2 mt-2">
              One focused study system instead of five scattered tools
            </h2>
            <p className="type-body mt-2 text-[#46507a]">
              Every flashcard, quiz explanation, and summary stays anchored to the
              exact page or slide you uploaded.
            </p>
          </div>

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <div key={title} className="panel flex flex-col">
                <div className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-[#0a6de4]/12 text-[#1259cd]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="type-h3 mt-4">{title}</h3>
                <p className="type-body mt-2 text-sm text-[#46507a]">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="hero-card mt-20 p-7 text-center sm:mt-24 sm:p-12">
          <h2 className="type-h1 mx-auto max-w-2xl !text-white">
            Stop rereading. Start learning.
          </h2>
          <p className="type-body mx-auto mt-3 max-w-xl text-[#d5e2ff]">
            Upload your notes and let NotePulse build the study system for you.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href={isSignedIn ? "/dashboard" : "/signup"}
              className="btn-highlight"
            >
              {isSignedIn ? "Go to Dashboard" : "Start Studying Free"}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            {!isSignedIn && (
              <Link
                href="/login"
                className="type-nav inline-flex h-11 items-center rounded-[8px] border border-white/30 px-5 text-white transition hover:bg-[#070141]"
              >
                Log in
              </Link>
            )}
          </div>
        </section>
      </main>

      {/* Clean Real Footer — zero fake links */}
      <footer className="border-t border-[#d8e0f5] bg-white/60">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div className="space-y-3">
            <NotePulseLogo variant="adaptive" size="sm" />
            <p className="type-badge !font-normal leading-relaxed text-[#46507a]">
              Turn lecture PDFs and slides into spaced-repetition flashcards,
              quizzes, summaries, and weekly exam revision plans.
            </p>
          </div>

          <div>
            <h3 className="type-badge uppercase tracking-wider text-[#070141]">
              Product
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-[#46507a]">
              <li>
                <a href="#features" className="hover:text-[#1259cd]">
                  Features
                </a>
              </li>
              <li>
                <a href="#how-it-works" className="hover:text-[#1259cd]">
                  How it works
                </a>
              </li>
              <li>
                <Link href="/signup" className="hover:text-[#1259cd]">
                  Create account
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-[#1259cd]">
                  Log in
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="type-badge uppercase tracking-wider text-[#070141]">
              Study Workspace
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-[#46507a]">
              <li>
                <Link href="/dashboard" className="hover:text-[#1259cd]">
                  Today&apos;s Revision
                </Link>
              </li>
              <li>
                <Link href="/courses" className="hover:text-[#1259cd]">
                  Courses &amp; Uploads
                </Link>
              </li>
              <li>
                <Link href="/summarize" className="hover:text-[#1259cd]">
                  PDF &amp; PPT Summarizer
                </Link>
              </li>
              <li>
                <Link href="/schedule" className="hover:text-[#1259cd]">
                  Weekly Schedule
                </Link>
              </li>
            </ul>
          </div>

          <div id="privacy-note">
            <h3 className="type-badge uppercase tracking-wider text-[#070141]">
              Privacy &amp; Security
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-[#46507a]">
              Your uploaded notes, flashcards, and quiz history are private to
              your account, protected by row-level security, and never shared
              with other students.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
