import { describe, expect, it } from "vitest";
import {
  buildWeeklySchedule,
  computeExamUrgency,
  schedulePreferencesSchema,
  type ScheduleCardInput,
  type ScheduleCourseInput,
} from "@/lib/schedule/builder";

const START_DATE = new Date("2026-05-04T00:00:00.000Z"); // Monday

const COURSES: ScheduleCourseInput[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Biochemistry",
    examDate: "2026-05-07", // 3 days away -> urgent!
    color: "indigo",
    hasQuiz: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    title: "Art History",
    examDate: null, // No exam date -> steady baseline
    color: "amber",
    hasQuiz: false,
  },
];

describe("deterministic weekly revision schedule builder", () => {
  it("prioritizes imminent exam courses ahead of courses without exam dates", () => {
    const cards: ScheduleCardInput[] = [
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `art-${i}`,
        courseId: COURSES[1].id,
        state: 2 as const,
        dueAt: "2026-05-04T00:00:00.000Z",
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        id: `bio-${i}`,
        courseId: COURSES[0].id,
        state: 2 as const,
        dueAt: "2026-05-04T00:00:00.000Z",
      })),
    ];

    const schedule = buildWeeklySchedule({
      startDate: START_DATE,
      availability: {
        mon: 30,
        tue: 30,
        wed: 30,
        thu: 30,
        fri: 30,
        sat: 0,
        sun: 0,
      },
      courses: COURSES,
      cards,
    });

    expect(schedule.days).toHaveLength(7);
    expect(schedule.days[0].blocks[0].courseId).toBe(COURSES[0].id);
    expect(schedule.days[0].blocks[0].blockType).toBe("review_cards");
    // Saturday & Sunday have 0 available minutes -> 0 blocks
    expect(schedule.days[5].blocks).toHaveLength(0);
    expect(schedule.days[6].blocks).toHaveLength(0);
  });

  it("never exceeds daily available minutes and flags weekly overload clearly", () => {
    // 200 due review cards = 100 minutes needed, but only 20 minutes available all week
    const cards: ScheduleCardInput[] = Array.from({ length: 200 }, (_, i) => ({
      id: `c-${i}`,
      courseId: COURSES[0].id,
      state: 2 as const,
      dueAt: "2026-05-04T00:00:00.000Z",
    }));

    const schedule = buildWeeklySchedule({
      startDate: START_DATE,
      availability: {
        mon: 10,
        tue: 10,
        wed: 0,
        thu: 0,
        fri: 0,
        sat: 0,
        sun: 0,
      },
      courses: [COURSES[0]],
      cards,
    });

    for (const day of schedule.days) {
      expect(day.plannedMinutes).toBeLessThanOrEqual(day.availableMinutes);
    }

    expect(schedule.summary.overloaded).toBe(true);
    expect(schedule.summary.unscheduledReviewCards).toBeGreaterThan(0);
    expect(schedule.summary.overloadWarning).toContain("could not fit");
  });

  it("schedules new cards and practice quizzes when time permits and preserves completion state", () => {
    const cards: ScheduleCardInput[] = Array.from({ length: 12 }, (_, i) => ({
      id: `new-${i}`,
      courseId: COURSES[0].id,
      state: 0 as const,
      dueAt: "2026-05-04T00:00:00.000Z",
    }));

    const input = {
      startDate: START_DATE,
      availability: {
        mon: 45,
        tue: 45,
        wed: 45,
        thu: 45,
        fri: 45,
        sat: 45,
        sun: 45,
      },
      dailyNewCardLimit: 10,
      courses: [COURSES[0]],
      cards,
      completions: [
        {
          courseId: COURSES[0].id,
          scheduledDate: "2026-05-04",
          blockType: "new_cards" as const,
        },
      ],
    };

    const run1 = buildWeeklySchedule(input);
    const run2 = buildWeeklySchedule(input);

    // Strictly deterministic
    expect(run1).toEqual(run2);
    expect(run1.summary.totalNewCards).toBe(12);
    expect(run1.summary.totalQuizBlocks).toBeGreaterThanOrEqual(1);
    const day0NewBlock = run1.days[0].blocks.find(
      (b) => b.blockType === "new_cards"
    );
    expect(day0NewBlock?.completed).toBe(true);
  });

  it("computes monotonically higher urgency weights for closer exams", () => {
    const soon = computeExamUrgency("2026-05-06", START_DATE);
    const mid = computeExamUrgency("2026-05-14", START_DATE);
    const none = computeExamUrgency(null, START_DATE);
    expect(soon.weight).toBeGreaterThan(mid.weight);
    expect(mid.weight).toBeGreaterThan(none.weight);
  });

  it("validates weekly availability preferences", () => {
    expect(
      schedulePreferencesSchema.safeParse({
        weeklyAvailabilityMinutes: {
          mon: 45,
          tue: 45,
          wed: 45,
          thu: 45,
          fri: 45,
          sat: 60,
          sun: 60,
        },
        dailyNewCardLimit: 20,
      }).success
    ).toBe(true);

    expect(
      schedulePreferencesSchema.safeParse({
        weeklyAvailabilityMinutes: {
          mon: -10,
          tue: 45,
          wed: 45,
          thu: 45,
          fri: 45,
          sat: 60,
          sun: 60,
        },
        dailyNewCardLimit: 20,
      }).success
    ).toBe(false);
  });
});
