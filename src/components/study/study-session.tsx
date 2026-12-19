"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  ImageDown,
  Keyboard,
  Layers,
  Lightbulb,
  Loader2,
  MessageSquareText,
  RotateCcw,
} from "lucide-react";
import type { Flashcard } from "@/types/database";
import {
  getRatingPreviews,
  type StudyRatingValue,
} from "@/lib/fsrs/scheduler";
import { CARD_STATE_LABELS } from "@/lib/flashcards/validation";
import { downloadFlashcardAsPng } from "@/lib/flashcards/export-image";
import { ExplainThisDrawer } from "@/components/ui/explain-this-drawer";
import { SourceViewerModal } from "@/components/ui/source-viewer-modal";

function inferFlashcardMode(card: StudyCardItem): "RECALL" | "EXPLAIN" | "APPLY" | "COMPARE" {
  if (card.card_mode) {
    return card.card_mode.toUpperCase() as "RECALL" | "EXPLAIN" | "APPLY" | "COMPARE";
  }
  const q = card.front.toLowerCase();
  if (/\b(compare|contrast|difference|versus|vs\.?|which.*faster|better)\b/.test(q)) {
    return "COMPARE";
  }
  if (/\b(calculate|compute|find the value|solve|derive|if .* then|what happens when)\b/.test(q)) {
    return "APPLY";
  }
  if (/\b(explain|why does|how does|describe how|justify)\b/.test(q)) {
    return "EXPLAIN";
  }
  return "RECALL";
}

export interface StudyCardItem extends Flashcard {
  courseTitle: string;
  documentName: string | null;
}

interface CourseOption {
  id: string;
  title: string;
  dueCount: number;
}

interface StudySessionProps {
  initialQueue: StudyCardItem[];
  courses: CourseOption[];
  activeCourseId: string | null;
  activeMode?: "all" | "10min" | "weak";
  queueSummary?: { dueNow: number; dueToday: number; upcoming: number };
  totalCardCount: number;
  nextUpcomingDueAt: string | null;
}

const RATING_BUTTON_STYLES: Record<
  StudyRatingValue,
  { container: string; keyBg: string }
> = {
  1: {
    container:
      "border-red-300 bg-red-50 text-red-800 hover:brightness-95 focus-visible:outline-red-600",
    keyBg: "bg-red-200/60 text-red-900",
  },
  2: {
    container:
      "border-[#c4d0ee] bg-[#edf1fb] text-[#070141] hover:bg-[#0a6de4]/15 focus-visible:outline-[#1259cd]",
    keyBg: "bg-[#1259cd]/12 text-[#070141]",
  },
  3: {
    container:
      "border-[#1259cd] bg-[#1259cd] text-white hover:bg-[#070141] focus-visible:outline-[#0a6de4]",
    keyBg: "bg-white/20 text-white",
  },
  4: {
    container:
      "border-[#0a6de4] bg-[#0a6de4] text-white hover:bg-[#1259cd] focus-visible:outline-[#7cc0ff]",
    keyBg: "bg-white/20 text-white",
  },
};

export function StudySession({
  initialQueue,
  courses,
  activeCourseId,
  activeMode = "all",
  queueSummary,
  totalCardCount,
  nextUpcomingDueAt,
}: StudySessionProps) {
  const router = useRouter();
  const [queue, setQueue] = useState<StudyCardItem[]>(initialQueue);
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState<StudyRatingValue | null>(null);
  const [exportingImage, setExportingImage] = useState(false);
  const [explainOpen, setExplainOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [stats, setStats] = useState({
    totalReviewed: 0,
    again: 0,
    hard: 0,
    good: 0,
    easy: 0,
  });

  // Live session timer while cards remain in the active queue
  useEffect(() => {
    if (queue.length === 0) return;
    const id = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [queue.length]);

  const formattedTimer = `${Math.floor(elapsedSeconds / 60)}:${String(
    elapsedSeconds % 60
  ).padStart(2, "0")}`;

  // Reset queue when course filter changes
  useEffect(() => {
    setQueue(initialQueue);
    setRevealed(false);
    setSubmitting(null);
    setError(null);
    setLastFeedback(null);
    setStats({ totalReviewed: 0, again: 0, hard: 0, good: 0, easy: 0 });
  }, [initialQueue, activeCourseId]);

  const currentCard = queue[0] ?? null;

  const previews = useMemo(() => {
    if (!currentCard) return [];
    return getRatingPreviews(currentCard);
  }, [currentCard]);

  const handleRate = useCallback(
    async (rating: StudyRatingValue) => {
      if (!currentCard || !revealed || submitting !== null) return;

      setSubmitting(rating);
      setError(null);

      try {
        const res = await fetch(`/api/cards/${currentCard.id}/review`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rating }),
        });

        const json = (await res.json()) as {
          card?: Flashcard;
          intervalLabel?: string;
          requeueInSession?: boolean;
          error?: string;
        };

        if (!res.ok || !json.card) {
          throw new Error(json.error || "Could not record rating.");
        }

        const updatedItem: StudyCardItem = {
          ...currentCard,
          ...json.card,
        };

        setStats((prev) => ({
          totalReviewed: prev.totalReviewed + 1,
          again: prev.again + (rating === 1 ? 1 : 0),
          hard: prev.hard + (rating === 2 ? 1 : 0),
          good: prev.good + (rating === 3 ? 1 : 0),
          easy: prev.easy + (rating === 4 ? 1 : 0),
        }));

        if (json.requeueInSession) {
          setLastFeedback(
            `Scheduled in ${json.intervalLabel ?? "soon"} — queued again at the end of this session.`
          );
          setQueue((prev) => [...prev.slice(1), updatedItem]);
        } else {
          setLastFeedback(
            `Card scheduled for review in ${json.intervalLabel ?? "later"}.`
          );
          setQueue((prev) => prev.slice(1));
        }

        setRevealed(false);
        setExplainOpen(false);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to save your review."
        );
      } finally {
        setSubmitting(null);
      }
    },
    [currentCard, revealed, submitting]
  );

  // Keyboard shortcuts: Space/Enter reveals; 1-4 rates once revealed
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!currentCard || submitting !== null || explainOpen || sourceOpen) return;

      if (!revealed && (e.code === "Space" || e.key === "Enter")) {
        e.preventDefault();
        setRevealed(true);
        return;
      }

      if (revealed) {
        if (e.key === "1") {
          e.preventDefault();
          void handleRate(1);
        } else if (e.key === "2") {
          e.preventDefault();
          void handleRate(2);
        } else if (e.key === "3") {
          e.preventDefault();
          void handleRate(3);
        } else if (e.key === "4") {
          e.preventDefault();
          void handleRate(4);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentCard, revealed, submitting, handleRate, explainOpen, sourceOpen]);

  const initialTotal = initialQueue.length;
  const remainingCount = queue.length;
  const progressPct =
    initialTotal > 0
      ? Math.min(
          100,
          Math.round(((initialTotal - remainingCount) / initialTotal) * 100)
        )
      : 100;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h1">Smart Spaced Review</h1>
          <p className="type-body mt-1 text-[#46507a]">
            NotePulse schedules your reviews based on how well you remember each
            concept. <span className="font-medium text-[#1259cd]">Powered by FSRS.</span>
          </p>
        </div>

        <Link href="/flashcards" className="btn-secondary shrink-0">
          Manage flashcards
        </Link>
      </header>

      {/* Queue Overview Strip: DUE NOW / DUE TODAY / UPCOMING + Quick Modes */}
      {queueSummary && (
        <section
          aria-label="Spaced repetition queue summary"
          className="panel flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-[#e7ecf8] bg-[#f6f8fc] px-3.5 py-2.5">
              <p className="type-badge uppercase tracking-wider text-[#1259cd]">
                Due Now
              </p>
              <p className="type-h3 mt-0.5">{queueSummary.dueNow}</p>
            </div>
            <div className="rounded-lg border border-[#e7ecf8] bg-[#f6f8fc] px-3.5 py-2.5">
              <p className="type-badge uppercase tracking-wider text-[#46507a]">
                Due Today
              </p>
              <p className="type-h3 mt-0.5">{queueSummary.dueToday}</p>
            </div>
            <div className="rounded-lg border border-[#e7ecf8] bg-[#f6f8fc] px-3.5 py-2.5">
              <p className="type-badge uppercase tracking-wider text-[#46507a]">
                Upcoming
              </p>
              <p className="type-h3 mt-0.5">{queueSummary.upcoming}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "all", label: "Review All" },
                { id: "10min", label: "Review 10 min" },
                { id: "weak", label: "Review Weak Topics" },
              ] as const
            ).map((m) => {
              const href = activeCourseId
                ? `/study?courseId=${encodeURIComponent(activeCourseId)}&mode=${m.id}`
                : `/study?mode=${m.id}`;
              const isSelected = activeMode === m.id;
              return (
                <Link
                  key={m.id}
                  href={href}
                  className={`type-badge inline-flex h-10 items-center rounded-[8px] px-3.5 transition ${
                    isSelected
                      ? "bg-[#0a6de4] text-white"
                      : "border border-[#d8e0f5] bg-white text-[#070141] hover:bg-[#edf1fb]"
                  }`}
                >
                  {m.label}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Course filter tabs */}
      {courses.length > 0 && (
        <nav
          aria-label="Filter study queue by course"
          className="flex flex-wrap gap-2"
        >
          <Link
            href="/study"
            aria-current={activeCourseId === null ? "page" : undefined}
            className={`type-nav inline-flex h-11 items-center gap-2 rounded-[8px] px-4 transition ${
              activeCourseId === null
                ? "bg-[#1259cd] text-white"
                : "border border-[#d8e0f5] bg-white text-[#070141] hover:bg-[#edf1fb]"
            }`}
          >
            <span>All courses</span>
            <span
              className={`type-badge rounded-full px-2 py-0.5 ${
                activeCourseId === null
                  ? "bg-[#0a6de4] text-white"
                  : "bg-[#edf1fb] text-[#46507a]"
              }`}
            >
              {courses.reduce((s, c) => s + c.dueCount, 0)}
            </span>
          </Link>

          {courses.map((course) => {
            const selected = activeCourseId === course.id;
            return (
              <Link
                key={course.id}
                href={`/study?courseId=${course.id}`}
                aria-current={selected ? "page" : undefined}
                className={`type-nav inline-flex h-11 items-center gap-2 rounded-[8px] px-4 transition ${
                  selected
                    ? "bg-[#1259cd] text-white"
                    : "border border-[#d8e0f5] bg-white text-[#070141] hover:bg-[#edf1fb]"
                }`}
              >
                <span>{course.title}</span>
                <span
                  className={`type-badge rounded-full px-2 py-0.5 ${
                    selected
                      ? "bg-[#0a6de4] text-white"
                      : "bg-[#edf1fb] text-[#46507a]"
                  }`}
                >
                  {course.dueCount}
                </span>
              </Link>
            );
          })}
        </nav>
      )}

      {/* Session progress & feedback */}
      {initialTotal > 0 && (
        <div className="panel space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="type-badge text-[#070141]">
              {remainingCount} {remainingCount === 1 ? "card" : "cards"} remaining ·{" "}
              {stats.totalReviewed} reviewed this session
            </span>
            <span className="type-badge text-[#1259cd]">{progressPct}%</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#d8e0f5]">
            <div
              className="h-full rounded-full bg-[#1259cd] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {lastFeedback && (
            <p
              role="status"
              aria-live="polite"
              className="type-badge text-[#46507a]"
            >
              {lastFeedback}
            </p>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-start gap-2.5 rounded-[12px] border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Active Flashcard Stage */}
      {currentCard ? (
        <section
          aria-label="Active flashcard"
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchEnd={(e) => {
            const start = touchStartRef.current;
            touchStartRef.current = null;
            const t = e.changedTouches[0];
            if (!start || !t || submitting !== null) return;
            const dx = t.clientX - start.x;
            const dy = t.clientY - start.y;
            // Require deliberate horizontal swipe (not vertical scroll)
            if (revealed && Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.4) {
              if (dx < 0) void handleRate(1);
              else void handleRate(4);
            }
          }}
          className="panel mx-auto max-w-3xl space-y-6 p-5 sm:p-8"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e7ecf8] pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-badge rounded-full bg-[#1259cd] px-3 py-1 text-white">
                {currentCard.courseTitle}
              </span>
              <span className="type-badge inline-flex items-center gap-1 rounded-full bg-[#0a6de4] px-3 py-1 text-white">
                <FileText className="h-3 w-3" aria-hidden="true" />
                {currentCard.documentName && /\.pptx?$/i.test(currentCard.documentName)
                  ? `Slide ${currentCard.source_page}`
                  : `Page ${currentCard.source_page}`}
              </span>
              <span className="type-badge rounded-full bg-[#edf1fb] px-3 py-1 text-[#46507a]">
                {CARD_STATE_LABELS[currentCard.state] ?? "New"}
              </span>
              <span
                className="type-badge inline-flex items-center gap-1 rounded-full bg-[#edf1fb] px-2.5 py-1 font-mono text-[#070141]"
                aria-label={`Session time ${formattedTimer}`}
              >
                <Clock className="h-3 w-3 text-[#1259cd]" aria-hidden="true" />
                {formattedTimer}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {currentCard.documentName && (
                <span className="type-badge !font-normal text-[#46507a]">
                  {currentCard.documentName}
                </span>
              )}
              <button
                type="button"
                disabled={exportingImage}
                onClick={() => {
                  setExportingImage(true);
                  setError(null);
                  void downloadFlashcardAsPng(currentCard)
                    .catch((err) =>
                      setError(
                        err instanceof Error
                          ? err.message
                          : "Could not export flashcard image."
                      )
                    )
                    .finally(() => setExportingImage(false));
                }}
                aria-label="Export current flashcard as PNG image"
                title="Save flashcard as PNG"
                className="type-badge inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#c4d0ee] bg-white px-2.5 text-[#070141] transition hover:border-[#0a6de4] hover:text-[#0a6de4] focus-visible:outline-2 focus-visible:outline-[#0a6de4] disabled:opacity-50"
              >
                {exportingImage ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ImageDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">Save PNG</span>
              </button>
            </div>
          </div>

          {/* Front (Question) */}
          <div
            onClick={() => {
              if (!revealed) setRevealed(true);
            }}
            className={`min-h-[120px] py-2 ${!revealed ? "cursor-pointer" : ""}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="type-badge uppercase tracking-wider text-[#1259cd]">
                {inferFlashcardMode(currentCard)}
              </p>
              {currentCard.document_id && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSourceOpen(true);
                  }}
                  className="type-badge inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#d8e0f5] bg-white px-2.5 py-0.5 text-[#1259cd] hover:border-[#0a6de4]"
                >
                  View Source
                </button>
              )}
            </div>
            <h2 className="type-h2 mt-2">{currentCard.front}</h2>
            <p className="type-badge mt-3 !font-normal text-[#46507a]">
              {currentCard.state === 0
                ? "New card from your lecture notes — rating it schedules your first FSRS review."
                : currentCard.state === 2
                  ? "You're seeing this card today because it is due for review at the optimal retention window."
                  : "Learning phase — short spaced intervals strengthen active recall."}
            </p>
          </div>

          {/* Back (Answer) or Reveal CTA */}
          {!revealed ? (
            <div className="border-t border-[#e7ecf8] pt-6">
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="btn-primary w-full cursor-pointer"
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                Show answer
              </button>
              <p className="type-badge mt-3 flex flex-wrap items-center justify-center gap-1.5 text-center !font-normal text-[#46507a]">
                <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Press{" "}
                  <kbd className="rounded bg-[#edf1fb] px-1.5 py-0.5 font-semibold text-[#070141]">
                    Space
                  </kbd>{" "}
                  or tap card to flip · On mobile, swipe left (Again) or right (Easy) after revealing
                </span>
              </p>
            </div>
          ) : (
            <div className="space-y-6 border-t border-[#d8e0f5] pt-6">
              <div className="glass-inset rounded-[12px] p-5">
                <p className="type-badge uppercase tracking-wider text-[#1259cd]">
                  Answer
                </p>
                <p className="type-body mt-2 whitespace-pre-wrap text-[#070141]">
                  {currentCard.back}
                </p>

                {currentCard.source_excerpt && (
                  <blockquote className="type-badge mt-4 border-l-2 border-[#1259cd]/45 pl-3 !font-normal italic text-[#46507a]">
                    &ldquo;{currentCard.source_excerpt}&rdquo; — Page{" "}
                    {currentCard.source_page}
                  </blockquote>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#e7ecf8] pt-3">
                  <button
                    type="button"
                    onClick={() => setExplainOpen(true)}
                    className="type-badge inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-[#070141] transition hover:border-[#0a6de4] hover:text-[#0a6de4]"
                  >
                    <Lightbulb className="h-3.5 w-3.5 text-[#0a6de4]" aria-hidden="true" />
                    Explain this
                  </button>
                  <Link
                    href={`/tutor?courseId=${encodeURIComponent(
                      currentCard.course_id
                    )}&prompt=${encodeURIComponent(
                      `Help me understand: ${currentCard.front.slice(0, 180)}`
                    )}`}
                    className="type-badge inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-transparent px-2.5 text-[#1259cd] transition hover:bg-[#edf1fb]"
                  >
                    <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                    Ask AI Tutor
                  </Link>
                </div>
              </div>

              <div>
                <p className="type-badge mb-3 text-center text-[#46507a]">
                  How confident were you?
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {previews.map((item) => {
                    const style = RATING_BUTTON_STYLES[item.rating];
                    const isBusy = submitting === item.rating;
                    return (
                      <button
                        key={item.rating}
                        type="button"
                        disabled={submitting !== null}
                        onClick={() => void handleRate(item.rating)}
                        className={`flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-[8px] border px-3 py-2.5 text-center transition focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 ${style.container}`}
                      >
                        <span className="type-nav flex items-center gap-1.5 !font-semibold">
                          {isBusy ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <kbd
                              className={`type-badge rounded px-1.5 py-0.5 ${style.keyBg}`}
                            >
                              {item.keyHint}
                            </kbd>
                          )}
                          {item.label}
                        </span>
                        <span className="type-badge opacity-85">
                          {item.intervalLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      ) : stats.totalReviewed > 0 ? (
        /* Completed Session Summary */
        <section className="hero-card mx-auto max-w-2xl text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#0a6de4] text-white">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="type-h2 mt-4 !text-white">Session complete!</h2>
          <p className="type-body mt-2 text-[#d5e2ff]">
            You completed {stats.totalReviewed}{" "}
            {stats.totalReviewed === 1 ? "review" : "reviews"} and updated your
            spaced-repetition schedule.
          </p>

          <dl className="mt-6 grid grid-cols-4 gap-3 rounded-[10px] bg-[#070141]/60 p-4">
            <div>
              <dt className="type-badge text-[#7cc0ff]">Again</dt>
              <dd className="type-h3 mt-1 !text-white">{stats.again}</dd>
            </div>
            <div>
              <dt className="type-badge text-[#7cc0ff]">Hard</dt>
              <dd className="type-h3 mt-1 !text-white">{stats.hard}</dd>
            </div>
            <div>
              <dt className="type-badge text-[#7cc0ff]">Good</dt>
              <dd className="type-h3 mt-1 !text-white">{stats.good}</dd>
            </div>
            <div>
              <dt className="type-badge text-[#7cc0ff]">Easy</dt>
              <dd className="type-h3 mt-1 !text-white">{stats.easy}</dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href="/dashboard" className="btn-highlight">
              Back to Today&apos;s revision
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => router.refresh()}
              className="type-nav inline-flex h-11 items-center gap-2 rounded-[8px] border border-white/25 px-4 text-white hover:bg-[#070141]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Check for new due cards
            </button>
          </div>
        </section>
      ) : totalCardCount === 0 ? (
        /* Empty state: no flashcards exist yet */
        <section className="panel mx-auto max-w-2xl border-dashed border-[#1259cd]/45 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#0a6de4]/15 text-[#070141]">
            <Layers className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="type-h2 mt-4">No flashcards ready to study</h2>
          <p className="type-body mx-auto mt-2 max-w-md text-[#46507a]">
            Upload your first lecture PDF inside a course and generate flashcards to
            start spaced-repetition study sessions.
          </p>
          <div className="mt-6 flex justify-center">
            <Link href="/courses" className="btn-primary">
              Go to Courses
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </section>
      ) : (
        /* Empty state: all caught up for now */
        <section className="panel mx-auto max-w-2xl py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#0a6de4]/15 text-[#1259cd]">
            <Clock className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="type-h2 mt-4">You&apos;re all caught up!</h2>
          <p className="type-body mx-auto mt-2 max-w-md text-[#46507a]">
            No flashcards are due right now
            {activeCourseId ? " in this course" : ""}.
            {nextUpcomingDueAt && (
              <>
                {" "}
                Next review is scheduled for{" "}
                <strong className="font-semibold text-[#070141]">
                  {new Date(nextUpcomingDueAt).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </strong>
                .
              </>
            )}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href="/flashcards" className="btn-secondary">
              Browse all cards ({totalCardCount})
            </Link>
            <Link href="/courses" className="btn-primary">
              Upload more notes
            </Link>
          </div>
        </section>
      )}

      {currentCard && (
        <ExplainThisDrawer
          open={explainOpen}
          onClose={() => setExplainOpen(false)}
          prompt={currentCard.front}
          answer={currentCard.back}
          courseId={currentCard.course_id}
          courseTitle={currentCard.courseTitle}
          sourceLabel={`${currentCard.documentName ?? currentCard.courseTitle} — ${
            currentCard.documentName && /\.pptx?$/i.test(currentCard.documentName)
              ? "Slide"
              : "Page"
          } ${currentCard.source_page}`}
        />
      )}

      {currentCard && currentCard.document_id && (
        <SourceViewerModal
          open={sourceOpen}
          onClose={() => setSourceOpen(false)}
          documentId={currentCard.document_id}
          pageNumber={currentCard.source_page}
        />
      )}
    </div>
  );
}
