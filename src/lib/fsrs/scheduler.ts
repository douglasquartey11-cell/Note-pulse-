import {
  createEmptyCard,
  fsrs,
  Rating,
  State,
  type Card,
  type Grade,
} from "ts-fsrs";
import { z } from "zod";
import type { Flashcard } from "@/types/database";

export type StudyRatingValue = 1 | 2 | 3 | 4;

export const reviewRequestSchema = z.object({
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
});

const scheduler = fsrs({
  enable_fuzz: false,
  enable_short_term: true,
});

const RATING_META: Array<{
  rating: StudyRatingValue;
  grade: Grade;
  label: "Again" | "Hard" | "Good" | "Easy";
  keyHint: "1" | "2" | "3" | "4";
}> = [
  { rating: 1, grade: Rating.Again, label: "Again", keyHint: "1" },
  { rating: 2, grade: Rating.Hard, label: "Hard", keyHint: "2" },
  { rating: 3, grade: Rating.Good, label: "Good", keyHint: "3" },
  { rating: 4, grade: Rating.Easy, label: "Easy", keyHint: "4" },
];

export type FsrsCardSnapshot = Pick<
  Flashcard,
  | "due_at"
  | "stability"
  | "difficulty"
  | "elapsed_days"
  | "scheduled_days"
  | "learning_steps"
  | "reps"
  | "lapses"
  | "state"
  | "last_review_at"
>;

export function flashcardToFsrsCard(card: FsrsCardSnapshot): Card {
  if (card.reps === 0 && card.state === 0 && !card.last_review_at) {
    return createEmptyCard(new Date(card.due_at));
  }

  return {
    due: new Date(card.due_at),
    stability: Number(card.stability) || 0,
    difficulty: Number(card.difficulty) || 0,
    elapsed_days: Number(card.elapsed_days) || 0,
    scheduled_days: Number(card.scheduled_days) || 0,
    learning_steps: Number(card.learning_steps) || 0,
    reps: Number(card.reps) || 0,
    lapses: Number(card.lapses) || 0,
    state: (card.state as State) ?? State.New,
    last_review: card.last_review_at ? new Date(card.last_review_at) : undefined,
  };
}

export function formatIntervalLabel(fromDate: Date, toDate: Date): string {
  const diffMs = Math.max(0, toDate.getTime() - fromDate.getTime());
  const minutes = Math.round(diffMs / 60_000);

  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.round(diffMs / 3_600_000);
  if (hours < 24) return hours === 1 ? "1 hr" : `${hours} hrs`;

  const days = Math.round(diffMs / 86_400_000);
  if (days < 30) return days === 1 ? "1 day" : `${days} days`;

  const months = Math.round(days / 30);
  if (months < 12) return months === 1 ? "1 mo" : `${months} mos`;

  const years = (days / 365).toFixed(1).replace(/\.0$/, "");
  return years === "1" ? "1 yr" : `${years} yrs`;
}

export interface RatingPreview {
  rating: StudyRatingValue;
  label: "Again" | "Hard" | "Good" | "Easy";
  keyHint: "1" | "2" | "3" | "4";
  intervalLabel: string;
  nextDueAt: string;
}

export function getRatingPreviews(
  card: FsrsCardSnapshot,
  now: Date = new Date()
): RatingPreview[] {
  const fsrsCard = flashcardToFsrsCard(card);
  const outcomes = scheduler.repeat(fsrsCard, now);

  return RATING_META.map(({ rating, grade, label, keyHint }) => {
    const item = outcomes[grade];
    return {
      rating,
      label,
      keyHint,
      intervalLabel: formatIntervalLabel(now, item.card.due),
      nextDueAt: item.card.due.toISOString(),
    };
  });
}

export interface AppliedFsrsReview {
  cardPatch: {
    due_at: string;
    stability: number;
    difficulty: number;
    elapsed_days: number;
    scheduled_days: number;
    learning_steps: number;
    reps: number;
    lapses: number;
    state: 0 | 1 | 2 | 3;
    last_review_at: string;
  };
  reviewLog: {
    rating: StudyRatingValue;
    state: 0 | 1 | 2 | 3;
    due_at: string;
    stability: number;
    difficulty: number;
    elapsed_days: number;
    scheduled_days: number;
    reviewed_at: string;
  };
  nextDueAt: string;
  intervalLabel: string;
  requeueInSession: boolean;
}

export function applyFsrsReview(
  card: FsrsCardSnapshot,
  rating: StudyRatingValue,
  now: Date = new Date()
): AppliedFsrsReview {
  const fsrsCard = flashcardToFsrsCard(card);
  const grade = rating as Grade;
  const result = scheduler.next(fsrsCard, now, grade);

  const nextCard = result.card;
  const log = result.log;

  const nextDueIso = nextCard.due.toISOString();
  const reviewedAtIso = log.review.toISOString();
  const msUntilDue = nextCard.due.getTime() - now.getTime();

  return {
    cardPatch: {
      due_at: nextDueIso,
      stability: nextCard.stability,
      difficulty: nextCard.difficulty,
      elapsed_days: nextCard.elapsed_days,
      scheduled_days: nextCard.scheduled_days,
      learning_steps: nextCard.learning_steps,
      reps: nextCard.reps,
      lapses: nextCard.lapses,
      state: nextCard.state as 0 | 1 | 2 | 3,
      last_review_at: reviewedAtIso,
    },
    reviewLog: {
      rating,
      state: log.state as 0 | 1 | 2 | 3,
      due_at: log.due.toISOString(),
      stability: log.stability,
      difficulty: log.difficulty,
      elapsed_days: log.elapsed_days,
      scheduled_days: log.scheduled_days,
      reviewed_at: reviewedAtIso,
    },
    nextDueAt: nextDueIso,
    intervalLabel: formatIntervalLabel(now, nextCard.due),
    requeueInSession: msUntilDue <= 20 * 60 * 1000,
  };
}

/**
 * Orders due study cards cleanly:
 * 1. Learning / Relearning cards (state 1 or 3), earliest due first
 * 2. Due Review cards (state 2), earliest due first
 * 3. New cards (state 0), ordered by source_page then created_at
 */
export function sortStudyQueue<
  T extends Pick<Flashcard, "state" | "due_at" | "source_page" | "created_at">
>(cards: T[]): T[] {
  const bucket = (state: number): number => {
    if (state === 1 || state === 3) return 0;
    if (state === 2) return 1;
    return 2;
  };

  return [...cards].sort((a, b) => {
    const ba = bucket(a.state);
    const bb = bucket(b.state);
    if (ba !== bb) return ba - bb;

    if (ba === 2) {
      if (a.source_page !== b.source_page) {
        return a.source_page - b.source_page;
      }
      return a.created_at.localeCompare(b.created_at);
    }

    return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
  });
}
