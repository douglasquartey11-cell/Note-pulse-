"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  GraduationCap,
  Layers,
  Target,
  TrendingUp,
} from "lucide-react";
import type { CourseExamReadiness } from "@/lib/exams/readiness";
import type {
  MilestoneAchievement,
  StudyHeatmapDay,
  WeeklyImprovementDelta,
} from "@/lib/progress/analytics";

interface ProgressHubProps {
  displayName: string;
  overallMasteryPct: number;
  masteredCards: number;
  totalCards: number;
  totalReviews: number;
  quizAccuracyPct: number | null;
  studyHours: number;
  currentStreak: number;
  activeDaysCount: number;
  heatmapDays: StudyHeatmapDay[];
  courseReadiness: CourseExamReadiness[];
  achievements: MilestoneAchievement[];
  improvementDelta: WeeklyImprovementDelta;
}

const HEATMAP_CELL_CLASSES: Record<StudyHeatmapDay["level"], string> = {
  0: "bg-[#e7ecf8] dark:bg-[#1a1252]",
  1: "bg-[#9ec5fa] dark:bg-[#1a3e8f]",
  2: "bg-[#4a94f3] dark:bg-[#1259cd]",
  3: "bg-[#1259cd] dark:bg-[#0a6de4]",
  4: "bg-[#070141] dark:bg-[#60a5fa]",
};

export function ProgressHub({
  displayName,
  overallMasteryPct,
  masteredCards,
  totalCards,
  totalReviews,
  quizAccuracyPct,
  studyHours,
  currentStreak,
  activeDaysCount,
  heatmapDays,
  courseReadiness,
  achievements,
  improvementDelta,
}: ProgressHubProps) {
  const [selectedDay, setSelectedDay] = useState<StudyHeatmapDay | null>(
    heatmapDays[heatmapDays.length - 1] ?? null
  );

  // Chunk 91 days into 13 columns of 7 days (GitHub-style grid)
  const weeks: StudyHeatmapDay[][] = [];
  for (let i = 0; i < heatmapDays.length; i += 7) {
    weeks.push(heatmapDays.slice(i, i + 7));
  }

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            My Progress
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {displayName}&apos;s live mastery, 90-day study consistency, exam
            readiness, and academic milestones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/study" className="btn-primary !h-10 px-4 text-xs">
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            Start Study Session
          </Link>
          <Link href="/exams" className="btn-secondary !h-10 px-4 text-xs">
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
            Exam Mode
          </Link>
        </div>
      </header>

      {/* "Am I actually improving?" Trend Card */}
      <section
        aria-label="Weekly improvement trend"
        className="panel flex flex-col gap-4 border-l-4 border-l-primary sm:flex-row sm:items-center sm:justify-between"
      >
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
            Am I actually improving?
          </p>
          <h2 className="mt-1 text-lg font-bold text-ink">
            {improvementDelta.headline}
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            {improvementDelta.subtext}
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5 shrink-0">
          <div className="rounded-xl border border-border bg-surface-muted/45 px-3.5 py-2 text-xs">
            <span className="block text-[10px] font-semibold uppercase text-ink-muted">
              7d Recall
            </span>
            <span className="font-bold text-ink">
              {improvementDelta.thisWeekRecallPct !== null
                ? `${improvementDelta.thisWeekRecallPct}%`
                : "—"}
              {improvementDelta.recallDeltaPct !== null && (
                <span
                  className={`ml-1.5 ${
                    improvementDelta.recallDeltaPct >= 0
                      ? "text-emerald-600"
                      : "text-rose-600"
                  }`}
                >
                  ({improvementDelta.recallDeltaPct >= 0 ? "+" : ""}
                  {improvementDelta.recallDeltaPct}%)
                </span>
              )}
            </span>
          </div>

          <div className="rounded-xl border border-border bg-surface-muted/45 px-3.5 py-2 text-xs">
            <span className="block text-[10px] font-semibold uppercase text-ink-muted">
              7d Quiz Acc.
            </span>
            <span className="font-bold text-ink">
              {improvementDelta.thisWeekQuizPct !== null
                ? `${improvementDelta.thisWeekQuizPct}%`
                : "—"}
              {improvementDelta.quizDeltaPct !== null && (
                <span
                  className={`ml-1.5 ${
                    improvementDelta.quizDeltaPct >= 0
                      ? "text-emerald-600"
                      : "text-rose-600"
                  }`}
                >
                  ({improvementDelta.quizDeltaPct >= 0 ? "+" : ""}
                  {improvementDelta.quizDeltaPct}%)
                </span>
              )}
            </span>
          </div>
        </div>
      </section>

      {/* Top 5 KPI Cards */}
      <section
        aria-label="Study progress metrics"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <div className="panel space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
            <Target className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Overall Mastery
          </div>
          <p className="text-3xl font-bold text-ink">{overallMasteryPct}%</p>
          <p className="text-[11px] text-ink-muted">
            Across {courseReadiness.length}{" "}
            {courseReadiness.length === 1 ? "course" : "courses"}
          </p>
        </div>

        <div className="panel space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
            <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Cards Mastered
          </div>
          <p className="text-3xl font-bold text-ink">{masteredCards}</p>
          <p className="text-[11px] text-ink-muted">
            of {totalCards} total · {totalReviews} reviews
          </p>
        </div>

        <div className="panel space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
            <TrendingUp className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Quiz Accuracy
          </div>
          <p className="text-3xl font-bold text-ink">
            {quizAccuracyPct !== null ? `${quizAccuracyPct}%` : "—"}
          </p>
          <p className="text-[11px] text-ink-muted">
            {quizAccuracyPct !== null
              ? "All saved quiz attempts"
              : "Take a quiz to track"}
          </p>
        </div>

        <div className="panel space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
            <Clock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            Study Hours (90d)
          </div>
          <p className="text-3xl font-bold text-ink">{studyHours}h</p>
          <p className="text-[11px] text-ink-muted">
            Active on {activeDaysCount} of 91 days
          </p>
        </div>

        <div className="panel space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
            <Flame className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
            Current Streak
          </div>
          <p className="text-3xl font-bold text-ink">
            {currentStreak}{" "}
            <span className="text-base font-semibold text-ink-muted">
              {currentStreak === 1 ? "day" : "days"}
            </span>
          </p>
          <p className="text-[11px] text-ink-muted">
            {currentStreak >= 7
              ? "Consistent weekly rhythm"
              : "Study daily to build momentum"}
          </p>
        </div>
      </section>

      {/* GitHub-Style 90-Day Study Activity Heatmap */}
      <section className="panel space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Calendar className="h-4 w-4 text-primary" aria-hidden="true" />
              Study Activity Heatmap (Last 13 Weeks)
            </h2>
            <p className="text-xs text-ink-muted">
              Select any day to inspect study sessions, flashcards reviewed,
              quiz questions answered, and study time.
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
            <span>Less</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                className={`h-3 w-3 rounded-[3px] ${HEATMAP_CELL_CLASSES[lvl]}`}
                aria-hidden="true"
              />
            ))}
            <span>More</span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-flex gap-1.5">
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1.5">
                {week.map((day) => {
                  const isSelected = selectedDay?.date === day.date;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedDay(day)}
                      onMouseEnter={() => setSelectedDay(day)}
                      aria-label={`${day.label}: ${day.cardsReviewed} cards reviewed, ${day.quizQuestionsAnswered} quiz questions, ${day.estimatedMinutes} minutes`}
                      className={`h-4 w-4 rounded-[4px] transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-primary sm:h-4.5 sm:w-4.5 ${
                        HEATMAP_CELL_CLASSES[day.level]
                      } ${isSelected ? "ring-2 ring-primary ring-offset-1" : ""}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {selectedDay && (
          <div className="grid gap-3 rounded-xl border border-border bg-surface-muted/40 p-3.5 sm:grid-cols-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Selected Day
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">
                {selectedDay.label}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Sessions
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">
                {selectedDay.studySessions}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Cards Reviewed
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">
                {selectedDay.cardsReviewed}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Quiz &amp; Mock Qs
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">
                {selectedDay.quizQuestionsAnswered +
                  selectedDay.mockExamQuestions}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Est. Study Time
              </p>
              <p className="mt-0.5 text-sm font-bold text-primary">
                {selectedDay.estimatedMinutes} min
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Course & Exam Readiness Breakdown */}
      <section className="panel space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">
              Courses &amp; Exam Readiness
            </h2>
            <p className="text-xs text-ink-muted">
              Real mastery and exam readiness calculated from your flashcards,
              quizzes, and mock exams.
            </p>
          </div>
          <Link
            href="/exams"
            className="text-xs font-semibold text-primary hover:underline"
          >
            Open Exam Mode →
          </Link>
        </div>

        {courseReadiness.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Create your first course and upload lecture notes to track
            course-level mastery here.
          </p>
        ) : (
          <div className="grid gap-3.5 md:grid-cols-2">
            {courseReadiness.map((c) => (
              <div
                key={c.courseId}
                className="rounded-xl border border-border bg-surface-muted/35 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/courses/${c.courseId}`}
                      className="truncate text-sm font-bold text-ink hover:text-primary"
                    >
                      {c.courseTitle}
                    </Link>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {c.daysRemaining === null
                        ? "No exam date set"
                        : c.daysRemaining > 0
                          ? `Exam in ${c.daysRemaining} ${
                              c.daysRemaining === 1 ? "day" : "days"
                            }`
                          : c.daysRemaining === 0
                            ? "Exam is today"
                            : "Exam passed"}
                    </p>
                  </div>
                  <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
                    {c.readinessPct}% ready
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${c.readinessPct}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span>Card mastery: {c.flashcardMasteryPct}%</span>
                  <span>
                    Quiz avg:{" "}
                    {c.quizAccuracyPct !== null ? `${c.quizAccuracyPct}%` : "—"}
                  </span>
                  <span>
                    {c.strongTopics.length} strong ·{" "}
                    {c.criticalTopics.length + c.needsWorkTopics.length} to
                    review
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Milestone Achievements */}
      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-ink">
              <Award className="h-4 w-4 text-primary" aria-hidden="true" />
              Study Milestones
            </h2>
            <p className="text-xs text-ink-muted">
              Unlocked automatically as you review flashcards, complete mock
              exams, and master courses.
            </p>
          </div>
          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            {unlockedCount} / {achievements.length} unlocked
          </span>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {achievements.map((ach) => (
            <article
              key={ach.key}
              className={`rounded-xl border p-4 space-y-2.5 transition ${
                ach.unlocked
                  ? "border-primary/40 bg-primary/5"
                  : "border-border bg-surface-muted/30 opacity-85"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-ink">{ach.title}</h3>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {ach.description}
                  </p>
                </div>
                {ach.unlocked ? (
                  <CheckCircle2
                    className="h-5 w-5 shrink-0 text-primary"
                    aria-label="Unlocked"
                  />
                ) : (
                  <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
                    {ach.progressPct}%
                  </span>
                )}
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-border">
                <div
                  className={`h-full rounded-full transition-all ${
                    ach.unlocked ? "bg-primary" : "bg-primary/50"
                  }`}
                  style={{ width: `${ach.progressPct}%` }}
                />
              </div>

              <p className="text-[11px] font-semibold text-ink-muted">
                {ach.progressLabel}
              </p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
