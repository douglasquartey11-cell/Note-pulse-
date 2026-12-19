export type MockExamDifficulty = "easy" | "medium" | "hard";
export type MockExamQuestionType =
  | "mcq"
  | "true_false"
  | "short_answer"
  | "calculation";
export type MockExamStyleSource =
  | "course_notes"
  | "past_papers"
  | "lecturer_style";

export interface MockExamQuestion {
  id: string;
  position: number;
  question_type: MockExamQuestionType;
  topic: string;
  question: string;
  options?: string[]; // 4 items for mcq, 2 items ["True","False"] for true_false
  correct_index?: number; // for mcq & true_false
  correct_answer: string; // canonical answer for all question types
  expected_keywords?: string[]; // key terms / numbers for short_answer & calculation grading
  explanation: string;
  source_page: number;
  source_document?: string;
}

export interface MockExamAnswerEntry {
  question_id: string;
  selected_index?: number | null;
  text_answer?: string | null;
  is_correct: boolean;
  topic: string;
}

export interface MockExamTopicBreakdown {
  topic: string;
  correct: number;
  total: number;
  accuracyPct: number;
  status: "strong" | "needs_work" | "critical";
}

export interface MockExamRecord {
  id: string;
  user_id: string;
  course_id: string;
  title: string;
  difficulty: MockExamDifficulty;
  question_types: string[];
  time_limit_minutes: number;
  questions: MockExamQuestion[];
  answers: MockExamAnswerEntry[] | null;
  score: number | null;
  total_questions: number;
  elapsed_seconds: number | null;
  topic_breakdown: MockExamTopicBreakdown[] | null;
  style_source: MockExamStyleSource;
  completed_at: string | null;
  created_at: string;
}

export interface PastPaperAnalysisPayload {
  title: string;
  disclaimer: string;
  frequent_topics: Array<{
    topic: string;
    frequency_label: string;
    weight_pct: number;
    notes: string;
  }>;
  common_question_styles: string[];
  difficulty_profile: {
    overall: "Easy" | "Medium" | "Hard" | "Mixed";
    notes: string;
  };
  repeated_concepts: string[];
  calculation_heavy_topics: string[];
  lecturer_style_fingerprint: {
    wording_patterns: string[];
    structure_notes: string;
    typical_depth: string;
  };
  practice_questions: Array<{
    question: string;
    question_type: MockExamQuestionType;
    topic: string;
    difficulty: MockExamDifficulty;
    model_answer: string;
    source_page: number;
  }>;
}

export interface TopicReadinessItem {
  name: string;
  masteryPct: number;
  cardsCount: number;
  dueCount: number;
  status: "strong" | "needs_work" | "critical";
}

export interface AdaptiveExamPlanDay {
  dayNumber: number;
  title: string;
  focusType: "weak_topic" | "topic_review" | "mixed_practice" | "mock_exam" | "final_review";
  minutes: number;
  reason: string;
}

export interface CourseExamReadiness {
  courseId: string;
  courseTitle: string;
  examDate: string | null;
  daysRemaining: number | null;
  readinessPct: number;
  knowledgePct: number;
  recallPct: number;
  applicationPct: number | null;
  confidencePct: number;
  weakTopicsCount: number;
  calculationExplanation: string;
  topicCoveragePct: number;
  flashcardMasteryPct: number;
  quizAccuracyPct: number | null;
  mockExamAveragePct: number | null;
  recommendedDailyMinutes: number;
  strongTopics: TopicReadinessItem[];
  needsWorkTopics: TopicReadinessItem[];
  criticalTopics: TopicReadinessItem[];
  summaryNote: string;
}

export function computeDaysUntilExam(
  examDate: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!examDate) return null;
  const parsed = new Date(`${examDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  const todayUtc = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  return Math.round((parsed.getTime() - todayUtc) / 86_400_000);
}

/**
 * Deterministic Exam Readiness Score (0..100) from real user study data.
 */
export function computeExamReadiness(input: {
  courseId: string;
  courseTitle: string;
  examDate: string | null;
  availableDailyMinutes: number;
  documents: Array<{ id: string; file_name: string; module_label?: string | null }>;
  flashcards: Array<{
    document_id: string | null;
    state: number;
    reps: number;
    lapses: number;
    stability: number;
    due_at: string;
  }>;
  quizAttempts: Array<{ score: number; total_questions: number }>;
  mockExams: Array<{ score: number | null; total_questions: number }>;
  now?: Date;
}): CourseExamReadiness {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const daysRemaining = computeDaysUntilExam(input.examDate, now);

  // 1. Document / topic coverage
  const docCount = input.documents.length;
  const coveredDocIds = new Set(
    input.flashcards
      .map((c) => c.document_id)
      .filter((id): id is string => Boolean(id))
  );
  const topicCoveragePct =
    docCount === 0
      ? 0
      : Math.round(
          (Math.min(coveredDocIds.size, docCount) / docCount) * 100
        );

  // 2. Flashcard mastery
  const totalCards = input.flashcards.length;
  const masteredCards = input.flashcards.filter(
    (c) => c.state === 2 && c.reps >= 2 && c.lapses <= 2
  ).length;
  const inProgressCards = input.flashcards.filter(
    (c) => c.reps >= 1 && !(c.state === 2 && c.reps >= 2 && c.lapses <= 2)
  ).length;
  const flashcardMasteryPct =
    totalCards === 0
      ? 0
      : Math.round(
          ((masteredCards + inProgressCards * 0.45) / totalCards) * 100
        );

  // 3. Quiz accuracy
  const totalQuizQ = input.quizAttempts.reduce(
    (sum, a) => sum + Math.max(0, a.total_questions),
    0
  );
  const totalQuizCorrect = input.quizAttempts.reduce(
    (sum, a) => sum + Math.max(0, a.score),
    0
  );
  const quizAccuracyPct =
    totalQuizQ > 0 ? Math.round((totalQuizCorrect / totalQuizQ) * 100) : null;

  // 4. Mock exam accuracy
  const completedMocks = input.mockExams.filter(
    (m) => m.score !== null && m.total_questions > 0
  );
  const mockTotalQ = completedMocks.reduce((s, m) => s + m.total_questions, 0);
  const mockTotalScore = completedMocks.reduce(
    (s, m) => s + (m.score ?? 0),
    0
  );
  const mockExamAveragePct =
    mockTotalQ > 0 ? Math.round((mockTotalScore / mockTotalQ) * 100) : null;

  // 5. Weighted Exam Readiness (only weight signals that exist so new courses stay fair)
  let weightedSum = 0;
  let weightTotal = 0;

  if (totalCards > 0) {
    weightedSum += flashcardMasteryPct * 0.4;
    weightTotal += 0.4;
  }
  if (quizAccuracyPct !== null) {
    weightedSum += quizAccuracyPct * 0.3;
    weightTotal += 0.3;
  }
  if (mockExamAveragePct !== null) {
    weightedSum += mockExamAveragePct * 0.2;
    weightTotal += 0.2;
  }
  if (docCount > 0) {
    weightedSum += topicCoveragePct * 0.1;
    weightTotal += 0.1;
  }

  const readinessPct =
    weightTotal > 0
      ? Math.max(0, Math.min(100, Math.round(weightedSum / weightTotal)))
      : 0;

  // 6. Per-document / module topic breakdown
  const topicItems: TopicReadinessItem[] = input.documents.map((doc) => {
    const docCards = input.flashcards.filter((c) => c.document_id === doc.id);
    const dueCount = docCards.filter(
      (c) => new Date(c.due_at).getTime() <= nowMs
    ).length;
    const cleanName = doc.module_label
      ? `${doc.module_label}: ${doc.file_name.replace(/\.(pdf|pptx?|txt)$/i, "")}`
      : doc.file_name.replace(/\.(pdf|pptx?|txt)$/i, "");

    if (docCards.length === 0) {
      return {
        name: cleanName,
        masteryPct: 0,
        cardsCount: 0,
        dueCount: 0,
        status: "critical",
      };
    }

    const docMastered = docCards.filter(
      (c) => c.state === 2 && c.reps >= 2 && c.lapses <= 2
    ).length;
    const docLearning = docCards.filter(
      (c) => c.reps >= 1 && !(c.state === 2 && c.reps >= 2 && c.lapses <= 2)
    ).length;
    const docLapses = docCards.reduce((s, c) => s + c.lapses, 0);
    const rawPct = Math.round(
      ((docMastered + docLearning * 0.45) / docCards.length) * 100 -
        Math.min(25, docLapses * 4)
    );
    const masteryPct = Math.max(0, Math.min(100, rawPct));
    const status: TopicReadinessItem["status"] =
      masteryPct >= 75
        ? "strong"
        : masteryPct >= 45
          ? "needs_work"
          : "critical";

    return {
      name: cleanName,
      masteryPct,
      cardsCount: docCards.length,
      dueCount,
      status,
    };
  });

  const strongTopics = topicItems
    .filter((t) => t.status === "strong")
    .sort((a, b) => b.masteryPct - a.masteryPct);
  const needsWorkTopics = topicItems
    .filter((t) => t.status === "needs_work")
    .sort((a, b) => a.masteryPct - b.masteryPct);
  const criticalTopics = topicItems
    .filter((t) => t.status === "critical")
    .sort((a, b) => a.masteryPct - b.masteryPct);

  // 7. Recommended daily study time scaled by readiness gap & days remaining
  const gapFactor = (100 - readinessPct) / 100;
  const urgencyMultiplier =
    daysRemaining === null
      ? 1
      : daysRemaining <= 3
        ? 1.6
        : daysRemaining <= 7
          ? 1.35
          : daysRemaining <= 14
            ? 1.15
            : 1;
  const baseMinutes = Math.max(20, input.availableDailyMinutes || 60);
  const recommendedDailyMinutes = Math.min(
    240,
    Math.max(
      20,
      Math.round((baseMinutes * (0.45 + gapFactor * 0.75) * urgencyMultiplier) / 5) *
        5
    )
  );

  const summaryNote =
    docCount === 0
      ? "Upload lecture PDFs or PowerPoints to start tracking exam readiness."
      : readinessPct >= 80
        ? "Strong command of this course. Keep sharp with one timed mock exam."
        : readinessPct >= 55
          ? "Solid progress. Focus on your Needs Work and Critical topics next."
          : "Early stage — review flashcards and take a short diagnostic mock exam to build momentum.";

  const weakTopicsCount = criticalTopics.length + needsWorkTopics.length;
  const applicationPct =
    quizAccuracyPct !== null && mockExamAveragePct !== null
      ? Math.round(quizAccuracyPct * 0.55 + mockExamAveragePct * 0.45)
      : quizAccuracyPct !== null
        ? quizAccuracyPct
        : mockExamAveragePct;
  const knowledgePct = Math.round(
    topicCoveragePct * 0.4 + flashcardMasteryPct * 0.6
  );
  const recallPct = flashcardMasteryPct;
  const confidencePct =
    applicationPct !== null
      ? Math.round(recallPct * 0.5 + applicationPct * 0.5)
      : recallPct;

  const activeSignals: string[] = [];
  if (totalCards > 0) activeSignals.push("FSRS flashcard mastery (40%)");
  if (quizAccuracyPct !== null) activeSignals.push("quiz accuracy (30%)");
  if (mockExamAveragePct !== null) activeSignals.push("mock exam scores (20%)");
  if (docCount > 0) activeSignals.push("lecture coverage (10%)");
  const calculationExplanation =
    activeSignals.length > 0
      ? `Calculated from your actual ${activeSignals.join(", ")} — scaled to available study signals so new courses stay fair.`
      : "Upload lectures and complete reviews or quizzes to calculate exam readiness from real data.";

  return {
    courseId: input.courseId,
    courseTitle: input.courseTitle,
    examDate: input.examDate,
    daysRemaining,
    readinessPct,
    knowledgePct,
    recallPct,
    applicationPct,
    confidencePct,
    weakTopicsCount,
    calculationExplanation,
    topicCoveragePct,
    flashcardMasteryPct,
    quizAccuracyPct,
    mockExamAveragePct,
    recommendedDailyMinutes,
    strongTopics,
    needsWorkTopics,
    criticalTopics,
    summaryNote,
  };
}

/**
 * Builds a deterministic, adaptive Day-by-Day Exam Plan (Day 1..N, max 14 days)
 * prioritizing Critical and Needs Work topics, inserting Mixed Practice and a
 * Timed Mock Exam, and leaving the final day for calm spaced review.
 */
export function buildAdaptiveExamStudyPlan(input: {
  readiness: CourseExamReadiness;
  overrideDays?: number | null;
  customTopics?: string[];
}): AdaptiveExamPlanDay[] {
  const rawDays =
    typeof input.overrideDays === "number" && input.overrideDays >= 1
      ? input.overrideDays
      : input.readiness.daysRemaining !== null && input.readiness.daysRemaining >= 1
        ? input.readiness.daysRemaining
        : 7;

  const totalDays = Math.min(14, Math.max(2, Math.floor(rawDays)));
  const dailyMins = Math.max(20, input.readiness.recommendedDailyMinutes);

  const customList = (input.customTopics ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  const orderedTopics: Array<{ name: string; isWeak: boolean; masteryPct: number }> = [
    ...customList.map((name) => ({ name, isWeak: true, masteryPct: 45 })),
    ...input.readiness.criticalTopics.map((t) => ({
      name: t.name,
      isWeak: true,
      masteryPct: t.masteryPct,
    })),
    ...input.readiness.needsWorkTopics.map((t) => ({
      name: t.name,
      isWeak: true,
      masteryPct: t.masteryPct,
    })),
    ...input.readiness.strongTopics.map((t) => ({
      name: t.name,
      isWeak: false,
      masteryPct: t.masteryPct,
    })),
  ];

  // Deduplicate by lowercase name while keeping priority order
  const seen = new Set<string>();
  const uniqueTopics = orderedTopics.filter((t) => {
    const key = t.name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const plan: AdaptiveExamPlanDay[] = [];
  let topicCursor = 0;

  for (let day = 1; day <= totalDays; day++) {
    if (day === totalDays) {
      plan.push({
        dayNumber: day,
        title: "Light Spaced Review & Formula Check",
        focusType: "final_review",
        minutes: Math.min(dailyMins, 30),
        reason: "Final-day calm recall & formula sweep — avoid heavy cramming.",
      });
      continue;
    }

    if (totalDays >= 4 && day === totalDays - 1) {
      plan.push({
        dayNumber: day,
        title: `${input.readiness.courseTitle} — Timed Mock Exam`,
        focusType: "mock_exam",
        minutes: Math.min(90, Math.max(30, dailyMins)),
        reason: "Simulate real exam timing and check any last weak spots.",
      });
      continue;
    }

    if (day % 4 === 0) {
      plan.push({
        dayNumber: day,
        title: "Interleaved Mixed Practice",
        focusType: "mixed_practice",
        minutes: Math.min(45, dailyMins),
        reason: "Mix questions across all covered topics to practice method selection.",
      });
      continue;
    }

    if (uniqueTopics.length > 0) {
      const target = uniqueTopics[topicCursor % uniqueTopics.length];
      topicCursor += 1;
      plan.push({
        dayNumber: day,
        title: target.name,
        focusType: target.isWeak ? "weak_topic" : "topic_review",
        minutes: target.isWeak
          ? Math.min(60, Math.round((dailyMins * 1.1) / 5) * 5)
          : Math.max(20, Math.round((dailyMins * 0.8) / 5) * 5),
        reason: target.isWeak
          ? `Allocated extra time (${target.masteryPct}% mastery) — focus on Learn Topic + mistakes.`
          : `Maintenance review (${target.masteryPct}% mastery) to keep recall sharp.`,
      });
    } else {
      plan.push({
        dayNumber: day,
        title: `${input.readiness.courseTitle} — Core Concept Review`,
        focusType: "topic_review",
        minutes: dailyMins,
        reason: "Upload lecture notes to populate topic-specific daily sessions.",
      });
    }
  }

  return plan;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9.\-+/% ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractNumbers(value: string): string[] {
  return (value.match(/-?\d+(?:\.\d+)?/g) ?? []).map((n) =>
    String(Number(n))
  );
}

/**
 * Deterministically grades MCQ, True/False, Short Answer, and Calculation answers.
 */
export function gradeMockExam(
  questions: MockExamQuestion[],
  submissions: Record<
    string,
    { selectedIndex?: number | null; textAnswer?: string | null }
  >
): {
  score: number;
  totalQuestions: number;
  accuracyPct: number;
  answers: MockExamAnswerEntry[];
  topicBreakdown: MockExamTopicBreakdown[];
  strongTopics: string[];
  weakTopics: string[];
  recommendedRevision: string[];
} {
  const answers: MockExamAnswerEntry[] = [];
  const topicStats = new Map<string, { correct: number; total: number }>();

  for (const q of questions) {
    const sub = submissions[q.id] ?? {};
    let isCorrect = false;

    if (q.question_type === "mcq" || q.question_type === "true_false") {
      isCorrect =
        typeof sub.selectedIndex === "number" &&
        typeof q.correct_index === "number" &&
        sub.selectedIndex === q.correct_index;
    } else {
      const userNorm = normalizeText(sub.textAnswer ?? "");
      const canonicalNorm = normalizeText(q.correct_answer);
      if (userNorm.length > 0) {
        if (
          userNorm === canonicalNorm ||
          (canonicalNorm.length >= 4 && userNorm.includes(canonicalNorm)) ||
          (userNorm.length >= 4 && canonicalNorm.includes(userNorm))
        ) {
          isCorrect = true;
        } else if (q.question_type === "calculation") {
          const expectedNums = extractNumbers(q.correct_answer);
          const userNums = extractNumbers(sub.textAnswer ?? "");
          if (
            expectedNums.length > 0 &&
            expectedNums.every((num) => userNums.includes(num))
          ) {
            isCorrect = true;
          }
        }

        if (!isCorrect && q.expected_keywords && q.expected_keywords.length > 0) {
          const keywords = q.expected_keywords
            .map((k) => normalizeText(k))
            .filter((k) => k.length > 0);
          if (keywords.length > 0) {
            const matched = keywords.filter((kw) => userNorm.includes(kw)).length;
            const threshold = Math.max(1, Math.ceil(keywords.length * 0.5));
            if (matched >= threshold) {
              isCorrect = true;
            }
          }
        }
      }
    }

    answers.push({
      question_id: q.id,
      selected_index: sub.selectedIndex ?? null,
      text_answer: sub.textAnswer ?? null,
      is_correct: isCorrect,
      topic: q.topic,
    });

    const cur = topicStats.get(q.topic) ?? { correct: 0, total: 0 };
    cur.total += 1;
    if (isCorrect) cur.correct += 1;
    topicStats.set(q.topic, cur);
  }

  const score = answers.filter((a) => a.is_correct).length;
  const totalQuestions = questions.length;
  const accuracyPct =
    totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;

  const topicBreakdown: MockExamTopicBreakdown[] = Array.from(
    topicStats.entries()
  )
    .map(([topic, stat]) => {
      const pct = Math.round((stat.correct / stat.total) * 100);
      const status: MockExamTopicBreakdown["status"] =
        pct >= 75 ? "strong" : pct >= 50 ? "needs_work" : "critical";
      return {
        topic,
        correct: stat.correct,
        total: stat.total,
        accuracyPct: pct,
        status,
      };
    })
    .sort((a, b) => a.accuracyPct - b.accuracyPct);

  const strongTopics = topicBreakdown
    .filter((t) => t.status === "strong")
    .map((t) => t.topic);
  const weakTopics = topicBreakdown
    .filter((t) => t.status !== "strong")
    .map((t) => t.topic);

  const recommendedRevision =
    weakTopics.length > 0
      ? weakTopics.slice(0, 4).map((t) => {
          const stat = topicBreakdown.find((b) => b.topic === t);
          return `Revisit "${t}" (${stat?.accuracyPct ?? 0}% accuracy) — review source pages and practice flashcards.`;
        })
      : [
          "Excellent score across all tested topics. Try increasing difficulty or shortening the timer on your next mock exam.",
        ];

  return {
    score,
    totalQuestions,
    accuracyPct,
    answers,
    topicBreakdown,
    strongTopics,
    weakTopics,
    recommendedRevision,
  };
}

/**
 * Pure helper for Adaptive Quizzing: inspects recent quiz answers in a course
 * to prioritize missed pages/concepts and advance difficulty on mastered pages.
 */
export function buildAdaptiveQuizGuidance(
  recentQuestionStats: Array<{
    source_page: number;
    question: string;
    is_correct: boolean;
  }>
): string | null {
  if (recentQuestionStats.length === 0) return null;

  const pageScores = new Map<number, { correct: number; wrong: number }>();
  for (const item of recentQuestionStats) {
    const cur = pageScores.get(item.source_page) ?? { correct: 0, wrong: 0 };
    if (item.is_correct) cur.correct += 1;
    else cur.wrong += 1;
    pageScores.set(item.source_page, cur);
  }

  const weakPages: number[] = [];
  const strongPages: number[] = [];

  for (const [page, stat] of pageScores.entries()) {
    const total = stat.correct + stat.wrong;
    const accuracy = stat.correct / total;
    if (stat.wrong > 0 && accuracy < 0.7) {
      weakPages.push(page);
    } else if (stat.correct >= 2 && accuracy >= 0.85) {
      strongPages.push(page);
    }
  }

  weakPages.sort((a, b) => a - b);
  strongPages.sort((a, b) => a - b);

  if (weakPages.length === 0 && strongPages.length === 0) {
    return null;
  }

  const lines: string[] = ["ADAPTIVE DIFFICULTY GUIDANCE (based on student's past quiz attempts):"];
  if (weakPages.length > 0) {
    lines.push(
      `- Allocate ~45–55% of questions to concepts from these weak pages/slides where the student previously made mistakes: pages ${weakPages.slice(0, 12).join(", ")}. Ask fresh angles (do not repeat old phrasing).`
    );
  }
  if (strongPages.length > 0) {
    lines.push(
      `- Reduce basic recall repetition on pages ${strongPages.slice(0, 12).join(", ")} (already high accuracy); if testing them, ask deeper application/synthesis questions.`
    );
  }

  return lines.join("\n");
}
