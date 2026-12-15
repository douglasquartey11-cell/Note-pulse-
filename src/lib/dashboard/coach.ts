import type {
  DashboardCourseRow,
  DashboardDueCardRow,
  DashboardQuizAttemptRow,
  DashboardReviewLogRow,
  NextExamInfo,
  WeakTopicItem,
} from "@/lib/dashboard/analytics";

export interface StudyRecommendation {
  headline: string;
  reason: string;
  actionLabel: string;
  href: string;
  estimatedMinutes: number;
  courseId: string | null;
  courseTitle: string | null;
  urgency: "high" | "medium" | "low";
}

export interface TopicMasterySplit {
  weakTopics: WeakTopicItem[];
  strongTopics: WeakTopicItem[];
  overallMastery: number | null;
  topicsMasteredCount: number;
  weeklyStudyMinutes: number;
}

export interface DailyStudyPlan {
  reviewCardsCount: number;
  practiceQuestionsCount: number;
  focusTopicLabel: string;
  focusCourseId: string | null;
  estimatedMinutes: number;
  sessionHref: string;
}

/**
 * Splits studied courses into Weak Topics (<75% mastery) and Strong Topics (>=75% mastery)
 * using real flashcard recall logs and quiz scores. Never fabricates numbers.
 */
export function computeTopicMasterySplit({
  courses,
  reviewLogs,
  quizAttempts,
  now = new Date(),
}: {
  courses: DashboardCourseRow[];
  reviewLogs: DashboardReviewLogRow[];
  quizAttempts: DashboardQuizAttemptRow[];
  now?: Date;
}): TopicMasterySplit {
  const courseNames = new Map(courses.map((c) => [c.id, c.title]));
  const stats = new Map<string, { correct: number; total: number }>();

  const bump = (courseId: string, correct: number, total: number) => {
    const cur = stats.get(courseId) ?? { correct: 0, total: 0 };
    cur.correct += correct;
    cur.total += total;
    stats.set(courseId, cur);
  };

  const sevenDaysAgoMs = now.getTime() - 7 * 86_400_000;
  let weeklyReviewCount = 0;
  let weeklyQuizQuestions = 0;

  for (const r of reviewLogs) {
    bump(r.course_id, r.rating >= 3 ? 1 : 0, 1);
    const t = new Date(r.reviewed_at).getTime();
    if (Number.isFinite(t) && t >= sevenDaysAgoMs) {
      weeklyReviewCount += 1;
    }
  }

  for (const a of quizAttempts) {
    bump(a.course_id, a.score, a.total_questions);
    const t = new Date(a.completed_at).getTime();
    if (Number.isFinite(t) && t >= sevenDaysAgoMs) {
      weeklyQuizQuestions += a.total_questions;
    }
  }

  const allItems: WeakTopicItem[] = [];
  let sumCorrect = 0;
  let sumTotal = 0;

  for (const [courseId, s] of stats.entries()) {
    if (s.total === 0) continue;
    sumCorrect += s.correct;
    sumTotal += s.total;
    allItems.push({
      courseId,
      courseTitle: courseNames.get(courseId) ?? "Course",
      percentCorrect: Math.round((s.correct / s.total) * 100),
      totalChecks: s.total,
    });
  }

  const weakTopics = allItems
    .filter((t) => t.percentCorrect < 75)
    .sort((a, b) => a.percentCorrect - b.percentCorrect || b.totalChecks - a.totalChecks)
    .slice(0, 6);

  const strongTopics = allItems
    .filter((t) => t.percentCorrect >= 75)
    .sort((a, b) => b.percentCorrect - a.percentCorrect || b.totalChecks - a.totalChecks)
    .slice(0, 6);

  const overallMastery =
    sumTotal > 0 ? Math.round((sumCorrect / sumTotal) * 100) : null;

  const weeklyStudyMinutes = Math.round(
    weeklyReviewCount * 0.5 + weeklyQuizQuestions * 0.8
  );

  return {
    weakTopics,
    strongTopics,
    overallMastery,
    topicsMasteredCount: strongTopics.length,
    weeklyStudyMinutes,
  };
}

/**
 * Deterministic academic coach recommendation engine answering:
 * "What should I study next?" strictly from real user data.
 */
export function computeStudyRecommendation({
  courses,
  dueCards,
  weakTopics,
  nextExam,
  totalCards,
  hasQuizzes,
}: {
  courses: DashboardCourseRow[];
  dueCards: DashboardDueCardRow[];
  weakTopics: WeakTopicItem[];
  nextExam: NextExamInfo | null;
  totalCards: number;
  hasQuizzes: boolean;
}): StudyRecommendation {
  if (courses.length === 0) {
    return {
      headline: "Create your first course and upload lecture notes.",
      reason:
        "Once you upload a PDF or PowerPoint deck, NotePulse builds flashcards, quizzes, and a daily revision plan automatically.",
      actionLabel: "Create a course",
      href: "/courses",
      estimatedMinutes: 5,
      courseId: null,
      courseTitle: null,
      urgency: "medium",
    };
  }

  if (totalCards === 0) {
    const targetCourse = courses[0];
    return {
      headline: `Upload slides and generate flashcards for ${targetCourse.title}.`,
      reason:
        "You have a course ready, but no study cards yet. Generating your first deck takes under 20 seconds.",
      actionLabel: "Upload notes",
      href: `/courses/${targetCourse.id}`,
      estimatedMinutes: 5,
      courseId: targetCourse.id,
      courseTitle: targetCourse.title,
      urgency: "medium",
    };
  }

  // Case 1: Urgent exam + weak topic overlap
  const weakest = weakTopics[0] ?? null;
  const dueByCourse = new Map<string, number>();
  for (const c of dueCards) {
    dueByCourse.set(c.course_id, (dueByCourse.get(c.course_id) ?? 0) + 1);
  }

  if (
    nextExam &&
    nextExam.daysRemaining <= 14 &&
    weakest &&
    weakest.courseId === nextExam.courseId
  ) {
    const dueCount = dueByCourse.get(weakest.courseId) ?? 0;
    const mins = Math.max(15, Math.min(45, Math.ceil(dueCount * 0.6) + 10));
    const examPhrase =
      nextExam.daysRemaining === 0
        ? "your exam is today"
        : nextExam.daysRemaining === 1
          ? "your exam is tomorrow"
          : `your exam is in ${nextExam.daysRemaining} days`;

    return {
      headline: `Focus on ${weakest.courseTitle} for ${mins} minutes.`,
      reason: `Your mastery is ${weakest.percentCorrect}% and ${examPhrase}. Targeting weak concepts now gives the biggest score lift.`,
      actionLabel: "Start focused session",
      href: `/study?courseId=${weakest.courseId}&mode=weak`,
      estimatedMinutes: mins,
      courseId: weakest.courseId,
      courseTitle: weakest.courseTitle,
      urgency: "high",
    };
  }

  // Case 2: Weak topic below 65% mastery even without imminent exam
  if (weakest && weakest.percentCorrect < 65) {
    const dueCount = dueByCourse.get(weakest.courseId) ?? 0;
    const mins = Math.max(15, Math.min(35, Math.ceil(dueCount * 0.6) + 10));
    return {
      headline: `Strengthen ${weakest.courseTitle} for ${mins} minutes.`,
      reason: `Your recent recall accuracy is ${weakest.percentCorrect}% across ${weakest.totalChecks} checks. Reinforcing it now prevents forgetting.`,
      actionLabel: "Practice weak topic",
      href: `/study?courseId=${weakest.courseId}&mode=weak`,
      estimatedMinutes: mins,
      courseId: weakest.courseId,
      courseTitle: weakest.courseTitle,
      urgency: "high",
    };
  }

  // Case 3: Cards due today
  if (dueCards.length > 0) {
    let topCourseId = dueCards[0].course_id;
    let topCount = 0;
    for (const [cid, count] of dueByCourse.entries()) {
      if (count > topCount) {
        topCourseId = cid;
        topCount = count;
      }
    }
    const courseName =
      courses.find((c) => c.id === topCourseId)?.title ?? "your courses";
    const mins = Math.max(5, Math.ceil(dueCards.length * 0.6));
    const examNote =
      nextExam && nextExam.daysRemaining <= 21
        ? ` Your ${nextExam.courseTitle} exam is in ${nextExam.daysRemaining} ${nextExam.daysRemaining === 1 ? "day" : "days"}.`
        : "";

    return {
      headline: `Review ${dueCards.length} due ${dueCards.length === 1 ? "flashcard" : "flashcards"} (~${mins} min).`,
      reason: `${topCount} ${topCount === 1 ? "card is" : "cards are"} scheduled today in ${courseName} by FSRS spaced repetition.${examNote}`,
      actionLabel: "Start today's session",
      href: `/study?mode=daily`,
      estimatedMinutes: mins,
      courseId: topCourseId,
      courseTitle: courseName,
      urgency: dueCards.length >= 15 ? "high" : "medium",
    };
  }

  // Case 4: All due cards done — recommend active recall quiz
  if (hasQuizzes) {
    const focusName = nextExam?.courseTitle ?? courses[0].title;
    return {
      headline: `Take a practice quiz on ${focusName} (~15 min).`,
      reason:
        "All scheduled flashcards are complete for today. Testing yourself with active recall locks concepts into long-term memory.",
      actionLabel: "Open practice quizzes",
      href: "/quizzes",
      estimatedMinutes: 15,
      courseId: nextExam?.courseId ?? courses[0].id,
      courseTitle: focusName,
      urgency: "low",
    };
  }

  return {
    headline: `Generate your first practice quiz for ${courses[0].title}.`,
    reason:
      "Your flashcards are all caught up. Adding a multiple-choice quiz lets NotePulse detect weak concepts and track exam accuracy.",
    actionLabel: "Create a quiz",
    href: "/quizzes",
    estimatedMinutes: 10,
    courseId: courses[0].id,
    courseTitle: courses[0].title,
    urgency: "low",
  };
}

export function buildDailyStudyPlan({
  dueCardsCount,
  weakTopics,
  focusCourseId,
  focusCourseLabel,
  totalCards,
  hasQuizzes,
}: {
  dueCardsCount: number;
  weakTopics: WeakTopicItem[];
  focusCourseId: string | null;
  focusCourseLabel: string;
  totalCards: number;
  hasQuizzes: boolean;
}): DailyStudyPlan {
  const weakest = weakTopics[0] ?? null;
  const practiceQuestionsCount = hasQuizzes
    ? weakest
      ? 15
      : 10
    : totalCards > 0
      ? 10
      : 0;
  const reviewMins = Math.ceil(dueCardsCount * 0.6);
  const quizMins = practiceQuestionsCount > 0 ? Math.ceil(practiceQuestionsCount * 0.7) : 0;
  const estimatedMinutes =
    dueCardsCount > 0 || practiceQuestionsCount > 0
      ? Math.max(5, reviewMins + quizMins)
      : 0;

  const targetCourseId = weakest?.courseId ?? focusCourseId;
  const focusTopicLabel = weakest
    ? `${weakest.courseTitle} (${weakest.percentCorrect}% mastery)`
    : focusCourseLabel;

  let sessionHref = "/courses";
  if (dueCardsCount > 0) {
    sessionHref = "/study?mode=daily";
  } else if (weakest) {
    sessionHref = `/study?courseId=${weakest.courseId}&mode=weak`;
  } else if (totalCards > 0) {
    sessionHref = hasQuizzes ? "/quizzes" : "/study";
  }

  return {
    reviewCardsCount: dueCardsCount,
    practiceQuestionsCount,
    focusTopicLabel,
    focusCourseId: targetCourseId,
    estimatedMinutes,
    sessionHref,
  };
}
