import { describe, expect, it } from "vitest";
import {
  buildAdaptiveExamStudyPlan,
  computeExamReadiness,
} from "@/lib/exams/readiness";
import { computeWeeklyImprovementDelta } from "@/lib/progress/analytics";

describe("Phases 3 & 4: Adaptive Exam Plan, Transparent Readiness & Weekly Improvement Delta", () => {
  it("exposes transparent readiness breakdown and builds an adaptive day-by-day plan", () => {
    const now = new Date("2026-05-01T12:00:00Z");
    const readiness = computeExamReadiness({
      courseId: "c1",
      courseTitle: "Control Systems",
      examDate: "2026-05-09",
      availableDailyMinutes: 60,
      documents: [
        { id: "d1", file_name: "Transfer_Functions.pdf" },
        { id: "d2", file_name: "Root_Locus.pdf" },
        { id: "d3", file_name: "Stability.pdf" },
      ],
      flashcards: [
        { document_id: "d1", state: 2, reps: 4, lapses: 0, stability: 10, due_at: "2026-05-20T00:00:00Z" },
        { document_id: "d2", state: 1, reps: 1, lapses: 2, stability: 1, due_at: "2026-05-01T00:00:00Z" },
      ],
      quizAttempts: [{ score: 15, total_questions: 20 }],
      mockExams: [],
      now,
    });

    expect(readiness.knowledgePct).toBeGreaterThanOrEqual(0);
    expect(readiness.recallPct).toBe(readiness.flashcardMasteryPct);
    expect(readiness.applicationPct).toBe(75);
    expect(readiness.weakTopicsCount).toBe(2);
    expect(readiness.calculationExplanation).toContain("FSRS flashcard mastery");

    const plan = buildAdaptiveExamStudyPlan({
      readiness,
      customTopics: ["RLC Resonance"],
    });

    expect(plan).toHaveLength(8);
    expect(plan[0].title).toBe("RLC Resonance");
    expect(plan[0].focusType).toBe("weak_topic");
    expect(plan[3].focusType).toBe("mixed_practice");
    expect(plan[6].focusType).toBe("mock_exam");
    expect(plan[7].focusType).toBe("final_review");
  });

  it("answers 'Am I actually improving?' accurately from 14-day review and quiz history", () => {
    const now = new Date("2026-05-15T12:00:00Z");
    const delta = computeWeeklyImprovementDelta({
      reviewLogs: [
        // This week: 4/4 good = 100%
        { rating: 3, reviewed_at: "2026-05-15T08:00:00Z" },
        { rating: 4, reviewed_at: "2026-05-14T08:00:00Z" },
        { rating: 3, reviewed_at: "2026-05-13T08:00:00Z" },
        { rating: 4, reviewed_at: "2026-05-12T08:00:00Z" },
        // Last week: 2/4 good = 50%
        { rating: 1, reviewed_at: "2026-05-06T08:00:00Z" },
        { rating: 2, reviewed_at: "2026-05-05T08:00:00Z" },
        { rating: 3, reviewed_at: "2026-05-04T08:00:00Z" },
        { rating: 3, reviewed_at: "2026-05-03T08:00:00Z" },
      ],
      quizAttempts: [
        { score: 18, total_questions: 20, completed_at: "2026-05-14T10:00:00Z" },
        { score: 14, total_questions: 20, completed_at: "2026-05-05T10:00:00Z" },
      ],
      now,
    });

    expect(delta.thisWeekRecallPct).toBe(100);
    expect(delta.lastWeekRecallPct).toBe(50);
    expect(delta.recallDeltaPct).toBe(50);
    expect(delta.quizDeltaPct).toBe(20);
    expect(delta.headline).toContain("stronger than last week");
  });
});
