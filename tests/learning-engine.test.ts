import { describe, expect, it } from "vitest";
import {
  buildLearningDashboardBrief,
  COGNITIVE_LEVEL_META,
  computeConceptPriorityScore,
} from "@/lib/learning/engine";
import { isProtectedPath } from "@/lib/auth/validation";

describe("Phase 1: Personalized Learning Engine & Weakness Map", () => {
  it("defines all 5 cognitive quiz levels cleanly", () => {
    expect(Object.keys(COGNITIVE_LEVEL_META)).toEqual(["1", "2", "3", "4", "5"]);
    expect(COGNITIVE_LEVEL_META[1].name).toBe("Recall");
    expect(COGNITIVE_LEVEL_META[5].name).toBe("Exam Style");
  });

  it("prioritizes exam-urgent + mistake-heavy topics over blindly lowest percentage", () => {
    const distantLow = computeConceptPriorityScore({
      masteryPct: 45,
      applicationPct: 45,
      daysUntilExam: 60,
      dueCardsCount: 0,
      mistakes: 0,
      daysSinceLastReview: 1,
    });

    const urgentWithMistakes = computeConceptPriorityScore({
      masteryPct: 55,
      applicationPct: 40,
      daysUntilExam: 5,
      dueCardsCount: 8,
      mistakes: 4,
      daysSinceLastReview: 5,
    });

    expect(urgentWithMistakes.score).toBeGreaterThan(distantLow.score);
    expect(urgentWithMistakes.reason).toContain("4 mistakes");
  });

  it("builds Knowledge Map, Review Queue, Priority Topic & Overview from real data", () => {
    const now = new Date("2026-05-10T12:00:00Z");
    const brief = buildLearningDashboardBrief({
      courses: [
        { id: "c1", title: "Control Systems", exam_date: "2026-05-18" },
      ],
      documents: [
        { id: "d1", course_id: "c1", file_name: "Transfer_Functions.pdf", module_label: "Week 1" },
        { id: "d2", course_id: "c1", file_name: "Root_Locus.pptx", module_label: "Week 4" },
      ],
      flashcards: [
        {
          id: "f1",
          course_id: "c1",
          document_id: "d1",
          state: 2,
          reps: 4,
          lapses: 0,
          due_at: "2026-05-12T10:00:00Z", // upcoming
          last_review_at: "2026-05-09T10:00:00Z",
        },
        {
          id: "f2",
          course_id: "c1",
          document_id: "d2",
          state: 1,
          reps: 1,
          lapses: 2,
          due_at: "2026-05-10T08:00:00Z", // due now
          last_review_at: "2026-05-07T10:00:00Z",
        },
      ],
      reviewLogs: [
        { course_id: "c1", rating: 3, reviewed_at: "2026-05-10T09:00:00Z" },
        { course_id: "c1", rating: 1, reviewed_at: "2026-05-09T09:00:00Z" },
      ],
      quizAttempts: [
        { course_id: "c1", score: 12, total_questions: 20, completed_at: "2026-05-10T10:00:00Z" },
      ],
      mistakeLogs: [
        {
          course_id: "c1",
          document_id: "d2",
          concept_title: "Root Locus",
          retry_passed: false,
        },
        {
          course_id: "c1",
          document_id: "d2",
          concept_title: "Root Locus",
          retry_passed: false,
        },
      ],
      dailyGoalMinutes: 35,
      studyStreak: 4,
      now,
    });

    expect(brief.priorityTopic?.documentId).toBe("d2");
    expect(brief.priorityTopic?.topicTitle).toBe("Root Locus");
    expect(brief.reviewQueue.dueNowCount).toBe(1);
    expect(brief.reviewQueue.upcomingCount).toBe(1);
    expect(brief.nextExam?.daysRemaining).toBe(8);
    expect(brief.overview.recallPct).toBe(50);
    expect(brief.overview.applicationPct).toBe(60);
    expect(brief.overview.studyStreak).toBe(4);
    expect(brief.overview.dailyGoalMinutes).toBe(35);
    expect(brief.overview.todayStudyMinutes).toBeGreaterThan(0);
    expect(brief.upNext?.whenLabel).toBe("In 2 days");
  });

  it("protects /learn route behind authentication", () => {
    expect(isProtectedPath("/learn")).toBe(true);
  });
});
