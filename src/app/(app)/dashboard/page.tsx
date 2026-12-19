import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar,
  Clock,
  FileText,
  FileUp,
  Flame,
  GraduationCap,
  Layers,
  Target,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit, isSupabaseConfigured } from "@/lib/env";
import { GreetingBanner } from "@/components/dashboard/greeting-banner";
import { WhatToStudyButton } from "@/components/dashboard/what-to-study-button";
import {
  computeStudyStreak,
  computeWeeklyReviewsChart,
  findNextExam,
  mapLectureStatus,
  type DashboardCourseRow,
  type DashboardDueCardRow,
  type DashboardLectureStatus,
  type DashboardQuizAttemptRow,
  type DashboardReviewLogRow,
} from "@/lib/dashboard/analytics";
import {
  computeStudyRecommendation,
  computeTopicMasterySplit,
} from "@/lib/dashboard/coach";
import { buildLearningDashboardBrief } from "@/lib/learning/engine";
import type { ConceptMasteryRecord } from "@/types/database";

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

const BAND_LABELS = {
  strong: {
    label: "Strong",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    bar: "bg-emerald-500",
  },
  needs_practice: {
    label: "Needs Practice",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    bar: "bg-[#0a6de4]",
  },
  weak: {
    label: "Weak",
    badge: "bg-rose-50 text-rose-800 border-rose-200",
    bar: "bg-rose-500",
  },
} as const;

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
  let allCardsRaw: Array<{
    id: string;
    course_id: string;
    document_id: string | null;
    state: 0 | 1 | 2 | 3;
    reps: number;
    lapses: number;
    due_at: string;
    last_review_at: string | null;
  }> = [];
  let rawDocs: Array<{
    id: string;
    course_id: string;
    file_name: string;
    status: string;
    module_label?: string | null;
  }> = [];
  let reviewLogs: DashboardReviewLogRow[] = [];
  let quizAttempts: DashboardQuizAttemptRow[] = [];
  let conceptMastery: ConceptMasteryRecord[] = [];
  let mistakeLogs: Array<{
    course_id: string;
    document_id: string | null;
    concept_title: string;
    retry_passed: boolean;
  }> = [];
  let mockExams: Array<{
    course_id: string;
    score: number | null;
    total_questions: number;
  }> = [];
  let lectures: LectureRowView[] = [];
  let totalCards = 0;
  let quizCount = 0;
  let usedToday = 0;
  let dailyGoalMinutes = 35;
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
        conceptRes,
        mistakesRes,
        mocksRes,
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("full_name, daily_study_minutes")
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
          .limit(25),
        supabase
          .from("flashcards")
          .select(
            "id, course_id, document_id, state, reps, lapses, due_at, last_review_at"
          )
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
        supabase
          .from("concept_mastery")
          .select("*")
          .eq("user_id", user.id)
          .limit(60),
        supabase
          .from("mistake_logs")
          .select("course_id, document_id, concept_title, retry_passed")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase
          .from("mock_exams")
          .select("course_id, score, total_questions")
          .eq("user_id", user.id)
          .limit(40),
      ]);

      quizCount = quizzesRes.count ?? 0;

      const profileData = profileRes.data as {
        full_name?: string | null;
        daily_study_minutes?: number | null;
      } | null;

      displayName =
        profileData?.full_name ||
        (typeof user.user_metadata?.full_name === "string"
          ? user.user_metadata.full_name
          : null) ||
        user.email?.split("@")[0] ||
        "Student";

      if (
        profileData &&
        typeof profileData.daily_study_minutes === "number" &&
        profileData.daily_study_minutes >= 15
      ) {
        dailyGoalMinutes = profileData.daily_study_minutes;
      }

      courses = (coursesRes.data as DashboardCourseRow[] | null) ?? [];
      const courseMap = new Map(courses.map((c) => [c.id, c.title]));

      allCardsRaw =
        (cardsRes.data as typeof allCardsRaw | null) ?? [];
      totalCards = allCardsRaw.length;

      const cardCountByDoc = new Map<string, number>();
      const nowMs = now.getTime();
      dueCards = [];
      for (const card of allCardsRaw) {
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

      if (!conceptRes.error && conceptRes.data) {
        conceptMastery = conceptRes.data as ConceptMasteryRecord[];
      }
      if (!mistakesRes.error && mistakesRes.data) {
        mistakeLogs = mistakesRes.data as typeof mistakeLogs;
      }
      if (!mocksRes.error && mocksRes.data) {
        mockExams = mocksRes.data as typeof mockExams;
      }

      const latestJobStatusByDoc = new Map<string, string>();
      for (const job of (jobsRes.data ?? []) as Array<{
        document_id: string | null;
        status: string;
      }>) {
        if (job.document_id && !latestJobStatusByDoc.has(job.document_id)) {
          latestJobStatusByDoc.set(job.document_id, job.status);
        }
      }

      rawDocs = (docsRes.data as typeof rawDocs | null) ?? [];

      lectures = rawDocs.map((doc) => ({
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

  const studyStreak = computeStudyStreak(
    [
      ...reviewLogs.map((r) => r.reviewed_at),
      ...quizAttempts.map((a) => a.completed_at),
    ],
    now
  );
  const nextExamLegacy = findNextExam(courses, now);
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
    nextExam: nextExamLegacy,
    totalCards,
    hasQuizzes: quizCount > 0,
  });

  const brief = buildLearningDashboardBrief({
    courses,
    documents: rawDocs,
    flashcards: allCardsRaw,
    reviewLogs,
    quizAttempts,
    conceptMastery,
    mistakeLogs,
    mockExams,
    dailyGoalMinutes,
    studyStreak,
    now,
  });

  const remainingQuota = Math.max(dailyLimit - usedToday, 0);
  const topKnowledgeMap = brief.knowledgeMap.slice(0, 6);

  return (
    <div className="space-y-5">
      {/* A. Greeting + Today's Goal */}
      <GreetingBanner displayName={displayName} />

      <header className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h2">Today&apos;s revision</h1>
          <p className="type-body mt-1 text-sm text-[#46507a]">
            Let&apos;s make today&apos;s study session count — here is what you should study next.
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

      {/* B. Today's Study Goal Progress Strip */}
      <section aria-label="Today's study goal" className="panel space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#1259cd]" aria-hidden="true" />
            <span className="type-badge uppercase tracking-wider text-[#1259cd]">
              Today&apos;s Goal · {brief.overview.dailyGoalMinutes} minutes
            </span>
          </div>
          <span className="type-badge text-[#070141]">
            {brief.overview.todayStudyMinutes} / {brief.overview.dailyGoalMinutes} min
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#e7ecf8]">
          <div
            className="h-full rounded-full bg-[#0a6de4] transition-all duration-500"
            style={{ width: `${Math.max(brief.overview.goalProgressPct, brief.overview.todayStudyMinutes > 0 ? 5 : 0)}%` }}
          />
        </div>
      </section>

      {/* C + D + E + F: Priority Topic (Hero Focal Point) + Action Queue & Exam Countdown */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* C. Priority Topic Hero Card */}
        <section
          aria-labelledby="priority-topic-heading"
          className="hero-card flex flex-col justify-between lg:col-span-7"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="type-badge inline-flex items-center gap-1.5 rounded-full bg-[#070141] px-3 py-1 uppercase tracking-wide text-[#7cc0ff]">
                Priority Topic
              </span>
              {brief.priorityTopic && (
                <span className="type-badge text-[#edf1fb]">
                  {brief.priorityTopic.masteryPct}% mastery · ~12 min
                </span>
              )}
            </div>

            {brief.priorityTopic ? (
              <>
                <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-[#7cc0ff]">
                  {brief.priorityTopic.courseTitle}
                </p>
                <h2
                  id="priority-topic-heading"
                  className="mt-1 font-bold tracking-tight text-white"
                  style={{
                    fontFamily: "var(--font-heading)",
                    fontSize: "clamp(1.65rem, 3.2vw, 2.35rem)",
                    lineHeight: 1.18,
                  }}
                >
                  {brief.priorityTopic.topicTitle}
                </h2>
                <p className="mt-2.5 max-w-xl text-sm text-[#edf1fb]/90">
                  {brief.priorityTopic.priorityReason}
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2.5">
                  <div className="rounded-[10px] border border-white/15 bg-[#070141]/40 px-3 py-2">
                    <p className="type-badge text-[#7cc0ff]">Mastery</p>
                    <p className="type-nav mt-0.5 font-semibold text-white">
                      {brief.priorityTopic.masteryPct}%
                    </p>
                  </div>
                  <div className="rounded-[10px] border border-white/15 bg-[#070141]/40 px-3 py-2">
                    <p className="type-badge text-[#7cc0ff]">Due Cards</p>
                    <p className="type-nav mt-0.5 font-semibold text-white">
                      {brief.priorityTopic.dueCardsCount}
                    </p>
                  </div>
                  <div className="rounded-[10px] border border-white/15 bg-[#070141]/40 px-3 py-2">
                    <p className="type-badge text-[#7cc0ff]">Mistakes</p>
                    <p className="type-nav mt-0.5 font-semibold text-white">
                      {brief.priorityTopic.mistakes}
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <>
                <h2
                  id="priority-topic-heading"
                  className="mt-4 font-bold tracking-tight text-white"
                  style={{
                    fontFamily: "var(--font-heading)",
                    fontSize: "clamp(1.6rem, 3vw, 2.2rem)",
                    lineHeight: 1.2,
                  }}
                >
                  Upload your first lecture
                </h2>
                <p className="mt-2 max-w-xl text-sm text-[#edf1fb]/90">
                  Upload a lecture PDF or PowerPoint and NotePulse will map your topics, teach tough concepts step-by-step, and schedule spaced reviews.
                </p>
              </>
            )}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            {brief.priorityTopic ? (
              <>
                <Link href={brief.priorityTopic.learnHref} className="btn-highlight">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  Start Learning
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/study"
                  className="type-nav inline-flex h-11 items-center rounded-[8px] border border-white/25 px-4 text-white transition hover:bg-[#070141]"
                >
                  Smart Spaced Review ({brief.reviewQueue.dueNowCount})
                </Link>
              </>
            ) : (
              <Link href="/courses" className="btn-highlight">
                Upload your first lecture
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        </section>

        {/* D + E + F: Ready for Review, Up Next, Exam Countdown */}
        <div className="flex flex-col gap-4 lg:col-span-5">
          {/* D. Ready for Review */}
          <section className="panel flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="type-badge uppercase tracking-wider text-[#1259cd]">
                Ready for Review
              </p>
              <p className="type-h3 mt-1 truncate">
                {brief.reviewQueue.dueNowCount > 0
                  ? `${brief.reviewQueue.topCourseTitle ?? "Due concepts"}`
                  : "All caught up"}
              </p>
              <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
                {brief.reviewQueue.dueNowCount > 0
                  ? `${brief.reviewQueue.dueNowCount} ${
                      brief.reviewQueue.dueNowCount === 1 ? "card" : "cards"
                    } · ~${brief.reviewQueue.estimatedMinutes} min`
                  : `${brief.reviewQueue.upcomingCount} upcoming in spaced queue`}
              </p>
            </div>
            <Link
              href={
                brief.reviewQueue.topCourseId
                  ? `/study?courseId=${encodeURIComponent(brief.reviewQueue.topCourseId)}`
                  : "/study"
              }
              className="btn-primary !h-10 shrink-0 px-3.5 text-xs"
            >
              Review Now
            </Link>
          </section>

          {/* E. Up Next */}
          <section className="panel flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="type-badge uppercase tracking-wider text-[#46507a]">
                Up Next
              </p>
              <p className="type-nav mt-1 truncate font-semibold text-[#070141]">
                {brief.upNext
                  ? `${brief.upNext.courseTitle} — ${brief.upNext.topicLabel}`
                  : "Add more lectures to queue upcoming topics"}
              </p>
              <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
                {brief.upNext ? brief.upNext.whenLabel : "Scheduled automatically"}
              </p>
            </div>
            {brief.upNext && (
              <Link
                href={brief.upNext.href}
                className="btn-secondary !h-9 shrink-0 px-3 text-xs"
              >
                Open
              </Link>
            )}
          </section>

          {/* F. Exam Countdown */}
          <section className="panel flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="type-badge inline-flex items-center gap-1.5 uppercase tracking-wider text-[#1259cd]">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                {brief.nextExam ? `${brief.nextExam.courseTitle} Exam` : "Exam Countdown"}
              </p>
              <p className="type-h3 mt-1">
                {brief.nextExam
                  ? brief.nextExam.daysRemaining === 0
                    ? "Exam is today"
                    : `${brief.nextExam.daysRemaining} ${
                        brief.nextExam.daysRemaining === 1 ? "day" : "days"
                      } remaining`
                  : "No exam date set"}
              </p>
              <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
                {brief.nextExam
                  ? `${brief.nextExam.readinessPct}% exam readiness`
                  : "Set an exam date inside any course"}
              </p>
            </div>
            <Link
              href={brief.nextExam ? brief.nextExam.href : "/exams"}
              className="btn-secondary !h-10 shrink-0 px-3.5 text-xs"
            >
              Enter Exam Mode
            </Link>
          </section>
        </div>
      </div>

      {/* G. Knowledge Overview Strip */}
      <section
        aria-label="Knowledge overview"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        <div className="panel space-y-1">
          <p className="type-badge flex items-center gap-1.5 text-[#46507a]">
            <GraduationCap className="h-3.5 w-3.5 text-[#1259cd]" aria-hidden="true" />
            Overall Mastery
          </p>
          <p className="type-h2">
            {brief.overview.overallMasteryPct !== null
              ? `${brief.overview.overallMasteryPct}%`
              : "—"}
          </p>
        </div>

        <div className="panel space-y-1">
          <p className="type-badge flex items-center gap-1.5 text-[#46507a]">
            <Layers className="h-3.5 w-3.5 text-[#1259cd]" aria-hidden="true" />
            Recall
          </p>
          <p className="type-h2">
            {brief.overview.recallPct !== null ? `${brief.overview.recallPct}%` : "—"}
          </p>
        </div>

        <div className="panel space-y-1">
          <p className="type-badge flex items-center gap-1.5 text-[#46507a]">
            <Target className="h-3.5 w-3.5 text-[#1259cd]" aria-hidden="true" />
            Application
          </p>
          <p className="type-h2">
            {brief.overview.applicationPct !== null
              ? `${brief.overview.applicationPct}%`
              : "—"}
          </p>
        </div>

        <div className="panel space-y-1">
          <p className="type-badge flex items-center gap-1.5 text-[#46507a]">
            <BarChart3 className="h-3.5 w-3.5 text-[#1259cd]" aria-hidden="true" />
            Consistency (14d)
          </p>
          <p className="type-h2">{brief.overview.consistencyPct}%</p>
        </div>

        <div className="panel space-y-1">
          <p className="type-badge flex items-center gap-1.5 text-[#46507a]">
            <Flame className="h-3.5 w-3.5 text-[#1259cd]" aria-hidden="true" />
            Study Streak
          </p>
          <p className="type-h2">
            {brief.overview.studyStreak}{" "}
            <span className="text-sm font-medium text-[#46507a]">
              {brief.overview.studyStreak === 1 ? "day" : "days"}
            </span>
          </p>
        </div>
      </section>

      {/* Row 2: Visual Weakness / Knowledge Map + Weekly Reviews */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section
          aria-labelledby="weakness-map-heading"
          className="panel flex flex-col justify-between lg:col-span-7"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 id="weakness-map-heading" className="type-h3">
                  Knowledge &amp; Weakness Map
                </h2>
                <p className="type-badge mt-1 !font-normal text-[#46507a]">
                  Live mastery across your uploaded topics — ranked by weakness, mistakes, and exam urgency
                </p>
              </div>
              <Link
                href="/learn"
                className="type-badge font-semibold text-[#1259cd] hover:underline"
              >
                Learn a topic →
              </Link>
            </div>

            {topKnowledgeMap.length === 0 ? (
              <div className="mt-5 rounded-[10px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] px-5 py-8 text-center">
                <p className="type-nav text-[#070141]">
                  You haven&apos;t mapped any topics yet
                </p>
                <p className="type-badge mt-1 !font-normal text-[#46507a]">
                  Upload a lecture PDF or PowerPoint to build your live Weakness Map.
                </p>
              </div>
            ) : (
              <ul className="mt-5 space-y-3.5">
                {topKnowledgeMap.map((item) => {
                  const style = BAND_LABELS[item.band];
                  return (
                    <li key={item.id} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={item.learnHref}
                            className="type-nav truncate font-semibold text-[#070141] hover:text-[#1259cd] hover:underline"
                          >
                            {item.topicTitle}
                          </Link>
                          <span className="ml-2 text-xs text-[#46507a]">
                            {item.courseTitle}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`type-badge rounded-full border px-2 py-0.5 text-[11px] ${style.badge}`}
                          >
                            {style.label}
                          </span>
                          <span className="type-badge font-bold text-[#070141]">
                            {item.masteryPct}%
                          </span>
                        </div>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#e7ecf8]">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
                          style={{ width: `${Math.max(item.masteryPct, 4)}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {brief.priorityTopic && (
            <div className="mt-5 flex flex-col gap-3 rounded-[10px] border border-[#d8e0f5] bg-[#f6f8fc] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="type-badge uppercase tracking-wider text-[#1259cd]">
                  Your priority today
                </p>
                <p className="type-nav mt-0.5 truncate font-bold text-[#070141]">
                  {brief.priorityTopic.topicTitle}
                </p>
                <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
                  {brief.priorityTopic.priorityReason}
                </p>
              </div>
              <Link
                href={brief.priorityTopic.practiceHref}
                className="btn-primary !h-10 shrink-0 px-4 text-xs"
              >
                Practice Now
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </section>

        {/* Weekly Reviews + Quota */}
        <section
          aria-labelledby="weekly-reviews-heading"
          className="panel flex flex-col justify-between lg:col-span-5"
        >
          <div>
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
              className="mt-6 grid h-48 grid-cols-7 items-end gap-2 sm:gap-3"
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
                    <span
                      className={`type-badge ${
                        bar.isToday ? "text-[#070141]" : "text-[#46507a]"
                      }`}
                    >
                      {bar.count}
                    </span>
                    <div className="flex h-32 w-full items-end">
                      <div
                        className={`w-full rounded-t-[6px] transition-all ${
                          bar.isToday
                            ? "border border-[#070141]/25 bg-[#0a6de4]"
                            : bar.count > 0
                              ? "bg-[#1259cd]"
                              : "bg-[#e7ecf8]"
                        }`}
                        style={{ height: `${heightPct}%` }}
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
          </div>

          <div className="glass-inset mt-5 flex items-center justify-between rounded-[8px] px-3 py-2.5">
            <span className="type-badge text-[#46507a]">
              AI study runs left today
            </span>
            <span className="type-badge text-[#070141]">
              {remainingQuota} / {dailyLimit}
            </span>
          </div>
        </section>
      </div>

      {/* Row 3: Lectures Table */}
      <section aria-labelledby="lectures-table-heading" className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="lectures-table-heading" className="type-h3">
              Lectures
            </h2>
            <p className="type-badge mt-1 !font-normal text-[#46507a]">
              Your uploaded PDFs and PowerPoint decks across all courses
            </p>
          </div>
          <Link href="/courses" className="btn-secondary !h-10 px-4 text-sm">
            Manage courses
          </Link>
        </div>

        {lectures.length === 0 ? (
          <div className="mt-5 rounded-[10px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] px-6 py-10 text-center">
            <FileText
              className="mx-auto h-7 w-7 text-[#1259cd]"
              aria-hidden="true"
            />
            <p className="type-h3 mt-3">Upload your first lecture</p>
            <p className="type-body mx-auto mt-1 max-w-md text-sm text-[#46507a]">
              Create a course, upload a lecture PDF or PowerPoint, and start guided topic learning, flashcards, and adaptive quizzes.
            </p>
            <Link href="/courses" className="btn-primary mt-5">
              <FileUp className="h-4 w-4" aria-hidden="true" />
              Create course &amp; upload notes
            </Link>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e7ecf8]">
                  <th className="type-badge pb-3 pr-4 uppercase tracking-wide text-[#46507a]">
                    Lecture
                  </th>
                  <th className="type-badge px-3 pb-3 uppercase tracking-wide text-[#46507a]">
                    Course
                  </th>
                  <th className="type-badge px-3 pb-3 uppercase tracking-wide text-[#46507a]">
                    Cards
                  </th>
                  <th className="type-badge px-3 pb-3 uppercase tracking-wide text-[#46507a]">
                    Status
                  </th>
                  <th className="type-badge pb-3 pl-3 text-right uppercase tracking-wide text-[#46507a]">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef2fb]">
                {lectures.map((row) => (
                  <tr key={row.id}>
                    <td className="type-nav py-3.5 pr-4 font-semibold text-[#070141]">
                      <Link
                        href={`/courses/${row.courseId}`}
                        className="hover:text-[#1259cd] hover:underline"
                      >
                        {row.lectureName}
                      </Link>
                    </td>
                    <td className="type-nav px-3 py-3.5 text-[#46507a]">
                      {row.courseTitle}
                    </td>
                    <td className="type-nav px-3 py-3.5 text-[#070141]">
                      {row.cardCount}
                    </td>
                    <td className="px-3 py-3.5">
                      <span
                        className={`type-badge inline-flex rounded-full px-2.5 py-1 ${LECTURE_STATUS_STYLES[row.status]}`}
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-3.5 pl-3 text-right">
                      <Link
                        href={`/learn?courseId=${encodeURIComponent(row.courseId)}&documentId=${encodeURIComponent(row.id)}`}
                        className="type-badge font-semibold text-[#1259cd] hover:underline"
                      >
                        Learn topic →
                      </Link>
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
