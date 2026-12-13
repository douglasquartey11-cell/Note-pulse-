import { describe, expect, it } from "vitest";
import {
  applyFsrsReview,
  formatIntervalLabel,
  getRatingPreviews,
  reviewRequestSchema,
  sortStudyQueue,
  type FsrsCardSnapshot,
} from "@/lib/fsrs/scheduler";

const BASE_TIME = new Date("2026-05-01T12:00:00.000Z");

const NEW_CARD: FsrsCardSnapshot = {
  due_at: BASE_TIME.toISOString(),
  stability: 0,
  difficulty: 0,
  elapsed_days: 0,
  scheduled_days: 0,
  learning_steps: 0,
  reps: 0,
  lapses: 0,
  state: 0,
  last_review_at: null,
};

describe("ts-fsrs study scheduler", () => {
  it("computes 4 ordered rating previews (Again, Hard, Good, Easy)", () => {
    const previews = getRatingPreviews(NEW_CARD, BASE_TIME);
    expect(previews.map((p) => p.label)).toEqual([
      "Again",
      "Hard",
      "Good",
      "Easy",
    ]);

    const timestamps = previews.map((p) => new Date(p.nextDueAt).getTime());
    expect(timestamps[0]).toBeLessThanOrEqual(timestamps[1]);
    expect(timestamps[1]).toBeLessThanOrEqual(timestamps[2]);
    expect(timestamps[2]).toBeLessThan(timestamps[3]);
  });

  it("requeues short-term Again ratings inside the session and graduates Easy ratings", () => {
    const again = applyFsrsReview(NEW_CARD, 1, BASE_TIME);
    expect(again.requeueInSession).toBe(true);
    expect(again.cardPatch.reps).toBe(1);
    expect(again.cardPatch.state).toBe(1); // Learning
    expect(again.reviewLog.rating).toBe(1);

    const easy = applyFsrsReview(NEW_CARD, 4, BASE_TIME);
    expect(easy.requeueInSession).toBe(false);
    expect(easy.cardPatch.reps).toBe(1);
    expect(easy.cardPatch.state).toBe(2); // Review
    expect(easy.cardPatch.stability).toBeGreaterThan(0);
    expect(easy.cardPatch.scheduled_days).toBeGreaterThanOrEqual(1);
  });

  it("increments lapses when a Review card is rated Again", () => {
    const first = applyFsrsReview(NEW_CARD, 4, BASE_TIME);
    const later = new Date(first.cardPatch.due_at);
    const lapsed = applyFsrsReview(first.cardPatch, 1, later);

    expect(lapsed.cardPatch.lapses).toBe(1);
    expect(lapsed.cardPatch.state).toBe(3); // Relearning
    expect(lapsed.requeueInSession).toBe(true);
  });

  it("sorts study queue: Learning/Relearning -> Due Review -> New by source_page", () => {
    const sorted = sortStudyQueue([
      {
        id: "new-p10",
        state: 0,
        due_at: "2026-05-01T10:00:00Z",
        source_page: 10,
        created_at: "2026-05-01T08:00:00Z",
      },
      {
        id: "review-newer",
        state: 2,
        due_at: "2026-05-01T11:00:00Z",
        source_page: 3,
        created_at: "2026-04-20T08:00:00Z",
      },
      {
        id: "learning-1",
        state: 1,
        due_at: "2026-05-01T11:55:00Z",
        source_page: 7,
        created_at: "2026-05-01T09:00:00Z",
      },
      {
        id: "new-p2",
        state: 0,
        due_at: "2026-05-01T10:00:00Z",
        source_page: 2,
        created_at: "2026-05-01T08:00:00Z",
      },
      {
        id: "review-older",
        state: 2,
        due_at: "2026-04-29T09:00:00Z",
        source_page: 5,
        created_at: "2026-04-15T08:00:00Z",
      },
    ]);

    expect(sorted.map((c) => c.id)).toEqual([
      "learning-1",
      "review-older",
      "review-newer",
      "new-p2",
      "new-p10",
    ]);
  });

  it("formats interval labels cleanly across units", () => {
    const start = new Date("2026-05-01T00:00:00Z");
    expect(formatIntervalLabel(start, new Date(start.getTime() + 10 * 60_000))).toBe(
      "10 min"
    );
    expect(
      formatIntervalLabel(start, new Date(start.getTime() + 3 * 3_600_000))
    ).toBe("3 hrs");
    expect(
      formatIntervalLabel(start, new Date(start.getTime() + 5 * 86_400_000))
    ).toBe("5 days");
    expect(
      formatIntervalLabel(start, new Date(start.getTime() + 60 * 86_400_000))
    ).toBe("2 mos");
  });

  it("validates rating input strictly to 1..4", () => {
    expect(reviewRequestSchema.safeParse({ rating: 1 }).success).toBe(true);
    expect(reviewRequestSchema.safeParse({ rating: 4 }).success).toBe(true);
    expect(reviewRequestSchema.safeParse({ rating: 0 }).success).toBe(false);
    expect(reviewRequestSchema.safeParse({ rating: 5 }).success).toBe(false);
  });
});
