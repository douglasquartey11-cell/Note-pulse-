import { z } from "zod";
import {
  DEFAULT_WEEKLY_AVAILABILITY,
  type CourseColor,
  type WeekdayKey,
  type WeeklyAvailabilityMinutes,
} from "@/types/database";

export const WEEKDAY_KEYS: WeekdayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

export const REVIEW_MINUTES_PER_CARD = 0.5;
export const NEW_MINUTES_PER_CARD = 1.0;
export const QUIZ_SESSION_MINUTES = 10;

export const schedulePreferencesSchema = z.object({
  weeklyAvailabilityMinutes: z.object({
    mon: z.coerce.number().int().min(0).max(480),
    tue: z.coerce.number().int().min(0).max(480),
    wed: z.coerce.number().int().min(0).max(480),
    thu: z.coerce.number().int().min(0).max(480),
    fri: z.coerce.number().int().min(0).max(480),
    sat: z.coerce.number().int().min(0).max(480),
    sun: z.coerce.number().int().min(0).max(480),
  }),
  dailyNewCardLimit: z.coerce.number().int().min(1).max(200),
});

export const toggleCompletionSchema = z.object({
  courseId: z.string().uuid("Invalid course ID."),
  scheduledDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid scheduled date."),
  blockType: z.enum(["review_cards", "new_cards", "practice_quiz"]),
  completed: z.boolean(),
});

export interface ScheduleCourseInput {
  id: string;
  title: string;
  examDate: string | null;
  color: CourseColor;
  hasQuiz: boolean;
}

export interface ScheduleCardInput {
  id: string;
  courseId: string;
  state: 0 | 1 | 2 | 3;
  dueAt: string;
}

export interface ScheduleCompletionKey {
  courseId: string;
  scheduledDate: string;
  blockType: "review_cards" | "new_cards" | "practice_quiz";
}

export interface ScheduleBlock {
  courseId: string;
  courseTitle: string;
  courseColor: CourseColor;
  blockType: "review_cards" | "new_cards" | "practice_quiz";
  itemCount: number;
  estimatedMinutes: number;
  reason: string;
  completed: boolean;
  href: string;
}

export interface ScheduleDay {
  dateIso: string;
  weekdayKey: WeekdayKey;
  weekdayLabel: string;
  displayDate: string;
  isToday: boolean;
  availableMinutes: number;
  plannedMinutes: number;
  remainingMinutes: number;
  blocks: ScheduleBlock[];
}

export interface WeeklySchedule {
  days: ScheduleDay[];
  summary: {
    totalAvailableMinutes: number;
    totalPlannedMinutes: number;
    totalReviewCards: number;
    totalNewCards: number;
    totalQuizBlocks: number;
    overloaded: boolean;
    unscheduledReviewCards: number;
    overloadWarning: string | null;
  };
}

export function normalizeAvailability(
  raw: Partial<WeeklyAvailabilityMinutes> | null | undefined
): WeeklyAvailabilityMinutes {
  return {
    mon: clampMinutes(raw?.mon, DEFAULT_WEEKLY_AVAILABILITY.mon),
    tue: clampMinutes(raw?.tue, DEFAULT_WEEKLY_AVAILABILITY.tue),
    wed: clampMinutes(raw?.wed, DEFAULT_WEEKLY_AVAILABILITY.wed),
    thu: clampMinutes(raw?.thu, DEFAULT_WEEKLY_AVAILABILITY.thu),
    fri: clampMinutes(raw?.fri, DEFAULT_WEEKLY_AVAILABILITY.fri),
    sat: clampMinutes(raw?.sat, DEFAULT_WEEKLY_AVAILABILITY.sat),
    sun: clampMinutes(raw?.sun, DEFAULT_WEEKLY_AVAILABILITY.sun),
  };
}

function clampMinutes(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(480, Math.round(value)));
}

function toUtcDateIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function getUtcWeekdayKey(date: Date): WeekdayKey {
  // JS getUTCDay(): 0=Sun, 1=Mon, ..., 6=Sat
  const map: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return map[date.getUTCDay()];
}

export function computeExamUrgency(
  examDate: string | null,
  referenceDate: Date
): { weight: number; reason: string; daysUntil: number | null } {
  if (!examDate) {
    return { weight: 1.0, reason: "Steady revision", daysUntil: null };
  }

  const parts = examDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return { weight: 1.0, reason: "Steady revision", daysUntil: null };
  }

  const examUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const refUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  const days = Math.round((examUtc - refUtc) / 86_400_000);

  if (days < 0) {
    return { weight: 0.5, reason: "Post-exam retention", daysUntil: days };
  }
  if (days === 0) {
    return { weight: 5.5, reason: "Exam today", daysUntil: 0 };
  }
  if (days <= 3) {
    return {
      weight: 5.0,
      reason: `Exam in ${days} ${days === 1 ? "day" : "days"}`,
      daysUntil: days,
    };
  }
  if (days <= 7) {
    return { weight: 3.5, reason: `Exam in ${days} days`, daysUntil: days };
  }
  if (days <= 14) {
    return { weight: 2.2, reason: `Exam in ${days} days`, daysUntil: days };
  }
  if (days <= 30) {
    return { weight: 1.5, reason: `Exam in ${days} days`, daysUntil: days };
  }
  return { weight: 1.0, reason: `Exam in ${days} days`, daysUntil: days };
}

/**
 * Pure deterministic 7-day revision schedule builder (ordinary TypeScript, NO AI).
 * Balances:
 *  1. Due & upcoming ts-fsrs review cards (highest priority, ordered by exam urgency)
 *  2. Unstudied new cards (allocated proportionally by exam urgency, capped by dailyNewCardLimit)
 *  3. Practice quiz sessions when courses have quizzes and daily time allows
 */
export function buildWeeklySchedule({
  startDate,
  availability,
  dailyNewCardLimit = 20,
  courses,
  cards,
  completions = [],
}: {
  startDate: Date;
  availability: WeeklyAvailabilityMinutes;
  dailyNewCardLimit?: number;
  courses: ScheduleCourseInput[];
  cards: ScheduleCardInput[];
  completions?: ScheduleCompletionKey[];
}): WeeklySchedule {
  const completionSet = new Set(
    completions.map(
      (c) => `${c.scheduledDate}|${c.courseId}|${c.blockType}`
    )
  );

  const courseMap = new Map(courses.map((c) => [c.id, c]));

  const baseUtcMs = Date.UTC(
    startDate.getUTCFullYear(),
    startDate.getUTCMonth(),
    startDate.getUTCDate()
  );

  // Separate new cards (state === 0) from scheduled review/learning cards (state !== 0)
  const remainingNewByCourse = new Map<string, number>();
  const dueReviewsByDayAndCourse: Array<Map<string, number>> = Array.from(
    { length: 7 },
    () => new Map<string, number>()
  );

  for (const card of cards) {
    if (!courseMap.has(card.courseId)) continue;

    if (card.state === 0) {
      remainingNewByCourse.set(
        card.courseId,
        (remainingNewByCourse.get(card.courseId) ?? 0) + 1
      );
      continue;
    }

    const dueMs = new Date(card.dueAt).getTime();
    if (!Number.isFinite(dueMs)) continue;

    // Cards due today or already overdue belong to day 0; cards due within days 1..6 land on their due day
    const dayOffset = Math.floor((dueMs - baseUtcMs) / 86_400_000);
    if (dayOffset <= 0) {
      const m = dueReviewsByDayAndCourse[0];
      m.set(card.courseId, (m.get(card.courseId) ?? 0) + 1);
    } else if (dayOffset < 7) {
      const m = dueReviewsByDayAndCourse[dayOffset];
      m.set(card.courseId, (m.get(card.courseId) ?? 0) + 1);
    }
  }

  const backlogReviewsByCourse = new Map<string, number>();
  const lastQuizDayByCourse = new Map<string, number>();

  let totalAvailableMinutes = 0;
  let totalPlannedMinutes = 0;
  let totalReviewCards = 0;
  let totalNewCards = 0;
  let totalQuizBlocks = 0;

  const days: ScheduleDay[] = [];

  for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
    const dayDate = new Date(baseUtcMs + dayIdx * 86_400_000);
    const dateIso = toUtcDateIso(dayDate);
    const weekdayKey = getUtcWeekdayKey(dayDate);
    const availableMinutes = clampMinutes(availability[weekdayKey], 0);
    totalAvailableMinutes += availableMinutes;

    // Add newly arriving due review cards for this day into the running backlog
    for (const [courseId, count] of dueReviewsByDayAndCourse[dayIdx]) {
      backlogReviewsByCourse.set(
        courseId,
        (backlogReviewsByCourse.get(courseId) ?? 0) + count
      );
    }

    let remainingMinutes = availableMinutes;
    const blocks: ScheduleBlock[] = [];

    // Compute urgency per course as of this day
    const urgencyByCourse = new Map<
      string,
      { weight: number; reason: string; daysUntil: number | null }
    >();
    for (const course of courses) {
      urgencyByCourse.set(course.id, computeExamUrgency(course.examDate, dayDate));
    }

    // 1. Allocate DUE REVIEW CARDS first (highest priority, sorted by exam urgency)
    const coursesWithReviews = courses
      .filter((c) => (backlogReviewsByCourse.get(c.id) ?? 0) > 0)
      .sort((a, b) => {
        const ua = urgencyByCourse.get(a.id)!.weight;
        const ub = urgencyByCourse.get(b.id)!.weight;
        if (ub !== ua) return ub - ua;
        const ca = backlogReviewsByCourse.get(a.id) ?? 0;
        const cb = backlogReviewsByCourse.get(b.id) ?? 0;
        if (cb !== ca) return cb - ca;
        return a.title.localeCompare(b.title);
      });

    for (const course of coursesWithReviews) {
      if (remainingMinutes <= 0) break;
      const dueCount = backlogReviewsByCourse.get(course.id) ?? 0;
      if (dueCount <= 0) continue;

      const maxCardsForTime = Math.floor(
        remainingMinutes / REVIEW_MINUTES_PER_CARD
      );
      if (maxCardsForTime <= 0) break;

      const scheduledCount = Math.min(dueCount, maxCardsForTime);
      const minutes = Math.max(
        1,
        Math.ceil(scheduledCount * REVIEW_MINUTES_PER_CARD)
      );
      const boundedMinutes = Math.min(minutes, remainingMinutes);

      backlogReviewsByCourse.set(course.id, dueCount - scheduledCount);
      remainingMinutes -= boundedMinutes;
      totalReviewCards += scheduledCount;

      const urgency = urgencyByCourse.get(course.id)!;
      blocks.push({
        courseId: course.id,
        courseTitle: course.title,
        courseColor: course.color,
        blockType: "review_cards",
        itemCount: scheduledCount,
        estimatedMinutes: boundedMinutes,
        reason: `Due reviews · ${urgency.reason}`,
        completed: completionSet.has(`${dateIso}|${course.id}|review_cards`),
        href: `/study?courseId=${course.id}`,
      });
    }

    // 2. Allocate NEW CARDS with remaining time (weighted by exam urgency, capped by dailyNewCardLimit)
    const coursesWithNew = courses
      .filter((c) => (remainingNewByCourse.get(c.id) ?? 0) > 0)
      .sort((a, b) => {
        const ua = urgencyByCourse.get(a.id)!.weight;
        const ub = urgencyByCourse.get(b.id)!.weight;
        if (ub !== ua) return ub - ua;
        return a.title.localeCompare(b.title);
      });

    if (remainingMinutes >= 1 && coursesWithNew.length > 0 && dailyNewCardLimit > 0) {
      let newBudgetCards = Math.min(
        dailyNewCardLimit,
        Math.floor(remainingMinutes / NEW_MINUTES_PER_CARD)
      );
      const totalWeight = coursesWithNew.reduce(
        (sum, c) => sum + urgencyByCourse.get(c.id)!.weight,
        0
      );

      for (let i = 0; i < coursesWithNew.length && newBudgetCards > 0; i++) {
        const course = coursesWithNew[i];
        const availableNew = remainingNewByCourse.get(course.id) ?? 0;
        if (availableNew <= 0) continue;

        const weight = urgencyByCourse.get(course.id)!.weight;
        const proportional = Math.max(
          1,
          Math.round((weight / totalWeight) * newBudgetCards)
        );
        const take = Math.min(availableNew, newBudgetCards, proportional);
        if (take <= 0) continue;

        const minutes = Math.min(
          remainingMinutes,
          Math.max(1, Math.ceil(take * NEW_MINUTES_PER_CARD))
        );
        if (minutes <= 0) break;

        remainingNewByCourse.set(course.id, availableNew - take);
        newBudgetCards -= take;
        remainingMinutes -= minutes;
        totalNewCards += take;

        const urgency = urgencyByCourse.get(course.id)!;
        blocks.push({
          courseId: course.id,
          courseTitle: course.title,
          courseColor: course.color,
          blockType: "new_cards",
          itemCount: take,
          estimatedMinutes: minutes,
          reason: `Learn new cards · ${urgency.reason}`,
          completed: completionSet.has(`${dateIso}|${course.id}|new_cards`),
          href: `/study?courseId=${course.id}`,
        });
      }
    }

    // 3. Allocate a PRACTICE QUIZ block if >= 10 min remain and a course has a quiz
    if (remainingMinutes >= QUIZ_SESSION_MINUTES) {
      const quizCandidate = courses
        .filter((c) => {
          if (!c.hasQuiz) return false;
          const lastDay = lastQuizDayByCourse.get(c.id);
          return lastDay === undefined || dayIdx - lastDay >= 2;
        })
        .sort((a, b) => {
          const ua = urgencyByCourse.get(a.id)!.weight;
          const ub = urgencyByCourse.get(b.id)!.weight;
          if (ub !== ua) return ub - ua;
          const la = lastQuizDayByCourse.get(a.id) ?? -10;
          const lb = lastQuizDayByCourse.get(b.id) ?? -10;
          if (la !== lb) return la - lb;
          return a.title.localeCompare(b.title);
        })[0];

      if (quizCandidate) {
        lastQuizDayByCourse.set(quizCandidate.id, dayIdx);
        remainingMinutes -= QUIZ_SESSION_MINUTES;
        totalQuizBlocks += 1;

        const urgency = urgencyByCourse.get(quizCandidate.id)!;
        blocks.push({
          courseId: quizCandidate.id,
          courseTitle: quizCandidate.title,
          courseColor: quizCandidate.color,
          blockType: "practice_quiz",
          itemCount: 1,
          estimatedMinutes: QUIZ_SESSION_MINUTES,
          reason: `Practice quiz · ${urgency.reason}`,
          completed: completionSet.has(
            `${dateIso}|${quizCandidate.id}|practice_quiz`
          ),
          href: "/quizzes",
        });
      }
    }

    const plannedMinutes = availableMinutes - remainingMinutes;
    totalPlannedMinutes += plannedMinutes;

    days.push({
      dateIso,
      weekdayKey,
      weekdayLabel: WEEKDAY_LABELS[weekdayKey],
      displayDate: dayDate.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
      isToday: dayIdx === 0,
      availableMinutes,
      plannedMinutes,
      remainingMinutes,
      blocks,
    });
  }

  let unscheduledReviewCards = 0;
  for (const leftover of backlogReviewsByCourse.values()) {
    unscheduledReviewCards += leftover;
  }

  const overloaded = unscheduledReviewCards > 0;
  const extraMinutesNeeded = Math.ceil(
    unscheduledReviewCards * REVIEW_MINUTES_PER_CARD
  );
  const overloadWarning = overloaded
    ? `${unscheduledReviewCards} due review ${
        unscheduledReviewCards === 1 ? "card" : "cards"
      } could not fit in your weekly study time (~${extraMinutesNeeded} extra minutes needed this week). Consider increasing your daily study minutes.`
    : null;

  return {
    days,
    summary: {
      totalAvailableMinutes,
      totalPlannedMinutes,
      totalReviewCards,
      totalNewCards,
      totalQuizBlocks,
      overloaded,
      unscheduledReviewCards,
      overloadWarning,
    },
  };
}
