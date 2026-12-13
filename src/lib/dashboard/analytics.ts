export interface DashboardCourseRow {
  id: string;
  title: string;
  exam_date: string | null;
}

export interface DashboardDueCardRow {
  id: string;
  course_id: string;
  state: 0 | 1 | 2 | 3;
}

export interface DashboardReviewLogRow {
  course_id: string;
  rating: 1 | 2 | 3 | 4;
  reviewed_at: string;
}

export interface DashboardQuizAttemptRow {
  course_id: string;
  score: number;
  total_questions: number;
  completed_at: string;
}

export interface WeeklyReviewBar {
  dateIso: string;
  dayLabel: string;
  count: number;
  isToday: boolean;
}

export interface WeakTopicItem {
  courseId: string;
  courseTitle: string;
  percentCorrect: number;
  totalChecks: number;
}

export interface NextExamInfo {
  courseId: string;
  courseTitle: string;
  examDate: string;
  daysRemaining: number;
}

function toUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Consecutive UTC days with at least one flashcard review or quiz attempt.
 * Keeps an active streak alive if the student studied yesterday and hasn't started today yet.
 */
export function computeStudyStreak(
  activityTimestamps: string[],
  now: Date = new Date()
): number {
  const activeDays = new Set<string>();
  for (const ts of activityTimestamps) {
    if (!ts) continue;
    const d = new Date(ts);
    if (!Number.isNaN(d.getTime())) {
      activeDays.add(toUtcDateKey(d));
    }
  }

  if (activeDays.size === 0) return 0;

  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const todayKey = toUtcDateKey(new Date(todayUtcMs));
  const yesterdayKey = toUtcDateKey(new Date(todayUtcMs - 86_400_000));

  let cursorMs: number;
  if (activeDays.has(todayKey)) {
    cursorMs = todayUtcMs;
  } else if (activeDays.has(yesterdayKey)) {
    cursorMs = todayUtcMs - 86_400_000;
  } else {
    return 0;
  }

  let streak = 0;
  while (activeDays.has(toUtcDateKey(new Date(cursorMs)))) {
    streak += 1;
    cursorMs -= 86_400_000;
  }

  return streak;
}

export function computeQuizAverage(
  attempts: Array<{ score: number; total_questions: number }>
): number | null {
  const valid = attempts.filter((a) => a.total_questions > 0);
  if (valid.length === 0) return null;

  const sumPct = valid.reduce(
    (sum, a) => sum + (a.score / a.total_questions) * 100,
    0
  );
  return Math.round(sumPct / valid.length);
}

export function findNextExam(
  courses: DashboardCourseRow[],
  now: Date = new Date()
): NextExamInfo | null {
  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );

  let best: NextExamInfo | null = null;

  for (const course of courses) {
    if (!course.exam_date) continue;
    const parts = course.exam_date.split("-").map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) continue;

    const examUtcMs = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const days = Math.round((examUtcMs - todayUtcMs) / 86_400_000);
    if (days < 0) continue;

    if (!best || days < best.daysRemaining) {
      best = {
        courseId: course.id,
        courseTitle: course.title,
        examDate: course.exam_date,
        daysRemaining: days,
      };
    }
  }

  return best;
}

/**
 * Builds Monday–Sunday bar chart counts for the current week (UTC), highlighting today.
 */
export function computeWeeklyReviewsChart(
  reviewTimestamps: string[],
  now: Date = new Date()
): WeeklyReviewBar[] {
  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const todayKey = toUtcDateKey(new Date(todayUtcMs));

  // Offset from Monday (Mon=0, Tue=1, ..., Sun=6)
  const dayOfWeek = new Date(todayUtcMs).getUTCDay();
  const offsetFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const mondayMs = todayUtcMs - offsetFromMonday * 86_400_000;

  const countsByDate = new Map<string, number>();
  for (const ts of reviewTimestamps) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) continue;
    const key = toUtcDateKey(d);
    countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
  }

  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  return labels.map((dayLabel, idx) => {
    const dateIso = toUtcDateKey(new Date(mondayMs + idx * 86_400_000));
    return {
      dateIso,
      dayLabel,
      count: countsByDate.get(dateIso) ?? 0,
      isToday: dateIso === todayKey,
    };
  });
}

/**
 * Computes weakest courses/topics sorted by lowest percentage correct,
 * combining FSRS review recalls (Good/Easy = correct, Again/Hard = struggled)
 * and saved multiple-choice quiz scores.
 */
export function computeWeakestTopics({
  courses,
  reviewLogs,
  quizAttempts,
  limit = 5,
}: {
  courses: DashboardCourseRow[];
  reviewLogs: DashboardReviewLogRow[];
  quizAttempts: DashboardQuizAttemptRow[];
  limit?: number;
}): WeakTopicItem[] {
  const courseMap = new Map(courses.map((c) => [c.id, c.title]));
  const stats = new Map<string, { correct: number; total: number }>();

  for (const log of reviewLogs) {
    if (!courseMap.has(log.course_id)) continue;
    const entry = stats.get(log.course_id) ?? { correct: 0, total: 0 };
    entry.total += 1;
    if (log.rating >= 3) entry.correct += 1;
    stats.set(log.course_id, entry);
  }

  for (const attempt of quizAttempts) {
    if (!courseMap.has(attempt.course_id) || attempt.total_questions <= 0) {
      continue;
    }
    const entry = stats.get(attempt.course_id) ?? { correct: 0, total: 0 };
    entry.correct += attempt.score;
    entry.total += attempt.total_questions;
    stats.set(attempt.course_id, entry);
  }

  const results: WeakTopicItem[] = [];
  for (const [courseId, { correct, total }] of stats.entries()) {
    if (total === 0) continue;
    results.push({
      courseId,
      courseTitle: courseMap.get(courseId) ?? "Course",
      percentCorrect: Math.round((correct / total) * 100),
      totalChecks: total,
    });
  }

  return results
    .sort((a, b) => {
      if (a.percentCorrect !== b.percentCorrect) {
        return a.percentCorrect - b.percentCorrect;
      }
      return b.totalChecks - a.totalChecks;
    })
    .slice(0, limit);
}

/**
 * Picks the primary course label & estimated review time for the focal Today card.
 */
export function summarizeDueQueue(
  dueCards: DashboardDueCardRow[],
  courses: DashboardCourseRow[]
): {
  totalDue: number;
  estimatedMinutes: number;
  focusCourseLabel: string;
  focusCourseId: string | null;
} {
  const totalDue = dueCards.length;
  if (totalDue === 0) {
    return {
      totalDue: 0,
      estimatedMinutes: 0,
      focusCourseLabel: "No due reviews",
      focusCourseId: null,
    };
  }

  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const countByCourse = new Map<string, number>();

  let estimatedMinutesRaw = 0;
  for (const card of dueCards) {
    countByCourse.set(
      card.course_id,
      (countByCourse.get(card.course_id) ?? 0) + 1
    );
    estimatedMinutesRaw += card.state === 0 ? 1.0 : 0.5;
  }

  const ranked = [...countByCourse.entries()].sort((a, b) => {
    const courseA = courseMap.get(a[0]);
    const courseB = courseMap.get(b[0]);
    if (courseA?.exam_date && courseB?.exam_date) {
      if (courseA.exam_date !== courseB.exam_date) {
        return courseA.exam_date.localeCompare(courseB.exam_date);
      }
    } else if (courseA?.exam_date) {
      return -1;
    } else if (courseB?.exam_date) {
      return 1;
    }
    return b[1] - a[1];
  });

  const topCourseId = ranked[0]?.[0] ?? null;
  const topCourseTitle =
    (topCourseId ? courseMap.get(topCourseId)?.title : null) ?? "Your courses";
  const otherCoursesCount = ranked.length - 1;
  const focusCourseLabel =
    otherCoursesCount > 0
      ? `${topCourseTitle} + ${otherCoursesCount} more ${
          otherCoursesCount === 1 ? "course" : "courses"
        }`
      : topCourseTitle;

  return {
    totalDue,
    estimatedMinutes: Math.max(1, Math.ceil(estimatedMinutesRaw)),
    focusCourseLabel,
    focusCourseId: ranked.length === 1 ? topCourseId : null,
  };
}

export type DashboardLectureStatus = "Ready" | "Generating" | "Failed";

export function mapLectureStatus(
  docStatus: string,
  latestJobStatus?: string | null
): DashboardLectureStatus {
  if (
    latestJobStatus === "queued" ||
    latestJobStatus === "extracting" ||
    latestJobStatus === "generating" ||
    latestJobStatus === "validating" ||
    docStatus === "processing" ||
    docStatus === "uploading"
  ) {
    return "Generating";
  }

  if (latestJobStatus === "failed" || docStatus === "failed") {
    return "Failed";
  }

  return "Ready";
}
