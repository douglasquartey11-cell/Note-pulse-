import { describe, expect, it } from "vitest";
import {
  buildSmartNotifications,
  buildStudyActivityHeatmap,
  evaluateMilestoneAchievements,
} from "@/lib/progress/analytics";
import { isProtectedPath } from "@/lib/auth/validation";

describe("Stage 4: Study Heatmap, Milestones & Smart Notifications", () => {
  it("builds a 91-day GitHub-style study activity heatmap with accurate intensity levels", () => {
    const now = new Date("2026-05-15T12:00:00Z");
    const reviewLogs = [
      ...Array.from({ length: 25 }, () => ({
        reviewed_at: "2026-05-15T09:00:00Z",
      })),
      ...Array.from({ length: 5 }, () => ({
        reviewed_at: "2026-05-14T18:00:00Z",
      })),
    ];

    const result = buildStudyActivityHeatmap({
      reviewLogs,
      quizAttempts: [
        { completed_at: "2026-05-15T10:00:00Z", total_questions: 20 },
      ],
      mockExams: [
        {
          completed_at: "2026-05-13T16:00:00Z",
          total_questions: 15,
          elapsed_seconds: 1200,
        },
      ],
      days: 91,
      now,
    });

    expect(result.days).toHaveLength(91);
    expect(result.activeDaysCount).toBe(3);

    const today = result.days[result.days.length - 1];
    expect(today.date).toBe("2026-05-15");
    expect(today.cardsReviewed).toBe(25);
    expect(today.quizQuestionsAnswered).toBe(20);
    expect(today.studySessions).toBe(2);
    expect(today.level).toBe(4); // 45 total actions

    const mockDay = result.days.find((d) => d.date === "2026-05-13");
    expect(mockDay?.mockExamQuestions).toBe(15);
    expect(mockDay?.estimatedMinutes).toBe(20);
  });

  it("evaluates professional milestone achievements from real stats", () => {
    const achievements = evaluateMilestoneAchievements({
      totalReviews: 120,
      masteredCards: 105,
      currentStreak: 7,
      completedMockExams: 1,
      bestQuizAccuracyPct: 92,
      bestCourseReadinessPct: 84,
      hasCompletedCourse: false,
    });

    const byKey = new Map(achievements.map((a) => [a.key, a]));
    expect(byKey.get("first_study_session")?.unlocked).toBe(true);
    expect(byKey.get("cards_100_reviewed")?.unlocked).toBe(true);
    expect(byKey.get("streak_7_days")?.unlocked).toBe(true);
    expect(byKey.get("cards_100_mastered")?.unlocked).toBe(true);
    expect(byKey.get("cards_500_mastered")?.unlocked).toBe(false);
    expect(byKey.get("first_mock_exam")?.unlocked).toBe(true);
    expect(byKey.get("quiz_90_accuracy")?.unlocked).toBe(true);
    expect(byKey.get("exam_ready")?.unlocked).toBe(true);
    expect(byKey.get("course_completed")?.unlocked).toBe(false);
  });

  it("generates preference-aware smart notifications without spam", () => {
    const now = new Date("2026-05-15T12:00:00Z");
    const items = buildSmartNotifications({
      dueCardsCount: 24,
      studiedToday: false,
      currentStreak: 5,
      courses: [
        { id: "c1", title: "Control Systems", exam_date: "2026-05-20" },
      ],
      recentQuizAttempts: [
        {
          course_id: "c1",
          score: 18,
          total_questions: 20,
          completed_at: "2026-05-14T15:00:00Z",
        },
        {
          course_id: "c1",
          score: 14,
          total_questions: 20,
          completed_at: "2026-05-10T15:00:00Z",
        },
      ],
      preferences: {
        due_cards: true,
        exam_reminders: true,
        streak_reminders: true,
        progress_updates: true,
      },
      now,
    });

    expect(items.some((n) => n.kind === "due_cards" && n.title.includes("24"))).toBe(true);
    expect(items.some((n) => n.kind === "exam_reminder" && n.title.includes("5 days"))).toBe(true);
    expect(items.some((n) => n.kind === "streak_reminder")).toBe(true);
    expect(items.some((n) => n.kind === "progress_update" && n.title.includes("20%"))).toBe(true);

    // Turning off preferences filters reminders cleanly
    const quiet = buildSmartNotifications({
      dueCardsCount: 24,
      studiedToday: false,
      currentStreak: 5,
      courses: [{ id: "c1", title: "Control Systems", exam_date: "2026-05-20" }],
      recentQuizAttempts: [],
      preferences: {
        due_cards: false,
        exam_reminders: false,
        streak_reminders: false,
        progress_updates: false,
      },
      now,
    });
    expect(quiet).toHaveLength(0);
  });

  it("protects /progress behind authentication middleware", () => {
    expect(isProtectedPath("/progress")).toBe(true);
  });
});
