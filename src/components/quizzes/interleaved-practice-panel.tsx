"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Shuffle,
  XCircle,
} from "lucide-react";
import type { InterleavedPracticeQuestion } from "@/app/api/interleaved/route";
import { WrongAnswerCoach } from "@/components/quizzes/wrong-answer-coach";

interface InterleavedPracticePanelProps {
  courses: Array<{ id: string; title: string }>;
}

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

export function InterleavedPracticePanel({
  courses,
}: InterleavedPracticePanelProps) {
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [loadingMode, setLoadingMode] = useState<
    "interleaved" | "visual_diagrams" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [sessionMode, setSessionMode] = useState<
    "interleaved" | "visual_diagrams" | null
  >(null);
  const [courseTitle, setCourseTitle] = useState("");
  const [questions, setQuestions] = useState<InterleavedPracticeQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [picks, setPicks] = useState<Record<string, number>>({});

  if (courses.length === 0) return null;

  async function launch(mode: "interleaved" | "visual_diagrams") {
    if (!courseId || loadingMode) return;
    setLoadingMode(mode);
    setError(null);
    setQuestions([]);
    setPicks({});
    setCurrentIdx(0);

    try {
      const res = await fetch("/api/interleaved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId, mode, count: 8 }),
      });
      const data = (await res.json()) as {
        questions?: InterleavedPracticeQuestion[];
        courseTitle?: string;
        error?: string;
      };
      if (!res.ok || !data.questions || data.questions.length === 0) {
        throw new Error(
          data.error ?? "Could not start practice session right now."
        );
      }
      setQuestions(data.questions);
      setCourseTitle(data.courseTitle ?? "");
      setSessionMode(mode);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not start practice session right now."
      );
    } finally {
      setLoadingMode(null);
    }
  }

  const activeQ = questions[currentIdx];
  const picked = activeQ ? picks[activeQ.id] : undefined;
  const answered = picked !== undefined;
  const correctCount = questions.filter(
    (q) => picks[q.id] === q.correct_index
  ).length;
  const answeredCount = Object.keys(picks).length;

  return (
    <section className="panel space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-ink">
            Interleaved &amp; Visual Diagram Practice
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Mix questions across multiple lectures to practice choosing the right method, or train directly on circuits, graphs, and diagrams extracted from your slides.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="interleaved-course" className="sr-only">
            Course for interleaved practice
          </label>
          <select
            id="interleaved-course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className="input-field !h-10 !w-auto min-w-[170px] text-xs"
            disabled={loadingMode !== null}
          >
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={loadingMode !== null}
            onClick={() => void launch("interleaved")}
            className="btn-primary !h-10 inline-flex items-center gap-1.5 px-3.5 text-xs"
          >
            {loadingMode === "interleaved" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Mixed Practice
          </button>

          <button
            type="button"
            disabled={loadingMode !== null}
            onClick={() => void launch("visual_diagrams")}
            className="btn-secondary !h-10 inline-flex items-center gap-1.5 px-3.5 text-xs"
          >
            {loadingMode === "visual_diagrams" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Diagram Questions
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {activeQ && (
        <div className="space-y-4 rounded-xl border border-border bg-surface-muted/35 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-primary">
              {sessionMode === "visual_diagrams"
                ? "Visual Diagram Question"
                : "Interleaved Question"}{" "}
              {currentIdx + 1} of {questions.length} · Topic: {activeQ.topic}
            </span>
            <span className="font-semibold text-ink-muted">
              Score: {correctCount}/{answeredCount} · Page/Slide{" "}
              {activeQ.source_page}
            </span>
          </div>

          {activeQ.diagramDataUrl && (
            <figure className="overflow-hidden rounded-xl border border-border bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeQ.diagramDataUrl}
                alt={activeQ.diagramCaption ?? `Slide ${activeQ.source_page} figure`}
                className="mx-auto max-h-64 w-auto object-contain"
              />
              {activeQ.diagramCaption && (
                <figcaption className="mt-2 text-center text-[11px] text-ink-muted">
                  {activeQ.diagramCaption}
                </figcaption>
              )}
            </figure>
          )}

          <p className="text-base font-bold text-ink">{activeQ.question}</p>

          <div className="grid gap-2 sm:grid-cols-2">
            {activeQ.options.map((opt, idx) => {
              const isPicked = picked === idx;
              const isRight = idx === activeQ.correct_index;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={answered}
                  onClick={() =>
                    setPicks((prev) => ({ ...prev, [activeQ.id]: idx }))
                  }
                  className={`flex items-start gap-2 rounded-lg border p-3 text-left text-xs font-medium transition ${
                    !answered
                      ? "cursor-pointer border-border bg-surface hover:border-primary"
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

          {answered && (
            <div className="rounded-lg border border-border bg-surface p-3 text-xs">
              <p className="flex items-center gap-1.5 font-bold">
                {picked === activeQ.correct_index ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                    Correct!
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 text-rose-600" aria-hidden="true" />
                    Incorrect — correct answer is{" "}
                    {OPTION_LETTERS[activeQ.correct_index]}
                  </>
                )}
              </p>
              <p className="mt-1 text-ink-muted">{activeQ.explanation}</p>

              {picked !== activeQ.correct_index && picked !== undefined && (
                <WrongAnswerCoach
                  courseId={courseId}
                  documentId={activeQ.documentId}
                  courseTitle={courseTitle}
                  question={activeQ.question}
                  studentAnswer={activeQ.options[picked] ?? ""}
                  correctAnswer={activeQ.options[activeQ.correct_index] ?? ""}
                  referenceExplanation={activeQ.explanation}
                  sourcePage={activeQ.source_page}
                />
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="btn-secondary !h-9 px-3 text-xs disabled:opacity-50"
            >
              Previous
            </button>
            <div className="flex items-center gap-2">
              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => i + 1)}
                  className="btn-primary !h-9 px-4 text-xs"
                >
                  Next Question →
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setQuestions([])}
                  className="btn-secondary !h-9 px-3 text-xs"
                >
                  Close Session
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
