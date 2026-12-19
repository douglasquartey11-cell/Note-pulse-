import type { NotificationPreferences } from "@/types/database";
import { computeDaysUntilExam, type CourseExamReadiness } from "@/lib/exams/readiness";

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  due_cards: true,
  exam_reminders: true,
  streak_reminders: true,
  progress_updates: true,
};

export interface StudyHeatmapDay {
  date: string; // YYYY-MM-DD (UTC)
  label: string; // e.g. "May 14"
  cardsReviewed: number;
  quizQuestionsAnswered: number;
  mockExamQuestions: number;
  studySessions: number;
  estimatedMinutes: number;
  totalActions: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface MilestoneAchievement {
  key: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressPct: number;
  progressLabel: string;
  unlockedAt: string | null;
}

export interface SmartNotificationItem {
  id: string;
  kind: "due_cards" | "exam_reminder" | "streak_reminder" | "progress_update";
  title: string;
  body: string;
  href: string;
  priority: "high" | "normal";
}

function toUtcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Builds a 91-day (13 full weeks) GitHub-style activity heatmap from real
 * flashcard reviews, quiz attempts, and mock exam completions.
 */
export function buildStudyActivityHeatmap(input: {
  reviewLogs: Array<{ reviewed_at: string }>;
  quizAttempts: Array<{ completed_at: string; total_questions: number }>;
  mockExams: Array<{ completed_at: string | null; total_questions: number; elapsed_seconds: number | null }>;
  days?: number;
  now?: Date;
}): {
  days: StudyHeatmapDay[];
  activeDaysCount: number;
  totalEstimatedMinutes: number;
} {
  const totalDays = input.days ?? 91;
  const now = input.now ?? new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );

  const buckets = new Map<
    string,
    {
      cardsReviewed: number;
      quizQuestionsAnswered: number;
      mockExamQuestions: number;
      studySessions: number;
      extraMinutes: number;
    }
  >();

  for (let offset = totalDays - 1; offset >= 0; offset--) {
    const d = new Date(todayUtc.getTime() - offset * 86_400_000);
    buckets.set(toUtcDayKey(d), {
      cardsReviewed: 0,
      quizQuestionsAnswered: 0,
      mockExamQuestions: 0,
      studySessions: 0,
      extraMinutes: 0,
    });
  }

  const daysWithCardReviews = new Set<string>();
  for (const log of input.reviewLogs) {
    const key = log.reviewed_at.slice(0, 10);
    const b = buckets.get(key);
    if (!b) continue;
    b.cardsReviewed += 1;
    daysWithCardReviews.add(key);
  }
  for (const key of daysWithCardReviews) {
    const b = buckets.get(key);
    if (b) b.studySessions += 1;
  }

  for (const attempt of input.quizAttempts) {
    const key = attempt.completed_at.slice(0, 10);
    const b = buckets.get(key);
    if (!b) continue;
    b.quizQuestionsAnswered += Math.max(0, attempt.total_questions);
    b.studySessions += 1;
  }

  for (const exam of input.mockExams) {
    if (!exam.completed_at) continue;
    const key = exam.completed_at.slice(0, 10);
    const b = buckets.get(key);
    if (!b) continue;
    b.mockExamQuestions += Math.max(0, exam.total_questions);
    b.studySessions += 1;
    if (exam.elapsed_seconds && exam.elapsed_seconds > 0) {
      b.extraMinutes += Math.round(exam.elapsed_seconds / 60);
    }
  }

  const days: StudyHeatmapDay[] = [];
  let activeDaysCount = 0;
  let totalEstimatedMinutes = 0;

  for (const [dateKey, b] of buckets.entries()) {
    const totalActions =
      b.cardsReviewed + b.quizQuestionsAnswered + b.mockExamQuestions;
    // Estimate ~0.4 min/card + ~0.8 min/quiz question + actual mock exam minutes
    const estimatedMinutes =
      totalActions === 0
        ? 0
        : Math.max(
            1,
            Math.round(b.cardsReviewed * 0.4 + b.quizQuestionsAnswered * 0.8) +
              b.extraMinutes
          );

    const level: StudyHeatmapDay["level"] =
      totalActions === 0
        ? 0
        : totalActions < 8
          ? 1
          : totalActions < 20
            ? 2
            : totalActions < 40
              ? 3
              : 4;

    if (totalActions > 0) activeDaysCount += 1;
    totalEstimatedMinutes += estimatedMinutes;

    const d = new Date(`${dateKey}T00:00:00Z`);
    const label = d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });

    days.push({
      date: dateKey,
      label,
      cardsReviewed: b.cardsReviewed,
      quizQuestionsAnswered: b.quizQuestionsAnswered,
      mockExamQuestions: b.mockExamQuestions,
      studySessions: b.studySessions,
      estimatedMinutes,
      totalActions,
      level,
    });
  }

  return { days, activeDaysCount, totalEstimatedMinutes };
}

/**
 * Evaluates professional study milestones strictly from real user records.
 */
export function evaluateMilestoneAchievements(input: {
  totalReviews: number;
  masteredCards: number;
  currentStreak: number;
  completedMockExams: number;
  bestQuizAccuracyPct: number | null;
  bestCourseReadinessPct: number;
  hasCompletedCourse: boolean;
  unlockedTimestamps?: Record<string, string>;
}): MilestoneAchievement[] {
  const ts = input.unlockedTimestamps ?? {};

  const pct = (value: number, target: number) =>
    Math.min(100, Math.round((Math.max(0, value) / target) * 100));

  return [
    {
      key: "first_study_session",
      title: "First Study Session",
      description: "Complete your first flashcard review or practice quiz.",
      unlocked: input.totalReviews >= 1 || input.bestQuizAccuracyPct !== null,
      progressPct:
        input.totalReviews >= 1 || input.bestQuizAccuracyPct !== null ? 100 : 0,
      progressLabel:
        input.totalReviews >= 1 || input.bestQuizAccuracyPct !== null
          ? "Completed"
          : "0 / 1 session",
      unlockedAt: ts.first_study_session ?? null,
    },
    {
      key: "cards_100_reviewed",
      title: "100 Cards Reviewed",
      description: "Log 100 spaced-repetition flashcard reviews across your courses.",
      unlocked: input.totalReviews >= 100,
      progressPct: pct(input.totalReviews, 100),
      progressLabel: `${Math.min(input.totalReviews, 100)} / 100 reviews`,
      unlockedAt: ts.cards_100_reviewed ?? null,
    },
    {
      key: "streak_7_days",
      title: "7 Day Streak",
      description: "Study consistently for 7 consecutive days.",
      unlocked: input.currentStreak >= 7,
      progressPct: pct(input.currentStreak, 7),
      progressLabel: `${Math.min(input.currentStreak, 7)} / 7 days`,
      unlockedAt: ts.streak_7_days ?? null,
    },
    {
      key: "cards_100_mastered",
      title: "100 Cards Mastered",
      description: "Advance 100 flashcards into long-term FSRS mastery.",
      unlocked: input.masteredCards >= 100,
      progressPct: pct(input.masteredCards, 100),
      progressLabel: `${Math.min(input.masteredCards, 100)} / 100 mastered`,
      unlockedAt: ts.cards_100_mastered ?? null,
    },
    {
      key: "cards_500_mastered",
      title: "500 Cards Mastered",
      description: "Build lasting mastery across 500 flashcards.",
      unlocked: input.masteredCards >= 500,
      progressPct: pct(input.masteredCards, 500),
      progressLabel: `${Math.min(input.masteredCards, 500)} / 500 mastered`,
      unlockedAt: ts.cards_500_mastered ?? null,
    },
    {
      key: "first_mock_exam",
      title: "First Mock Exam",
      description: "Complete a timed mock exam under realistic conditions.",
      unlocked: input.completedMockExams >= 1,
      progressPct: input.completedMockExams >= 1 ? 100 : 0,
      progressLabel:
        input.completedMockExams >= 1
          ? `${input.completedMockExams} completed`
          : "0 / 1 mock exam",
      unlockedAt: ts.first_mock_exam ?? null,
    },
    {
      key: "quiz_90_accuracy",
      title: "90% Quiz Accuracy",
      description: "Achieve 90% or higher on a practice quiz.",
      unlocked:
        input.bestQuizAccuracyPct !== null && input.bestQuizAccuracyPct >= 90,
      progressPct:
        input.bestQuizAccuracyPct !== null
          ? pct(input.bestQuizAccuracyPct, 90)
          : 0,
      progressLabel:
        input.bestQuizAccuracyPct !== null
          ? `Best: ${input.bestQuizAccuracyPct}%`
          : "No quiz yet",
      unlockedAt: ts.quiz_90_accuracy ?? null,
    },
    {
      key: "exam_ready",
      title: "Exam Ready",
      description: "Reach 80%+ Exam Readiness on any course.",
      unlocked: input.bestCourseReadinessPct >= 80,
      progressPct: pct(input.bestCourseReadinessPct, 80),
      progressLabel: `Peak readiness: ${input.bestCourseReadinessPct}%`,
      unlockedAt: ts.exam_ready ?? null,
    },
    {
      key: "course_completed",
      title: "First Course Mastered",
      description: "Master every flashcard in a course with at least 10 cards.",
      unlocked: input.hasCompletedCourse,
      progressPct: input.hasCompletedCourse ? 100 : 0,
      progressLabel: input.hasCompletedCourse ? "Unlocked" : "In progress",
      unlockedAt: ts.course_completed ?? null,
    },
  ];
}

/**
 * Generates concise, actionable, preference-aware in-app reminders (max 5).
 */
export function buildSmartNotifications(input: {
  dueCardsCount: number;
  studiedToday: boolean;
  currentStreak: number;
  courses: Array<{ id: string; title: string; exam_date: string | null }>;
  recentQuizAttempts: Array<{
    course_id: string;
    score: number;
    total_questions: number;
    completed_at: string;
  }>;
  preferences?: Partial<NotificationPreferences> | null;
  now?: Date;
}): SmartNotificationItem[] {
  const prefs: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...(input.preferences ?? {}),
  };
  const now = input.now ?? new Date();
  const notifications: SmartNotificationItem[] = [];

  if (prefs.due_cards && input.dueCardsCount > 0) {
    notifications.push({
      id: "due-cards-today",
      kind: "due_cards",
      title: `${input.dueCardsCount} ${
        input.dueCardsCount === 1 ? "flashcard is" : "flashcards are"
      } due today`,
      body: "Reviewing due cards on time locks in spaced-repetition retention.",
      href: "/study",
      priority: input.dueCardsCount >= 15 ? "high" : "normal",
    });
  }

  if (prefs.exam_reminders) {
    const upcoming = input.courses
      .map((c) => ({
        course: c,
        days: computeDaysUntilExam(c.exam_date, now),
      }))
      .filter(
        (item): item is { course: (typeof input.courses)[number]; days: number } =>
          item.days !== null && item.days >= 0 && item.days <= 14
      )
      .sort((a, b) => a.days - b.days);

    for (const item of upcoming.slice(0, 2)) {
      notifications.push({
        id: `exam-${item.course.id}`,
        kind: "exam_reminder",
        title:
          item.days === 0
            ? `Your ${item.course.title} exam is today`
            : `Your ${item.course.title} exam is in ${item.days} ${
                item.days === 1 ? "day" : "days"
              }`,
        body: "Open Exam Mode to check readiness and focus on critical topics.",
        href: `/exams?courseId=${encodeURIComponent(item.course.id)}`,
        priority: item.days <= 5 ? "high" : "normal",
      });
    }
  }

  if (prefs.streak_reminders && !input.studiedToday) {
    notifications.push({
      id: "streak-reminder",
      kind: "streak_reminder",
      title: "You haven't studied today",
      body:
        input.currentStreak > 0
          ? `Complete a quick session to keep your ${input.currentStreak}-day study streak alive.`
          : "A 5-minute flashcard session starts your study streak.",
      href: "/study",
      priority: input.currentStreak >= 3 ? "high" : "normal",
    });
  }

  if (prefs.progress_updates && input.recentQuizAttempts.length >= 2) {
    const courseMap = new Map(input.courses.map((c) => [c.id, c.title]));
    const byCourse = new Map<string, number[]>();
    const sorted = [...input.recentQuizAttempts].sort(
      (a, b) =>
        new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime()
    );
    for (const att of sorted) {
      if (att.total_questions <= 0) continue;
      const pctVal = Math.round((att.score / att.total_questions) * 100);
      const list = byCourse.get(att.course_id) ?? [];
      list.push(pctVal);
      byCourse.set(att.course_id, list);
    }

    for (const [courseId, scores] of byCourse.entries()) {
      if (scores.length < 2) continue;
      const latest = scores[0];
      const priorAvg =
        scores.slice(1).reduce((s, v) => s + v, 0) / (scores.length - 1);
      const gain = Math.round(latest - priorAvg);
      if (gain >= 5) {
        const courseName = courseMap.get(courseId) ?? "your course";
        notifications.push({
          id: `progress-${courseId}`,
          kind: "progress_update",
          title: `Your ${courseName} quiz accuracy improved by ${gain}%`,
          body: `Latest score: ${latest}% (up from ${Math.round(priorAvg)}% average).`,
          href: "/progress",
          priority: "normal",
        });
        break;
      }
    }
  }

  return notifications.slice(0, 5);
}

export function computeOverallMasteryPct(
  readinessList: CourseExamReadiness[]
): number {
  if (readinessList.length === 0) return 0;
  const sum = readinessList.reduce((acc, r) => acc + r.flashcardMasteryPct, 0);
  return Math.round(sum / readinessList.length);
}

export interface WeeklyImprovementDelta {
  thisWeekRecallPct: number | null;
  lastWeekRecallPct: number | null;
  recallDeltaPct: number | null;
  thisWeekQuizPct: number | null;
  lastWeekQuizPct: number | null;
  quizDeltaPct: number | null;
  headline: string;
  subtext: string;
}

/**
 * Answers "Am I actually improving?" by comparing the last 7 days against
 * the preceding 7 days using real flashcard recall logs and quiz attempts.
 */
export function computeWeeklyImprovementDelta(input: {
  reviewLogs: Array<{ rating: 1 | 2 | 3 | 4; reviewed_at: string }>;
  quizAttempts: Array<{
    score: number;
    total_questions: number;
    completed_at: string;
  }>;
  now?: Date;
}): WeeklyImprovementDelta {
  const nowMs = (input.now ?? new Date()).getTime();
  const oneWeekMs = 7 * 86_400_000;
  const thisWeekStart = nowMs - oneWeekMs;
  const lastWeekStart = nowMs - 2 * oneWeekMs;

  let curRevGood = 0;
  let curRevTot = 0;
  let prevRevGood = 0;
  let prevRevTot = 0;

  for (const r of input.reviewLogs) {
    const ms = new Date(r.reviewed_at).getTime();
    if (ms >= thisWeekStart) {
      curRevTot += 1;
      if (r.rating >= 3) curRevGood += 1;
    } else if (ms >= lastWeekStart) {
      prevRevTot += 1;
      if (r.rating >= 3) prevRevGood += 1;
    }
  }

  let curQuizC = 0;
  let curQuizT = 0;
  let prevQuizC = 0;
  let prevQuizT = 0;

  for (const a of input.quizAttempts) {
    const ms = new Date(a.completed_at).getTime();
    if (ms >= thisWeekStart) {
      curQuizC += a.score;
      curQuizT += a.total_questions;
    } else if (ms >= lastWeekStart) {
      prevQuizC += a.score;
      prevQuizT += a.total_questions;
    }
  }

  const thisWeekRecallPct =
    curRevTot > 0 ? Math.round((curRevGood / curRevTot) * 100) : null;
  const lastWeekRecallPct =
    prevRevTot > 0 ? Math.round((prevRevGood / prevRevTot) * 100) : null;
  const recallDeltaPct =
    thisWeekRecallPct !== null && lastWeekRecallPct !== null
      ? thisWeekRecallPct - lastWeekRecallPct
      : null;

  const thisWeekQuizPct =
    curQuizT > 0 ? Math.round((curQuizC / curQuizT) * 100) : null;
  const lastWeekQuizPct =
    prevQuizT > 0 ? Math.round((prevQuizC / prevQuizT) * 100) : null;
  const quizDeltaPct =
    thisWeekQuizPct !== null && lastWeekQuizPct !== null
      ? thisWeekQuizPct - lastWeekQuizPct
      : null;

  let headline = "Keep building your baseline.";
  let subtext =
    "Complete spaced reviews and quizzes across two weeks to unlock week-over-week improvement trends.";

  if (recallDeltaPct !== null && recallDeltaPct >= 3) {
    headline = "Your recall is stronger than last week.";
    subtext = `Flashcard recall climbed +${recallDeltaPct}% (${lastWeekRecallPct}% → ${thisWeekRecallPct}%).`;
  } else if (quizDeltaPct !== null && quizDeltaPct >= 3) {
    headline = "You're improving on applied questions.";
    subtext = `Quiz accuracy improved +${quizDeltaPct}% (${lastWeekQuizPct}% → ${thisWeekQuizPct}%).`;
  } else if (thisWeekRecallPct !== null && thisWeekRecallPct >= 80) {
    headline = "You're ready to move to the next topic.";
    subtext = `Strong ${thisWeekRecallPct}% recall over the last 7 days.`;
  } else if (
    (recallDeltaPct !== null && recallDeltaPct <= -5) ||
    (quizDeltaPct !== null && quizDeltaPct <= -5)
  ) {
    headline = "A quick reset on weak topics will lift your score.";
    subtext =
      "Recent accuracy dipped slightly — use Learn This Topic or Review Weak Topics to reinforce tricky concepts.";
  } else if (curRevTot > 0 || curQuizT > 0) {
    headline = "Steady progress this week.";
    subtext = `Logged ${curRevTot} reviews and ${curQuizT} quiz questions over the last 7 days.`;
  }

  return {
    thisWeekRecallPct,
    lastWeekRecallPct,
    recallDeltaPct,
    thisWeekQuizPct,
    lastWeekQuizPct,
    quizDeltaPct,
    headline,
    subtext,
  };
}
