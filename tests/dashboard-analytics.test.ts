import { describe, expect, it } from "vitest";
import {
  computeQuizAverage,
  computeStudyStreak,
  computeWeakestTopics,
  computeWeeklyReviewsChart,
  findNextExam,
  mapLectureStatus,
  summarizeDueQueue,
} from "@/lib/dashboard/analytics";
import {
  buildDailyStudyPlan,
  computeStudyRecommendation,
  computeTopicMasterySplit,
} from "@/lib/dashboard/coach";

const NOW = new Date("2026-05-06T15:00:00.000Z"); // Wednesday

describe("dashboard real-data analytics", () => {
  it("computes consecutive study streak across review and quiz timestamps", () => {
    expect(computeStudyStreak([], NOW)).toBe(0);

    // Studied Mon, Tue, Wed -> 3-day streak
    expect(
      computeStudyStreak(
        [
          "2026-05-06T09:00:00Z",
          "2026-05-06T14:00:00Z",
          "2026-05-05T18:00:00Z",
          "2026-05-04T11:00:00Z",
          "2026-05-01T10:00:00Z", // gap on May 2-3
        ],
        NOW
      )
    ).toBe(3);

    // Keeps streak alive when last activity was yesterday (Tue + Mon = 2)
    expect(
      computeStudyStreak(
        ["2026-05-05T18:00:00Z", "2026-05-04T10:00:00Z"],
        NOW
      )
    ).toBe(2);

    // Broken streak when last activity was 2+ days ago
    expect(computeStudyStreak(["2026-05-04T10:00:00Z"], NOW)).toBe(0);
  });

  it("computes quiz average percentage or null when none exist", () => {
    expect(computeQuizAverage([])).toBeNull();
    expect(
      computeQuizAverage([
        { score: 8, total_questions: 10 }, // 80%
        { score: 5, total_questions: 5 }, // 100%
      ])
    ).toBe(90);
  });

  it("finds the nearest upcoming exam and ignores past exams", () => {
    const next = findNextExam(
      [
        { id: "c1", title: "Past Course", exam_date: "2026-05-01" },
        { id: "c2", title: "Physics", exam_date: "2026-05-20" },
        { id: "c3", title: "Organic Chem", exam_date: "2026-05-10" },
        { id: "c4", title: "No Exam", exam_date: null },
      ],
      NOW
    );

    expect(next).toEqual({
      courseId: "c3",
      courseTitle: "Organic Chem",
      examDate: "2026-05-10",
      daysRemaining: 4,
    });
  });

  it("builds Mon-Sun weekly review chart highlighting today", () => {
    const bars = computeWeeklyReviewsChart(
      [
        "2026-05-04T08:00:00Z", // Mon
        "2026-05-06T09:00:00Z", // Wed (today)
        "2026-05-06T12:00:00Z", // Wed (today)
        "2026-04-28T10:00:00Z", // previous week -> ignored
      ],
      NOW
    );

    expect(bars).toHaveLength(7);
    expect(bars.map((b) => b.dayLabel)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
    expect(bars[0].count).toBe(1);
    expect(bars[2].count).toBe(2);
    expect(bars[2].isToday).toBe(true);
    expect(bars.filter((b) => b.isToday)).toHaveLength(1);
  });

  it("ranks weakest topics by combined flashcard recall and quiz accuracy", () => {
    const courses = [
      { id: "c1", title: "Anatomy", exam_date: null },
      { id: "c2", title: "Calculus", exam_date: null },
    ];

    const weakest = computeWeakestTopics({
      courses,
      reviewLogs: [
        { course_id: "c1", rating: 1, reviewed_at: NOW.toISOString() }, // miss
        { course_id: "c1", rating: 2, reviewed_at: NOW.toISOString() }, // miss
        { course_id: "c1", rating: 3, reviewed_at: NOW.toISOString() }, // hit
        { course_id: "c2", rating: 4, reviewed_at: NOW.toISOString() }, // hit
        { course_id: "c2", rating: 3, reviewed_at: NOW.toISOString() }, // hit
      ],
      quizAttempts: [
        {
          course_id: "c1",
          score: 1,
          total_questions: 5,
          completed_at: NOW.toISOString(),
        }, // total c1: 2/8 = 25%
      ],
    });

    expect(weakest).toEqual([
      {
        courseId: "c1",
        courseTitle: "Anatomy",
        percentCorrect: 25,
        totalChecks: 8,
      },
      {
        courseId: "c2",
        courseTitle: "Calculus",
        percentCorrect: 100,
        totalChecks: 2,
      },
    ]);
  });

  it("summarizes due queue and maps lecture statuses cleanly", () => {
    const summary = summarizeDueQueue(
      [
        { id: "1", course_id: "c1", state: 0 },
        { id: "2", course_id: "c1", state: 2 },
        { id: "3", course_id: "c2", state: 2 },
      ],
      [
        { id: "c1", title: "Biology", exam_date: "2026-05-10" },
        { id: "c2", title: "History", exam_date: null },
      ]
    );

    expect(summary.totalDue).toBe(3);
    expect(summary.estimatedMinutes).toBe(2);
    expect(summary.focusCourseLabel).toBe("Biology + 1 more course");

    expect(mapLectureStatus("ready", "completed")).toBe("Ready");
    expect(mapLectureStatus("uploaded", "generating")).toBe("Generating");
    expect(mapLectureStatus("processing", null)).toBe("Generating");
    expect(mapLectureStatus("failed", null)).toBe("Failed");
    expect(mapLectureStatus("uploaded", "failed")).toBe("Failed");
  });

  it("splits weak and strong topics and generates actionable 'What should I study?' recommendations", () => {
    const courses = [
      { id: "c1", title: "Control Systems", exam_date: "2026-04-23" },
      { id: "c2", title: "Circuit Analysis", exam_date: null },
    ];
    const split = computeTopicMasterySplit({
      courses,
      reviewLogs: [
        { course_id: "c1", rating: 1, reviewed_at: NOW.toISOString() },
        { course_id: "c1", rating: 2, reviewed_at: NOW.toISOString() },
        { course_id: "c1", rating: 3, reviewed_at: NOW.toISOString() },
        { course_id: "c2", rating: 4, reviewed_at: NOW.toISOString() },
        { course_id: "c2", rating: 3, reviewed_at: NOW.toISOString() },
      ],
      quizAttempts: [
        {
          course_id: "c1",
          score: 4,
          total_questions: 10,
          completed_at: NOW.toISOString(),
        },
      ],
      now: NOW,
    });

    expect(split.weakTopics).toHaveLength(1);
    expect(split.weakTopics[0].courseTitle).toBe("Control Systems");
    expect(split.strongTopics).toHaveLength(1);
    expect(split.strongTopics[0].courseTitle).toBe("Circuit Analysis");
    expect(split.overallMastery).toBe(47);

    const rec = computeStudyRecommendation({
      courses,
      dueCards: [{ id: "1", course_id: "c1", state: 2 }],
      weakTopics: split.weakTopics,
      nextExam: {
        courseId: "c1",
        courseTitle: "Control Systems",
        examDate: "2026-04-23",
        daysRemaining: 8,
      },
      totalCards: 25,
      hasQuizzes: true,
    });

    expect(rec.urgency).toBe("high");
    expect(rec.headline).toContain("Control Systems");
    expect(rec.reason).toContain("8 days");
    expect(rec.href).toContain("/study?courseId=c1");

    const plan = buildDailyStudyPlan({
      dueCardsCount: 24,
      weakTopics: split.weakTopics,
      focusCourseId: "c1",
      focusCourseLabel: "Control Systems",
      totalCards: 25,
      hasQuizzes: true,
    });
    expect(plan.reviewCardsCount).toBe(24);
    expect(plan.practiceQuestionsCount).toBe(15);
    expect(plan.estimatedMinutes).toBeGreaterThan(0);
  });
});
