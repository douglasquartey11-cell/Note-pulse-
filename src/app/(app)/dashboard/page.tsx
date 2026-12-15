import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  FileUp,
  Flame,
  GraduationCap,
  Layers,
  Target,
  Trophy,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit, isSupabaseConfigured } from "@/lib/env";
import { GreetingBanner } from "@/components/dashboard/greeting-banner";
import { WhatToStudyButton } from "@/components/dashboard/what-to-study-button";
import {
  computeQuizAverage,
  computeStudyStreak,
  computeWeeklyReviewsChart,
  findNextExam,
  mapLectureStatus,
  summarizeDueQueue,
  type DashboardCourseRow,
  type DashboardDueCardRow,
  type DashboardLectureStatus,
  type DashboardQuizAttemptRow,
  type DashboardReviewLogRow,
} from "@/lib/dashboard/analytics";
import {
  buildDailyStudyPlan,
  computeStudyRecommendation,
  computeTopicMasterySplit,
} from "@/lib/dashboard/coach";

export const metadata: Metadata = {
  title: "Today's revision",
};

interface LectureRowView {
  id: string;
  courseId: string;
  lectureName: string;
  courseTitle: string;
  cardCount: number;
  status: DashboardLectureStatus;
}

const LECTURE_STATUS_STYLES: Record<DashboardLectureStatus, string> = {
  Ready: "bg-emerald-50 text-emerald-800 border border-emerald-200",
  Generating: "bg-[#0a6de4]/15 text-[#070141] border border-[#1259cd]/45",
  Failed: "bg-red-50 text-red-800 border border-red-200",
};

export default async function DashboardPage() {
  const now = new Date();
  const nowIso = now.toISOString();
  const todayUtc = nowIso.slice(0, 10);
  const thirtyDaysAgoIso = new Date(
    now.getTime() - 30 * 86_400_000
  ).toISOString();
  const dailyLimit = getDailyGenerationLimit();

  let courses: DashboardCourseRow[] = [];
  let dueCards: DashboardDueCardRow[] = [];
  let reviewLogs: DashboardReviewLogRow[] = [];
  let quizAttempts: DashboardQuizAttemptRow[] = [];
  let lectures: LectureRowView[] = [];
  let totalCards = 0;
  let quizCount = 0;
  let usedToday = 0;
  let displayName = "Student";

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const [
        profileRes,
        coursesRes,
        docsRes,
        cardsRes,
        reviewsRes,
        attemptsRes,
        jobsRes,
        usageRes,
        quizzesRes,
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("full_name")
          .eq("id", user.id)
          .maybeSingle(),
        supabase
          .from("courses")
          .select("id, title, exam_date")
          .eq("user_id", user.id)
          .order("exam_date", { ascending: true, nullsFirst: false }),
        supabase
          .from("documents")
          .select("id, course_id, file_name, status, created_at")
          .eq("user_id", user.id)
          .neq("status", "uploading")
          .order("created_at", { ascending: false })
          .limit(20),
        supabase
          .from("flashcards")
          .select("id, course_id, document_id, state, due_at")
          .eq("user_id", user.id),
        supabase
          .from("review_logs")
          .select("course_id, rating, reviewed_at")
          .eq("user_id", user.id)
          .gte("reviewed_at", thirtyDaysAgoIso)
          .order("reviewed_at", { ascending: false })
          .limit(2000),
        supabase
          .from("quiz_attempts")
          .select("course_id, score, total_questions, completed_at")
          .eq("user_id", user.id)
          .order("completed_at", { ascending: false })
          .limit(500),
        supabase
          .from("generation_jobs")
          .select("document_id, status, created_at")
          .eq("user_id", user.id)
          .eq("job_type", "flashcards")
          .order("created_at", { ascending: false })
          .limit(50),
        supabase
          .from("daily_usage")
          .select("generation_count")
          .eq("user_id", user.id)
          .eq("usage_date", todayUtc)
          .maybeSingle(),
        supabase
          .from("quizzes")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id),
      ]);

      quizCount = quizzesRes.count ?? 0;

      displayName =
        profileRes.data?.full_name ||
        (typeof user.user_metadata?.full_name === "string"
          ? user.user_metadata.full_name
          : null) ||
        user.email?.split("@")[0] ||
        "Student";

      courses = (coursesRes.data as DashboardCourseRow[] | null) ?? [];
      const courseMap = new Map(courses.map((c) => [c.id, c.title]));

      const allCards =
        (cardsRes.data as Array<{
          id: string;
          course_id: string;
          document_id: string | null;
          state: 0 | 1 | 2 | 3;
          due_at: string;
        }> | null) ?? [];

      totalCards = allCards.length;

      const cardCountByDoc = new Map<string, number>();
      const nowMs = now.getTime();
      dueCards = [];
      for (const card of allCards) {
        if (card.document_id) {
          cardCountByDoc.set(
            card.document_id,
            (cardCountByDoc.get(card.document_id) ?? 0) + 1
          );
        }
        if (new Date(card.due_at).getTime() <= nowMs) {
          dueCards.push({
            id: card.id,
            course_id: card.course_id,
            state: card.state,
          });
        }
      }

      reviewLogs = (reviewsRes.data as DashboardReviewLogRow[] | null) ?? [];
      quizAttempts =
        (attemptsRes.data as DashboardQuizAttemptRow[] | null) ?? [];

      const latestJobStatusByDoc = new Map<string, string>();
      for (const job of (jobsRes.data ?? []) as Array<{
        document_id: string | null;
        status: string;
      }>) {
        if (job.document_id && !latestJobStatusByDoc.has(job.document_id)) {
          latestJobStatusByDoc.set(job.document_id, job.status);
        }
      }

      lectures = (
        (docsRes.data as Array<{
          id: string;
          course_id: string;
          file_name: string;
          status: string;
        }> | null) ?? []
      ).map((doc) => ({
        id: doc.id,
        courseId: doc.course_id,
        lectureName: doc.file_name,
        courseTitle: courseMap.get(doc.course_id) ?? "Course",
        cardCount: cardCountByDoc.get(doc.id) ?? 0,
        status: mapLectureStatus(doc.status, latestJobStatusByDoc.get(doc.id)),
      }));

      usedToday = usageRes.data?.generation_count ?? 0;
    }
  }

  const dueSummary = summarizeDueQueue(dueCards, courses);
  const studyStreak = computeStudyStreak(
    [
      ...reviewLogs.map((r) => r.reviewed_at),
      ...quizAttempts.map((a) => a.completed_at),
    ],
    now
  );
  const quizAverage = computeQuizAverage(quizAttempts);
  const nextExam = findNextExam(courses, now);
  const weeklyBars = computeWeeklyReviewsChart(
    reviewLogs.map((r) => r.reviewed_at),
    now
  );
  const totalReviewsThisWeek = weeklyBars.reduce((sum, b) => sum + b.count, 0);
  const maxBarCount = Math.max(1, ...weeklyBars.map((b) => b.count));
  const masterySplit = computeTopicMasterySplit({
    courses,
    reviewLogs,
    quizAttempts,
    now,
  });
  const recommendation = computeStudyRecommendation({
    courses,
    dueCards,
    weakTopics: masterySplit.weakTopics,
    nextExam,
    totalCards,
    hasQuizzes: quizCount > 0,
  });
  const dailyPlan = buildDailyStudyPlan({
    dueCardsCount: dueSummary.totalDue,
    weakTopics: masterySplit.weakTopics,
    focusCourseId: dueSummary.focusCourseId,
    focusCourseLabel: dueSummary.focusCourseLabel,
    totalCards,
    hasQuizzes: quizCount > 0,
  });
  const remainingQuota = Math.max(dailyLimit - usedToday, 0);

  return (
    <div className="space-y-5">
      {/* Personal Greeting */}
      <GreetingBanner displayName={displayName} />

      {/* Header */}
      <header className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h2">Today&apos;s revision</h1>
          <p className="type-body mt-1 text-sm text-[#46507a]">
            Your study plan, mastery breakdown, and upcoming exams in one place.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <WhatToStudyButton recommendation={recommendation} />
          <Link href="/courses" className="btn-primary shrink-0">
            <FileUp className="h-4 w-4" aria-hidden="true" />
            Upload notes
          </Link>
        </div>
      </header>

      {/* Row 1: Today's Study Plan Hero Card + Progress Overview */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section
          aria-labelledby="due-focus-heading"
          className="hero-card flex flex-col justify-between lg:col-span-8"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="type-badge inline-flex items-center gap-1.5 rounded-full bg-[#070141] px-3 py-1 uppercase tracking-wide text-[#7cc0ff]">
                Today&apos;s plan
              </span>
              {dailyPlan.estimatedMinutes > 0 && (
                <span className="type-badge inline-flex items-center gap-1 text-[#edf1fb]">
                  <Clock className="h-3.5 w-3.5 text-[#7cc0ff]" aria-hidden="true" />
                  ~{dailyPlan.estimatedMinutes} min estimated
                </span>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2
                id="due-focus-heading"
                className="font-bold tracking-tight text-white"
                style={{
                  fontFamily: "var(--font-heading)",
                  fontSize: "clamp(2.5rem, 4.8vw, 3.75rem)",
                  lineHeight: 1.05,
                }}
              >
                {dueSummary.totalDue}
              </h2>
              <span
                className="font-semibold text-[#7cc0ff]"
                style={{
                  fontFamily: "var(--font-heading)",
                  fontSize: "clamp(1.15rem, 2vw, 1.5rem)",
                  lineHeight: 1.3,
                }}
              >
                {dueSummary.totalDue === 1 ? "flashcard due today" : "flashcards due today"}
              </span>
            </div>

            {/* Structured Today's Plan Breakdown */}
            <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
              <div className="rounded-[10px] border border-white/15 bg-[#070141]/40 px-3.5 py-2.5">
                <p className="type-badge text-[#7cc0ff]">Review</p>
                <p className="type-nav mt-0.5 font-semibold text-white">
                  {dailyPlan.reviewCardsCount}{" "}
                  {dailyPlan.reviewCardsCount === 1 ? "flashcard" : "flashcards"}
                </p>
              </div>
              <div className="rounded-[10px] border border-white/15 bg-[#070141]/40 px-3.5 py-2.5">
                <p className="type-badge text-[#7cc0ff]">Practice</p>
                <p className="type-nav mt-0.5 font-semibold text-white">
                  {dailyPlan.practiceQuestionsCount > 0
                    ? `${dailyPlan.practiceQuestionsCount} quiz questions`
                    : "Generate a quiz"}
                </p>
              </div>
              <div className="rounded-[10px] border border-white/15 bg-[#070141]/40 px-3.5 py-2.5">
                <p className="type-badge text-[#7cc0ff]">Focus</p>
                <p className="type-nav mt-0.5 truncate font-semibold text-white">
                  {totalCards > 0 ? dailyPlan.focusTopicLabel : "Upload first lecture"}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            {dueSummary.totalDue > 0 || totalCards > 0 ? (
              <Link href={dailyPlan.sessionHref} className="btn-highlight">
                Start Today&apos;s Session
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link href="/courses" className="btn-highlight">
                Upload your first lecture
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            <Link
              href="/quizzes"
              className="type-nav inline-flex h-11 items-center rounded-[8px] border border-white/25 px-4 text-white transition hover:bg-[#070141]"
            >
              Take a quiz
            </Link>
            <Link
              href="/schedule"
              className="type-nav inline-flex h-11 items-center rounded-[8px] border border-white/25 px-4 text-white transition hover:bg-[#070141]"
            >
              Weekly plan
            </Link>
          </div>
        </section>

        {/* Progress Overview Panel */}
        <section
          aria-labelledby="progress-heading"
          className="panel flex flex-col justify-between lg:col-span-4"
        >
          <div>
            <h2 id="progress-heading" className="type-h3">
              Study progress
            </h2>

            <dl className="mt-4 divide-y divide-[#e7ecf8]">
              <div className="flex items-center justify-between py-3 first:pt-0">
                <dt className="type-nav flex items-center gap-2 text-[#46507a]">
                  <GraduationCap
                    className="h-4 w-4 text-[#1259cd]"
                    aria-hidden="true"
                  />
                  Overall mastery
                </dt>
                <dd className="type-h3">
                  {masterySplit.overallMastery !== null
                    ? `${masterySplit.overallMastery}%`
                    : "—"}
                </dd>
              </div>

              <div className="flex items-center justify-between py-3">
                <dt className="type-nav flex items-center gap-2 text-[#46507a]">
                  <Flame
                    className="h-4 w-4 text-[#1259cd]"
                    aria-hidden="true"
                  />
                  Study streak
                </dt>
                <dd className="type-h3">
                  {studyStreak} {studyStreak === 1 ? "day" : "days"}
                </dd>
              </div>

              <div className="flex items-center justify-between py-3">
                <dt className="type-nav flex items-center gap-2 text-[#46507a]">
                  <Trophy
                    className="h-4 w-4 text-[#1259cd]"
                    aria-hidden="true"
                  />
                  Quiz accuracy
                </dt>
                <dd className="type-h3">
                  {quizAverage !== null ? `${quizAverage}%` : "—"}
                </dd>
              </div>

              <div className="flex items-center justify-between py-3">
                <dt className="type-nav flex items-center gap-2 text-[#46507a]">
                  <Layers
                    className="h-4 w-4 text-[#1259cd]"
                    aria-hidden="true"
                  />
                  Study time (7d)
                </dt>
                <dd className="type-h3">
                  {masterySplit.weeklyStudyMinutes > 0
                    ? `${masterySplit.weeklyStudyMinutes} min`
                    : "0 min"}
                </dd>
              </div>

              <div className="flex items-start justify-between gap-2 py-3 last:pb-0">
                <dt className="type-nav flex items-center gap-2 text-[#46507a]">
                  <Calendar
                    className="h-4 w-4 text-[#1259cd]"
                    aria-hidden="true"
                  />
                  Next exam
                </dt>
                <dd className="text-right">
                  {nextExam ? (
                    <>
                      <span className="type-h3 block">
                        {nextExam.daysRemaining === 0
                          ? "Today"
                          : nextExam.daysRemaining === 1
                            ? "1 day"
                            : `${nextExam.daysRemaining} days`}
                      </span>
                      <span className="type-badge !font-normal text-[#46507a]">
                        {nextExam.courseTitle}
                      </span>
                    </>
                  ) : (
                    <span className="type-nav text-[#46507a]">Not set</span>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          <div className="glass-inset mt-4 flex items-center justify-between rounded-[8px] px-3 py-2.5">
            <span className="type-badge text-[#46507a]">
              AI runs left today
            </span>
            <span className="type-badge text-[#070141]">
              {remainingQuota} / {dailyLimit}
            </span>
          </div>
        </section>
      </div>

      {/* Row 2: Topics You Need to Review + Strong Topics & Weekly Reviews */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section
          aria-labelledby="weakest-topics-heading"
          className="panel flex flex-col justify-between"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="weakest-topics-heading" className="type-h3">
                  Topics you need to review
                </h2>
                <p className="type-badge mt-1 !font-normal text-[#46507a]">
                  Detected automatically from your flashcard recall and quiz scores
                </p>
              </div>
              <Target className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />
            </div>

            {masterySplit.weakTopics.length === 0 ? (
              <div className="mt-5 rounded-[10px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] px-5 py-7 text-center">
                <p className="type-nav text-[#070141]">
                  {masterySplit.strongTopics.length > 0
                    ? "No weak topics right now — great mastery!"
                    : "No study accuracy data yet"}
                </p>
                <p className="type-badge mt-1 !font-normal text-[#46507a]">
                  {masterySplit.strongTopics.length > 0
                    ? "Keep reviewing due cards to maintain your retention."
                    : "Complete flashcard reviews or a practice quiz to see which courses need extra focus."}
                </p>
              </div>
            ) : (
              <ul className="mt-5 space-y-4">
                {masterySplit.weakTopics.map((topic) => (
                  <li key={topic.courseId}>
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/study?courseId=${topic.courseId}&mode=weak`}
                        className="type-nav truncate text-[#070141] hover:text-[#1259cd] hover:underline"
                      >
                        {topic.courseTitle}
                      </Link>
                      <span className="type-badge shrink-0 rounded-full bg-[#0a6de4]/15 px-2.5 py-0.5 text-[#070141]">
                        {topic.percentCorrect}% mastery
                      </span>
                    </div>
                    <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#e7ecf8]">
                      <div
                        className={`h-full rounded-full ${
                          topic.percentCorrect < 55
                            ? "bg-red-500"
                            : "bg-[#0a6de4]"
                        }`}
                        style={{ width: `${Math.max(topic.percentCorrect, 4)}%` }}
                      />
                    </div>
                    <p className="type-badge mt-1 !font-normal text-[#46507a]">
                      {topic.totalChecks}{" "}
                      {topic.totalChecks === 1 ? "check" : "checks"} recorded
                    </p>
                  </li>
                ))}
              </ul>
            )}

            {/* Positive Reinforcement: Strong Topics */}
            {masterySplit.strongTopics.length > 0 && (
              <div className="mt-6 border-t border-[#e7ecf8] pt-4">
                <p className="type-badge uppercase tracking-wide text-emerald-700">
                  You&apos;re doing well
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {masterySplit.strongTopics.map((topic) => (
                    <span
                      key={topic.courseId}
                      className="type-badge inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {topic.courseTitle} ({topic.percentCorrect}%)
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {masterySplit.weakTopics.length > 0 && (
            <div className="mt-5 border-t border-[#e7ecf8] pt-4">
              <Link
                href={`/study?courseId=${masterySplit.weakTopics[0].courseId}&mode=weak`}
                className="btn-primary w-full"
              >
                Practice weak topics
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          )}
        </section>

        <section aria-labelledby="weekly-reviews-heading" className="panel">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 id="weekly-reviews-heading" className="type-h3">
                Reviews this week
              </h2>
              <p className="type-badge mt-1 !font-normal text-[#46507a]">
                {totalReviewsThisWeek}{" "}
                {totalReviewsThisWeek === 1 ? "review" : "reviews"} completed Mon–Sun
              </p>
            </div>
            <BarChart3 className="h-5 w-5 text-[#1259cd]" aria-hidden="true" />
          </div>

          <div
            role="img"
            aria-label={`Weekly reviews bar chart totaling ${totalReviewsThisWeek} reviews across Monday to Sunday`}
            className="mt-6 grid h-48 grid-cols-7 items-end gap-2.5 sm:gap-4"
          >
            {weeklyBars.map((bar) => {
              const heightPct =
                bar.count > 0
                  ? Math.max(12, Math.round((bar.count / maxBarCount) * 100))
                  : 4;

              return (
                <div
                  key={bar.dateIso}
                  className="flex h-full flex-col items-center justify-end gap-2"
                >
                  <span className="type-badge text-[#46507a]">
                    {bar.count > 0 ? bar.count : ""}
                  </span>
                  <div className="flex w-full flex-1 items-end">
                    <div
                      title={`${bar.dayLabel}: ${bar.count} reviews`}
                      className={`chart-bar w-full rounded-t-[8px] transition-all ${
                        bar.isToday
                          ? "bg-[#0a6de4] ring-2 ring-[#7cc0ff]"
                          : bar.count > 0
                            ? "bg-[#1259cd]"
                            : "bg-[#d8e0f5]"
                      }`}
                      style={{
                        height: `${heightPct}%`,
                        animationDelay: `${140 + weeklyBars.indexOf(bar) * 55}ms`,
                      }}
                    />
                  </div>
                  <span
                    className={`type-badge ${
                      bar.isToday
                        ? "rounded-full bg-[#0a6de4] px-2 py-0.5 text-white"
                        : "text-[#46507a]"
                    }`}
                  >
                    {bar.dayLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 3: Lectures Table (scrolls sideways on narrow screens) */}
      <section aria-labelledby="lectures-table-heading" className="panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="lectures-table-heading" className="type-h3">
              Lectures
            </h2>
            <p className="type-badge mt-1 !font-normal text-[#46507a]">
              Recent uploaded PDFs and flashcard generation status
            </p>
          </div>
          {lectures.length > 0 && (
            <Link
              href="/courses"
              className="type-nav text-[#1259cd] hover:text-[#070141] hover:underline"
            >
              View all courses
            </Link>
          )}
        </div>

        {lectures.length === 0 ? (
          <div className="mt-5 rounded-[12px] border border-dashed border-[#1259cd]/45 bg-[#f6f8fc] px-5 py-10 text-center">
            <FileText
              className="mx-auto h-8 w-8 text-[#1259cd]"
              aria-hidden="true"
            />
            <h3 className="type-h3 mt-3">Upload your first lecture</h3>
            <p className="type-body mx-auto mt-1 max-w-md text-[#46507a]">
              Create a course and upload a lecture-note PDF or PowerPoint (up to 100 MB and 100 pages/slides)
              to generate flashcards and quizzes.
            </p>
            <div className="mt-5 flex justify-center">
              <Link href="/courses" className="btn-primary">
                <FileUp className="h-4 w-4" aria-hidden="true" />
                Upload notes
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-4 -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <table className="w-full min-w-[540px] border-collapse text-left">
              <thead>
                <tr className="type-badge border-b border-[#d8e0f5] uppercase tracking-wide text-[#46507a]">
                  <th scope="col" className="py-3 pr-4">
                    Lecture
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Course
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Cards
                  </th>
                  <th scope="col" className="py-3 pl-3 text-right">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e7ecf8]">
                {lectures.map((lecture) => (
                  <tr key={lecture.id} className="hover:bg-[#f6f8fc]/70">
                    <td className="py-3.5 pr-4">
                      <Link
                        href={`/courses/${lecture.courseId}`}
                        className="type-nav flex items-center gap-2 text-[#070141] hover:text-[#1259cd] hover:underline"
                      >
                        <FileText
                          className="h-4 w-4 shrink-0 text-[#1259cd]"
                          aria-hidden="true"
                        />
                        <span className="truncate">{lecture.lectureName}</span>
                      </Link>
                    </td>
                    <td className="type-nav px-3 py-3.5 text-[#46507a]">
                      {lecture.courseTitle}
                    </td>
                    <td className="type-nav px-3 py-3.5 text-[#070141]">
                      {lecture.cardCount}
                    </td>
                    <td className="py-3.5 pl-3 text-right">
                      <span
                        className={`type-badge inline-flex rounded-full px-2.5 py-1 ${
                          LECTURE_STATUS_STYLES[lecture.status]
                        }`}
                      >
                        {lecture.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
