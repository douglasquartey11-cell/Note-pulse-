"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileText,
  GraduationCap,
  Lightbulb,
  MessageSquareText,
  X,
  XCircle,
} from "lucide-react";
import type { TeachingMode } from "@/types/database";
import {
  EXPLANATION_LEVELS,
  type ExplanationLevel,
  type ExplainThisPayload,
} from "@/lib/tutor/modes";

interface ExplainThisDrawerProps {
  open: boolean;
  onClose: () => void;
  prompt: string;
  answer?: string;
  courseId?: string | null;
  courseTitle?: string;
  sourceLabel: string;
}

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

function levelToTeachingMode(level: ExplanationLevel): TeachingMode {
  switch (level) {
    case "simple":
    case "analogy":
      return "beginner";
    case "detailed":
    case "worked_example":
    case "mathematical":
      return "professor";
    case "test_me":
      return "socratic";
  }
}

export function ExplainThisDrawer({
  open,
  onClose,
  prompt,
  answer,
  courseId,
  courseTitle,
  sourceLabel,
}: ExplainThisDrawerProps) {
  const [level, setLevel] = useState<ExplanationLevel>("simple");
  const [cache, setCache] = useState<
    Partial<Record<ExplanationLevel, ExplainThisPayload>>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testMePick, setTestMePick] = useState<number | null>(null);

  // Reset cache whenever the underlying concept changes
  useEffect(() => {
    setCache({});
    setError(null);
    setTestMePick(null);
  }, [prompt, answer, sourceLabel]);

  const fetchExplanation = useCallback(
    async (targetLevel: ExplanationLevel) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/explain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            answer,
            courseTitle,
            sourceLabel,
            teachingMode: levelToTeachingMode(targetLevel),
            explanationLevel: targetLevel,
          }),
        });
        const data = (await res.json()) as {
          explanation?: ExplainThisPayload;
          error?: string;
        };
        if (!res.ok || !data.explanation) {
          throw new Error(
            data.error ?? "Could not generate an explanation right now."
          );
        }
        setCache((prev) => ({ ...prev, [targetLevel]: data.explanation! }));
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not generate an explanation right now."
        );
      } finally {
        setLoading(false);
      }
    },
    [prompt, answer, courseTitle, sourceLabel]
  );

  useEffect(() => {
    if (!open) return;
    if (!cache[level]) {
      void fetchExplanation(level);
    }
  }, [open, level, cache, fetchExplanation]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeExplanation = cache[level];
  const tutorHref = courseId
    ? `/tutor?courseId=${encodeURIComponent(courseId)}&prompt=${encodeURIComponent(
        `Help me understand this concept: ${prompt.slice(0, 220)}`
      )}`
    : `/tutor?prompt=${encodeURIComponent(
        `Help me understand this concept: ${prompt.slice(0, 220)}`
      )}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-[#050026]/55 backdrop-blur-xs sm:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-labelledby="explain-this-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-border bg-surface shadow-2xl sm:max-h-none sm:max-w-lg sm:rounded-none sm:border-l sm:border-t-0">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
              Explain this
            </div>
            <h2
              id="explain-this-title"
              className="mt-1 line-clamp-2 text-base font-bold text-ink"
            >
              {prompt}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close explanation"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-muted text-ink-muted transition hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 6 Explanation Levels Switcher */}
        <div className="border-b border-border bg-surface-muted/40 px-5 py-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Explanation level
          </p>
          <div
            className="flex flex-wrap gap-1.5"
            role="radiogroup"
            aria-label="Explanation level"
          >
            {EXPLANATION_LEVELS.map((lvl) => {
              const active = lvl.value === level;
              return (
                <button
                  key={lvl.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setLevel(lvl.value);
                    setTestMePick(null);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface text-ink hover:border-primary/40"
                  }`}
                >
                  {lvl.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {loading && !activeExplanation ? (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <div className="h-3 w-24 animate-pulse rounded bg-surface-muted" />
                <div className="h-16 w-full animate-pulse rounded-xl bg-surface-muted" />
              </div>
              <div className="space-y-2">
                <div className="h-3 w-28 animate-pulse rounded bg-surface-muted" />
                <div className="h-14 w-full animate-pulse rounded-xl bg-surface-muted" />
              </div>
              <div className="space-y-2">
                <div className="h-3 w-20 animate-pulse rounded bg-surface-muted" />
                <div className="h-16 w-full animate-pulse rounded-xl bg-surface-muted" />
              </div>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Couldn&apos;t load explanation</p>
                  <p className="mt-1 text-xs">{error}</p>
                  <button
                    type="button"
                    onClick={() => void fetchExplanation(level)}
                    className="mt-3 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    Try again
                  </button>
                </div>
              </div>
            </div>
          ) : activeExplanation ? (
            <>
              <section className="rounded-xl border border-border bg-surface-muted/40 p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  {EXPLANATION_LEVELS.find((l) => l.value === level)?.label ??
                    "Concept"}
                </h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {activeExplanation.concept}
                </p>
              </section>

              {/* Interactive Test-Me Self Check */}
              {activeExplanation.check_question && (
                <section className="rounded-xl border border-primary/35 bg-primary/5 p-4 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary">
                    Quick Self-Check
                  </h3>
                  <p className="text-sm font-semibold text-ink">
                    {activeExplanation.check_question.question}
                  </p>
                  <div className="space-y-1.5">
                    {activeExplanation.check_question.options.map((opt, idx) => {
                      const answered = testMePick !== null;
                      const isPicked = testMePick === idx;
                      const isRight =
                        idx === activeExplanation.check_question!.correct_index;
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={answered}
                          onClick={() => setTestMePick(idx)}
                          className={`flex w-full items-start gap-2 rounded-lg border p-2.5 text-left text-xs font-medium transition ${
                            !answered
                              ? "border-border bg-surface hover:border-primary"
                              : isRight
                                ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                                : isPicked
                                  ? "border-rose-400 bg-rose-50 text-rose-950"
                                  : "border-border bg-surface opacity-60"
                          }`}
                        >
                          <span className="font-bold">{OPTION_LETTERS[idx]}.</span>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                  {testMePick !== null && (
                    <p className="flex items-start gap-1.5 text-xs text-ink">
                      {testMePick ===
                      activeExplanation.check_question.correct_index ? (
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
                          aria-hidden="true"
                        />
                      )}
                      <span>{activeExplanation.check_question.explanation}</span>
                    </p>
                  )}
                </section>
              )}

              <section className="rounded-xl border border-border bg-surface p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Why it matters
                </h3>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {activeExplanation.why_it_matters}
                </p>
              </section>

              <section className="rounded-xl border border-border bg-surface p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {level === "analogy"
                    ? "Analogy Walkthrough"
                    : level === "mathematical"
                      ? "Mathematical Step-by-Step"
                      : "Worked Example"}
                </h3>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {activeExplanation.example}
                </p>
              </section>

              <section className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                  <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                  Remember
                </h3>
                <p className="mt-1.5 text-sm font-medium leading-relaxed text-ink">
                  {activeExplanation.remember}
                </p>
              </section>

              <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-muted/50 px-3 py-2 text-xs text-ink-muted">
                <FileText className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate font-medium">
                  Source: {activeExplanation.source || sourceLabel}
                </span>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3.5">
          <Link
            href={tutorHref}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
          >
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
            Ask Socratic Tutor
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary !h-9 px-4 text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
