import type { CognitiveLevel, ConceptMasteryRecord } from "@/types/database";
import { computeDaysUntilExam } from "@/lib/exams/readiness";

export const COGNITIVE_LEVEL_META: Record<
  CognitiveLevel,
  { level: CognitiveLevel; name: string; description: string }
> = {
  1: {
    level: 1,
    name: "Recall",
    description: "Definitions, facts, symbols, and core formulas.",
  },
  2: {
    level: 2,
    name: "Understanding",
    description: "Explain concepts, mechanisms, and cause-and-effect relationships.",
  },
  3: {
    level: 3,
    name: "Application",
    description: "Use concepts and formulas to solve concrete problems.",
  },
  4: {
    level: 4,
    name: "Analysis",
    description: "Compare systems, diagnose errors, interpret graphs, and reason.",
  },
  5: {
    level: 5,
    name: "Exam Style",
    description: "Realistic multi-step university exam scenarios.",
  },
};

export type TopicStrengthBand = "strong" | "needs_practice" | "weak";

export interface KnowledgeMapConcept {
  id: string;
  courseId: string;
  courseTitle: string;
  documentId: string | null;
  topicTitle: string;
  moduleLabel: string | null;
  understanding: number;
  recall: number;
  application: number;
  confidence: number;
  masteryPct: number;
  mistakes: number;
  dueCardsCount: number;
  totalCardsCount: number;
  lastReviewedAt: string | null;
  nextReviewLabel: string;
  band: TopicStrengthBand;
  priorityScore: number;
  priorityReason: string;
  learnHref: string;
  practiceHref: string;
}

export interface KnowledgeOverviewMetrics {
  overallMasteryPct: number | null;
  recallPct: number | null;
  applicationPct: number | null;
  consistencyPct: number;
  studyStreak: number;
  todayStudyMinutes: number;
  dailyGoalMinutes: number;
  goalProgressPct: number;
}

export interface SpacedReviewQueueSummary {
  dueNowCount: number;
  dueTodayCount: number;
  upcomingCount: number;
  topCourseId: string | null;
  topCourseTitle: string | null;
  estimatedMinutes: number;
}

export interface UpNextItem {
  courseId: string;
  courseTitle: string;
  topicLabel: string;
  whenLabel: string;
  href: string;
}

export interface LearningDashboardBrief {
  overview: KnowledgeOverviewMetrics;
  priorityTopic: KnowledgeMapConcept | null;
  reviewQueue: SpacedReviewQueueSummary;
  upNext: UpNextItem | null;
  nextExam: {
    courseId: string;
    courseTitle: string;
    daysRemaining: number;
    readinessPct: number;
    href: string;
  } | null;
  knowledgeMap: KnowledgeMapConcept[];
}

function cleanDocumentTitle(fileName: string): string {
  return fileName
    .replace(/\.(pdf|pptx?|epub|txt)$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatRelativeNextReview(
  nextIso: string | null,
  dueCount: number,
  nowMs: number
): string {
  if (dueCount > 0) return "Due now";
  if (!nextIso) return "Not scheduled";
  const diffDays = Math.ceil((new Date(nextIso).getTime() - nowMs) / 86_400_000);
  if (diffDays <= 0) return "Due today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays <= 7) return `In ${diffDays} days`;
  return `In ${Math.round(diffDays / 7)} wk`;
}

/**
 * Multi-factor priority formula (Section 7):
 * Combines weakness, exam proximity, recency/forgetting, due cards, and mistake count
 * instead of blindly picking the lowest percentage.
 */
export function computeConceptPriorityScore(input: {
  masteryPct: number;
  applicationPct: number;
  daysUntilExam: number | null;
  dueCardsCount: number;
  mistakes: number;
  daysSinceLastReview: number | null;
}): { score: number; reason: string } {
  const weaknessComponent = (100 - input.masteryPct) * 0.42;
  const applicationGap =
    input.applicationPct < input.masteryPct
      ? (input.masteryPct - input.applicationPct) * 0.15
      : 0;
  const examComponent =
    input.daysUntilExam === null
      ? 6
      : input.daysUntilExam <= 3
        ? 28
        : input.daysUntilExam <= 7
          ? 22
          : input.daysUntilExam <= 14
            ? 15
            : input.daysUntilExam <= 30
              ? 9
              : 4;
  const dueComponent = Math.min(18, input.dueCardsCount * 1.5);
  const mistakeComponent = Math.min(15, input.mistakes * 3);
  const recencyComponent =
    input.daysSinceLastReview === null
      ? 6
      : Math.min(12, input.daysSinceLastReview * 1.4);

  const score = Math.round(
    weaknessComponent +
      applicationGap +
      examComponent +
      dueComponent +
      mistakeComponent +
      recencyComponent
  );

  let reason: string;
  if (input.mistakes >= 2) {
    reason = `Recommended because you recorded ${input.mistakes} mistakes here recently.`;
  } else if (input.daysUntilExam !== null && input.daysUntilExam <= 14 && input.masteryPct < 75) {
    reason = `Recommended because your exam is in ${input.daysUntilExam} ${
      input.daysUntilExam === 1 ? "day" : "days"
    } and mastery is ${input.masteryPct}%.`;
  } else if (input.applicationPct < 65 && input.applicationPct < input.masteryPct) {
    reason = "Recommended because your application accuracy is lower than your recall.";
  } else if (input.dueCardsCount >= 5) {
    reason = `Recommended because ${input.dueCardsCount} spaced-review cards are due now.`;
  } else if (input.masteryPct < 60) {
    reason = `Recommended because mastery is ${input.masteryPct}% — a focused session will lock this in.`;
  } else {
    reason = "Recommended next to keep momentum and strengthen long-term retention.";
  }

  return { score, reason };
}

/**
 * Central Personalized Learning Engine:
 * Produces the complete Knowledge/Weakness Map, Knowledge Overview, Priority Topic,
 * Spaced Review Queue summary, Up Next, and Exam Countdown strictly from real user data.
 */
export function buildLearningDashboardBrief(input: {
  courses: Array<{ id: string; title: string; exam_date: string | null }>;
  documents: Array<{
    id: string;
    course_id: string;
    file_name: string;
    module_label?: string | null;
  }>;
  flashcards: Array<{
    id: string;
    course_id: string;
    document_id: string | null;
    state: 0 | 1 | 2 | 3;
    reps?: number;
    lapses?: number;
    due_at: string;
    last_review_at?: string | null;
  }>;
  reviewLogs: Array<{
    course_id: string;
    rating: 1 | 2 | 3 | 4;
    reviewed_at: string;
  }>;
  quizAttempts: Array<{
    course_id: string;
    score: number;
    total_questions: number;
    completed_at: string;
  }>;
  conceptMastery?: ConceptMasteryRecord[];
  mistakeLogs?: Array<{
    course_id: string;
    document_id: string | null;
    concept_title: string;
    retry_passed: boolean;
  }>;
  mockExams?: Array<{
    course_id: string;
    score: number | null;
    total_questions: number;
  }>;
  dailyGoalMinutes?: number;
  studyStreak: number;
  now?: Date;
}): LearningDashboardBrief {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const todayUtc = now.toISOString().slice(0, 10);
  const endOfTodayMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    23,
    59,
    59,
    999
  );
  const courseMap = new Map(input.courses.map((c) => [c.id, c]));

  // 1. Spaced review queue counts (DUE NOW / DUE TODAY / UPCOMING)
  let dueNowCount = 0;
  let dueTodayCount = 0;
  let upcomingCount = 0;
  const dueByCourse = new Map<string, number>();
  let earliestUpcoming: {
    courseId: string;
    documentId: string | null;
    dueAt: string;
  } | null = null;

  for (const card of input.flashcards) {
    const dueMs = new Date(card.due_at).getTime();
    if (dueMs <= nowMs) {
      dueNowCount += 1;
      dueTodayCount += 1;
      dueByCourse.set(card.course_id, (dueByCourse.get(card.course_id) ?? 0) + 1);
    } else if (dueMs <= endOfTodayMs) {
      dueTodayCount += 1;
      dueByCourse.set(card.course_id, (dueByCourse.get(card.course_id) ?? 0) + 1);
    } else {
      upcomingCount += 1;
      if (
        !earliestUpcoming ||
        dueMs < new Date(earliestUpcoming.dueAt).getTime()
      ) {
        earliestUpcoming = {
          courseId: card.course_id,
          documentId: card.document_id,
          dueAt: card.due_at,
        };
      }
    }
  }

  let topCourseId: string | null = null;
  let topCourseDue = 0;
  for (const [cid, cnt] of dueByCourse.entries()) {
    if (cnt > topCourseDue) {
      topCourseDue = cnt;
      topCourseId = cid;
    }
  }

  const reviewQueue: SpacedReviewQueueSummary = {
    dueNowCount,
    dueTodayCount,
    upcomingCount,
    topCourseId,
    topCourseTitle: topCourseId ? courseMap.get(topCourseId)?.title ?? null : null,
    estimatedMinutes: dueNowCount > 0 ? Math.max(3, Math.round(dueNowCount * 0.6)) : 0,
  };

  // 2. Knowledge Overview (Recall, Application, Consistency, Today Study Minutes)
  const totalReviews = input.reviewLogs.length;
  const goodReviews = input.reviewLogs.filter((r) => r.rating >= 3).length;
  const recallPct =
    totalReviews > 0 ? Math.round((goodReviews / totalReviews) * 100) : null;

  let appCorrect = 0;
  let appTotal = 0;
  for (const a of input.quizAttempts) {
    appCorrect += Math.max(0, a.score);
    appTotal += Math.max(0, a.total_questions);
  }
  for (const m of input.mockExams ?? []) {
    if (m.score !== null && m.total_questions > 0) {
      appCorrect += Math.max(0, m.score);
      appTotal += m.total_questions;
    }
  }
  const applicationPct =
    appTotal > 0 ? Math.round((appCorrect / appTotal) * 100) : null;

  // Consistency = % of active days over last 14 days
  const fourteenDaysAgoMs = nowMs - 14 * 86_400_000;
  const activeDayKeys = new Set<string>();
  let todayReviews = 0;
  let todayQuizQs = 0;

  for (const r of input.reviewLogs) {
    const ms = new Date(r.reviewed_at).getTime();
    if (ms >= fourteenDaysAgoMs) activeDayKeys.add(r.reviewed_at.slice(0, 10));
    if (r.reviewed_at.startsWith(todayUtc)) todayReviews += 1;
  }
  for (const a of input.quizAttempts) {
    const ms = new Date(a.completed_at).getTime();
    if (ms >= fourteenDaysAgoMs) activeDayKeys.add(a.completed_at.slice(0, 10));
    if (a.completed_at.startsWith(todayUtc)) todayQuizQs += a.total_questions;
  }

  const consistencyPct = Math.min(100, Math.round((activeDayKeys.size / 14) * 100));
  const dailyGoalMinutes = Math.max(15, input.dailyGoalMinutes ?? 35);
  const todayStudyMinutes = Math.round(todayReviews * 0.5 + todayQuizQs * 0.8);
  const goalProgressPct = Math.min(
    100,
    Math.round((todayStudyMinutes / dailyGoalMinutes) * 100)
  );

  // 3. Build Knowledge & Weakness Map (per saved concept_mastery + per lecture document)
  const quizAccuracyByCourse = new Map<string, number>();
  const quizBuckets = new Map<string, { c: number; t: number }>();
  for (const a of input.quizAttempts) {
    const cur = quizBuckets.get(a.course_id) ?? { c: 0, t: 0 };
    cur.c += a.score;
    cur.t += a.total_questions;
    quizBuckets.set(a.course_id, cur);
  }
  for (const [cid, b] of quizBuckets.entries()) {
    if (b.t > 0) quizAccuracyByCourse.set(cid, Math.round((b.c / b.t) * 100));
  }

  const mistakesByDoc = new Map<string, number>();
  const mistakesByCourse = new Map<string, number>();
  for (const m of input.mistakeLogs ?? []) {
    if (!m.retry_passed) {
      mistakesByCourse.set(
        m.course_id,
        (mistakesByCourse.get(m.course_id) ?? 0) + 1
      );
      if (m.document_id) {
        mistakesByDoc.set(
          m.document_id,
          (mistakesByDoc.get(m.document_id) ?? 0) + 1
        );
      }
    }
  }

  const masteryByDocId = new Map<string, ConceptMasteryRecord>();
  for (const cm of input.conceptMastery ?? []) {
    if (cm.document_id) masteryByDocId.set(cm.document_id, cm);
  }

  const knowledgeMap: KnowledgeMapConcept[] = [];

  for (const doc of input.documents) {
    const course = courseMap.get(doc.course_id);
    if (!course) continue;
    const docCards = input.flashcards.filter((c) => c.document_id === doc.id);
    const savedConcept = masteryByDocId.get(doc.id);
    const dueCount = docCards.filter(
      (c) => new Date(c.due_at).getTime() <= nowMs
    ).length;

    let recall = savedConcept?.recall_score ?? 0;
    if (!savedConcept && docCards.length > 0) {
      const mastered = docCards.filter(
        (c) => c.state === 2 && (c.reps ?? 0) >= 2 && (c.lapses ?? 0) <= 2
      ).length;
      const learning = docCards.filter(
        (c) =>
          (c.reps ?? 0) >= 1 &&
          !(c.state === 2 && (c.reps ?? 0) >= 2 && (c.lapses ?? 0) <= 2)
      ).length;
      const lapses = docCards.reduce((s, c) => s + (c.lapses ?? 0), 0);
      recall = Math.max(
        0,
        Math.min(
          100,
          Math.round(((mastered + learning * 0.45) / docCards.length) * 100) -
            Math.min(20, lapses * 4)
        )
      );
    }

    const courseQuizPct = quizAccuracyByCourse.get(course.id);
    const application =
      savedConcept?.application_score ??
      (courseQuizPct !== undefined ? courseQuizPct : recall);
    const understanding =
      savedConcept?.understanding_score ??
      Math.round(recall * 0.6 + application * 0.4);
    const confidence = savedConcept?.confidence_score ?? recall;
    const masteryPct =
      savedConcept?.mastery_score ??
      Math.max(
        0,
        Math.min(100, Math.round(understanding * 0.35 + recall * 0.35 + application * 0.3))
      );

    const mistakes =
      (savedConcept?.mistake_count ?? 0) +
      (mistakesByDoc.get(doc.id) ?? 0);

    const lastReviewDates = docCards
      .map((c) => c.last_review_at)
      .filter((d): d is string => Boolean(d))
      .sort()
      .reverse();
    const lastReviewedAt =
      savedConcept?.last_reviewed_at ?? lastReviewDates[0] ?? null;
    const daysSinceLastReview = lastReviewedAt
      ? Math.max(
          0,
          Math.floor((nowMs - new Date(lastReviewedAt).getTime()) / 86_400_000)
        )
      : null;

    const nextDueDates = docCards
      .map((c) => c.due_at)
      .filter((d) => new Date(d).getTime() > nowMs)
      .sort();
    const nextReviewLabel = formatRelativeNextReview(
      savedConcept?.next_review_at ?? nextDueDates[0] ?? null,
      dueCount,
      nowMs
    );

    const daysUntilExam = computeDaysUntilExam(course.exam_date, now);
    const priority = computeConceptPriorityScore({
      masteryPct,
      applicationPct: application,
      daysUntilExam,
      dueCardsCount: dueCount,
      mistakes,
      daysSinceLastReview,
    });

    const band: TopicStrengthBand =
      masteryPct >= 75 ? "strong" : masteryPct >= 50 ? "needs_practice" : "weak";
    const topicTitle = cleanDocumentTitle(doc.file_name);

    knowledgeMap.push({
      id: doc.id,
      courseId: course.id,
      courseTitle: course.title,
      documentId: doc.id,
      topicTitle,
      moduleLabel: doc.module_label ?? null,
      understanding,
      recall,
      application,
      confidence,
      masteryPct,
      mistakes,
      dueCardsCount: dueCount,
      totalCardsCount: docCards.length,
      lastReviewedAt,
      nextReviewLabel,
      band,
      priorityScore: priority.score,
      priorityReason: priority.reason,
      learnHref: `/learn?courseId=${encodeURIComponent(course.id)}&documentId=${encodeURIComponent(doc.id)}`,
      practiceHref:
        dueCount > 0
          ? `/study?courseId=${encodeURIComponent(course.id)}&mode=weak`
          : `/learn?courseId=${encodeURIComponent(course.id)}&documentId=${encodeURIComponent(doc.id)}`,
    });
  }

  // Also include standalone concept_mastery entries not tied to a document
  for (const cm of input.conceptMastery ?? []) {
    if (cm.document_id && masteryByDocId.has(cm.document_id)) continue;
    const course = courseMap.get(cm.course_id);
    if (!course) continue;
    const daysUntilExam = computeDaysUntilExam(course.exam_date, now);
    const daysSinceLastReview = cm.last_reviewed_at
      ? Math.max(
          0,
          Math.floor((nowMs - new Date(cm.last_reviewed_at).getTime()) / 86_400_000)
        )
      : null;
    const priority = computeConceptPriorityScore({
      masteryPct: cm.mastery_score,
      applicationPct: cm.application_score,
      daysUntilExam,
      dueCardsCount: 0,
      mistakes: cm.mistake_count,
      daysSinceLastReview,
    });
    knowledgeMap.push({
      id: cm.id,
      courseId: cm.course_id,
      courseTitle: course.title,
      documentId: cm.document_id,
      topicTitle: cm.concept_title,
      moduleLabel: cm.module_label,
      understanding: cm.understanding_score,
      recall: cm.recall_score,
      application: cm.application_score,
      confidence: cm.confidence_score,
      masteryPct: cm.mastery_score,
      mistakes: cm.mistake_count,
      dueCardsCount: 0,
      totalCardsCount: 0,
      lastReviewedAt: cm.last_reviewed_at,
      nextReviewLabel: formatRelativeNextReview(cm.next_review_at, 0, nowMs),
      band:
        cm.mastery_score >= 75
          ? "strong"
          : cm.mastery_score >= 50
            ? "needs_practice"
            : "weak",
      priorityScore: priority.score,
      priorityReason: priority.reason,
      learnHref: `/learn?courseId=${encodeURIComponent(cm.course_id)}&topic=${encodeURIComponent(cm.concept_title)}`,
      practiceHref: `/learn?courseId=${encodeURIComponent(cm.course_id)}&topic=${encodeURIComponent(cm.concept_title)}`,
    });
  }

  knowledgeMap.sort((a, b) => b.priorityScore - a.priorityScore);
  const priorityTopic = knowledgeMap[0] ?? null;

  // Overall mastery from real recall & application signals
  const overallMasteryPct =
    recallPct !== null && applicationPct !== null
      ? Math.round(recallPct * 0.5 + applicationPct * 0.5)
      : recallPct !== null
        ? recallPct
        : applicationPct !== null
          ? applicationPct
          : knowledgeMap.length > 0 && input.flashcards.some((c) => (c.reps ?? 0) > 0)
            ? Math.round(
                knowledgeMap.reduce((s, item) => s + item.masteryPct, 0) /
                  knowledgeMap.length
              )
            : null;

  // 4. Up Next card (soonest upcoming scheduled review or second-highest priority lecture)
  let upNext: UpNextItem | null = null;
  if (earliestUpcoming) {
    const course = courseMap.get(earliestUpcoming.courseId);
    const doc = earliestUpcoming.documentId
      ? input.documents.find((d) => d.id === earliestUpcoming!.documentId)
      : null;
    if (course) {
      upNext = {
        courseId: course.id,
        courseTitle: course.title,
        topicLabel: doc ? cleanDocumentTitle(doc.file_name) : course.title,
        whenLabel: formatRelativeNextReview(earliestUpcoming.dueAt, 0, nowMs),
        href: `/study?courseId=${encodeURIComponent(course.id)}`,
      };
    }
  } else if (knowledgeMap.length > 1) {
    const second = knowledgeMap[1];
    upNext = {
      courseId: second.courseId,
      courseTitle: second.courseTitle,
      topicLabel: second.topicTitle,
      whenLabel: "Next topic",
      href: second.learnHref,
    };
  }

  // 5. Next Exam Countdown with real course readiness
  const upcomingExams = input.courses
    .map((c) => ({
      course: c,
      daysRemaining: computeDaysUntilExam(c.exam_date, now),
    }))
    .filter(
      (e): e is { course: (typeof input.courses)[number]; daysRemaining: number } =>
        e.daysRemaining !== null && e.daysRemaining >= 0
    )
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  let nextExam: LearningDashboardBrief["nextExam"] = null;
  if (upcomingExams.length > 0) {
    const top = upcomingExams[0];
    const courseTopics = knowledgeMap.filter((t) => t.courseId === top.course.id);
    const readinessPct =
      courseTopics.length > 0
        ? Math.round(
            courseTopics.reduce((s, t) => s + t.masteryPct, 0) / courseTopics.length
          )
        : quizAccuracyByCourse.get(top.course.id) ?? 0;

    nextExam = {
      courseId: top.course.id,
      courseTitle: top.course.title,
      daysRemaining: top.daysRemaining,
      readinessPct,
      href: `/exams?courseId=${encodeURIComponent(top.course.id)}`,
    };
  }

  return {
    overview: {
      overallMasteryPct,
      recallPct,
      applicationPct,
      consistencyPct,
      studyStreak: input.studyStreak,
      todayStudyMinutes,
      dailyGoalMinutes,
      goalProgressPct,
    },
    priorityTopic,
    reviewQueue,
    upNext,
    nextExam,
    knowledgeMap,
  };
}
