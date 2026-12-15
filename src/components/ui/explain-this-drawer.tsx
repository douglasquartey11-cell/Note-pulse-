"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  FileText,
  GraduationCap,
  Lightbulb,
  MessageSquareText,
  X,
} from "lucide-react";
import type { TeachingMode } from "@/types/database";
import { TEACHING_MODES, type ExplainThisPayload } from "@/lib/tutor/modes";

interface ExplainThisDrawerProps {
  open: boolean;
  onClose: () => void;
  prompt: string;
  answer?: string;
  courseId?: string | null;
  courseTitle?: string;
  sourceLabel: string;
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
  const [mode, setMode] = useState<TeachingMode>("beginner");
  const [cache, setCache] = useState<Partial<Record<TeachingMode, ExplainThisPayload>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset cache whenever the underlying concept changes
  useEffect(() => {
    setCache({});
    setError(null);
  }, [prompt, answer, sourceLabel]);

  const fetchExplanation = useCallback(
    async (targetMode: TeachingMode) => {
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
            teachingMode: targetMode,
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
        setCache((prev) => ({ ...prev, [targetMode]: data.explanation! }));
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
    if (!cache[mode]) {
      void fetchExplanation(mode);
    }
  }, [open, mode, cache, fetchExplanation]);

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

  const activeExplanation = cache[mode];
  const tutorHref = courseId
    ? `/tutor?courseId=${encodeURIComponent(courseId)}&prompt=${encodeURIComponent(
        `Explain this concept further: ${prompt.slice(0, 220)}`
      )}`
    : `/tutor?prompt=${encodeURIComponent(
        `Explain this concept further: ${prompt.slice(0, 220)}`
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

        {/* Teaching Mode Switcher */}
        <div className="border-b border-border bg-surface-muted/40 px-5 py-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Teaching style
          </p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Explanation teaching mode">
            {TEACHING_MODES.map((m) => {
              const active = m.value === mode;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMode(m.value)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-primary bg-primary text-white"
                      : "border-border bg-surface text-ink hover:border-primary/40"
                  }`}
                >
                  {m.shortLabel}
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
                    onClick={() => void fetchExplanation(mode)}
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
                  Concept
                </h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {activeExplanation.concept}
                </p>
              </section>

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
                  Example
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
            Ask NotePulse Tutor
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
