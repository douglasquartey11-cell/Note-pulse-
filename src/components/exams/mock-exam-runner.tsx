"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Lightbulb,
  Loader2,
  RotateCcw,
  XCircle,
} from "lucide-react";
import {
  gradeMockExam,
  type MockExamAnswerEntry,
  type MockExamRecord,
  type MockExamTopicBreakdown,
} from "@/lib/exams/readiness";
import { ExplainThisDrawer } from "@/components/ui/explain-this-drawer";

interface MockExamRunnerProps {
  exam: MockExamRecord;
  courseTitle: string;
  localOnly?: boolean;
}

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function MockExamRunner({
  exam,
  courseTitle,
  localOnly = false,
}: MockExamRunnerProps) {
  const questions = useMemo(() => exam.questions ?? [], [exam.questions]);
  const totalSeconds = Math.max(60, exam.time_limit_minutes * 60);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [submissions, setSubmissions] = useState<
    Record<string, { selectedIndex?: number | null; textAnswer?: string | null }>
  >({});
  const [remainingSeconds, setRemainingSeconds] = useState(totalSeconds);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    score: number;
    totalQuestions: number;
    accuracyPct: number;
    elapsedSeconds: number;
    answers: MockExamAnswerEntry[];
    topicBreakdown: MockExamTopicBreakdown[];
    strongTopics: string[];
    weakTopics: string[];
    recommendedRevision: string[];
  } | null>(
    exam.completed_at && exam.answers && exam.topic_breakdown
      ? {
          score: exam.score ?? 0,
          totalQuestions: exam.total_questions,
          accuracyPct:
            exam.total_questions > 0
              ? Math.round(((exam.score ?? 0) / exam.total_questions) * 100)
              : 0,
          elapsedSeconds: exam.elapsed_seconds ?? 0,
          answers: exam.answers,
          topicBreakdown: exam.topic_breakdown,
          strongTopics: exam.topic_breakdown
            .filter((t) => t.status === "strong")
            .map((t) => t.topic),
          weakTopics: exam.topic_breakdown
            .filter((t) => t.status !== "strong")
            .map((t) => t.topic),
          recommendedRevision: exam.topic_breakdown
            .filter((t) => t.status !== "strong")
            .slice(0, 4)
            .map(
              (t) =>
                `Revisit "${t.topic}" (${t.accuracyPct}% accuracy) — review source pages and flashcards.`
            ),
        }
      : null
  );
  const [explainIdx, setExplainIdx] = useState<number | null>(null);

  const handleSubmit = useCallback(async () => {
    if (submitting || result) return;
    setSubmitting(true);
    setError(null);
    const elapsedSeconds = Math.max(0, totalSeconds - remainingSeconds);

    if (localOnly) {
      const graded = gradeMockExam(questions, submissions);
      setResult({ ...graded, elapsedSeconds });
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch(`/api/exams/${encodeURIComponent(exam.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submissions, elapsedSeconds }),
      });
      const data = (await res.json()) as {
        score?: number;
        totalQuestions?: number;
        accuracyPct?: number;
        elapsedSeconds?: number;
        answers?: MockExamAnswerEntry[];
        topicBreakdown?: MockExamTopicBreakdown[];
        strongTopics?: string[];
        weakTopics?: string[];
        recommendedRevision?: string[];
        error?: string;
      };
      if (!res.ok || data.score === undefined) {
        throw new Error(data.error ?? "Could not submit your exam.");
      }
      setResult({
        score: data.score,
        totalQuestions: data.totalQuestions ?? questions.length,
        accuracyPct: data.accuracyPct ?? 0,
        elapsedSeconds: data.elapsedSeconds ?? elapsedSeconds,
        answers: data.answers ?? [],
        topicBreakdown: data.topicBreakdown ?? [],
        strongTopics: data.strongTopics ?? [],
        weakTopics: data.weakTopics ?? [],
        recommendedRevision: data.recommendedRevision ?? [],
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not grade exam right now."
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    exam.id,
    localOnly,
    questions,
    remainingSeconds,
    result,
    submissions,
    submitting,
    totalSeconds,
  ]);

  // Countdown timer while actively taking the exam
  useEffect(() => {
    if (result) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          void handleSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [result, handleSubmit]);

  function handleRetake() {
    setSubmissions({});
    setCurrentIndex(0);
    setRemainingSeconds(totalSeconds);
    setResult(null);
    setError(null);
  }

  const currentQuestion = questions[currentIndex];
  const answeredCount = questions.filter((q) => {
    const s = submissions[q.id];
    if (!s) return false;
    if (q.question_type === "mcq" || q.question_type === "true_false") {
      return typeof s.selectedIndex === "number";
    }
    return Boolean(s.textAnswer && s.textAnswer.trim().length > 0);
  }).length;

  const isLowTime = !result && remainingSeconds <= 300;
  const explainQuestion =
    explainIdx !== null ? questions[explainIdx] ?? null : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/exams?tab=mock"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Exam Mode
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
            {exam.title}
          </h1>
          <p className="text-xs text-ink-muted">
            {courseTitle} · {questions.length} questions ·{" "}
            <span className="capitalize">{exam.difficulty}</span> difficulty
            {exam.style_source === "lecturer_style"
              ? " · AI-generated practice modeled on lecturer style"
              : ""}
          </p>
        </div>

        {!result && (
          <div
            aria-live="off"
            className={`inline-flex items-center gap-2 self-start rounded-xl border px-4 py-2 font-mono text-base font-bold sm:self-auto ${
              isLowTime
                ? "border-rose-400 bg-rose-50 text-rose-700"
                : "border-border bg-surface text-ink"
            }`}
          >
            <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
            {formatCountdown(remainingSeconds)}
          </div>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* ACTIVE EXAM STAGE */}
      {!result && currentQuestion ? (
        <div className="space-y-4">
          {/* Progress & Navigator */}
          <div className="panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-muted">
              <span>
                Question {currentIndex + 1} of {questions.length} ·{" "}
                {answeredCount} answered
              </span>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-primary">
                {currentQuestion.topic} ·{" "}
                {currentQuestion.question_type.replace("_", " ").toUpperCase()}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {questions.map((q, idx) => {
                const sub = submissions[q.id];
                const done =
                  q.question_type === "mcq" || q.question_type === "true_false"
                    ? typeof sub?.selectedIndex === "number"
                    : Boolean(sub?.textAnswer?.trim());
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`h-8 w-8 rounded-lg border text-xs font-semibold transition ${
                      idx === currentIndex
                        ? "border-primary bg-primary text-white"
                        : done
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-border bg-surface text-ink-muted hover:bg-surface-muted"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Question Card */}
          <section className="panel space-y-5 p-5 sm:p-8">
            <h2 className="text-lg font-bold leading-snug text-ink sm:text-xl">
              {currentQuestion.question}
            </h2>

            {currentQuestion.question_type === "mcq" ||
            currentQuestion.question_type === "true_false" ? (
              <div className="space-y-2.5">
                {(
                  currentQuestion.options ??
                  (currentQuestion.question_type === "true_false"
                    ? ["True", "False"]
                    : [])
                ).map((opt, optIdx) => {
                  const selected =
                    submissions[currentQuestion.id]?.selectedIndex === optIdx;
                  return (
                    <label
                      key={optIdx}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-sm font-medium transition ${
                        selected
                          ? "border-primary bg-primary/10 text-ink"
                          : "border-border bg-surface text-ink hover:border-primary/40"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`exam-q-${currentQuestion.id}`}
                        checked={selected}
                        onChange={() =>
                          setSubmissions((prev) => ({
                            ...prev,
                            [currentQuestion.id]: { selectedIndex: optIdx },
                          }))
                        }
                        className="sr-only"
                      />
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          selected
                            ? "bg-primary text-white"
                            : "bg-surface-muted text-ink"
                        }`}
                      >
                        {OPTION_LETTERS[optIdx] ?? optIdx + 1}
                      </span>
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div>
                <label
                  htmlFor={`exam-text-${currentQuestion.id}`}
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
                >
                  {currentQuestion.question_type === "calculation"
                    ? "Enter your calculation and final value (include units if applicable)"
                    : "Write a concise answer"}
                </label>
                <textarea
                  id={`exam-text-${currentQuestion.id}`}
                  rows={4}
                  value={submissions[currentQuestion.id]?.textAnswer ?? ""}
                  onChange={(e) =>
                    setSubmissions((prev) => ({
                      ...prev,
                      [currentQuestion.id]: { textAnswer: e.target.value },
                    }))
                  }
                  placeholder={
                    currentQuestion.question_type === "calculation"
                      ? "Show key step and final result..."
                      : "Type your answer based on the course material..."
                  }
                  className="input-field min-h-[110px] py-3 text-sm"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="btn-secondary disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Previous
              </button>

              <div className="flex items-center gap-2">
                {currentIndex < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex((i) =>
                        Math.min(questions.length - 1, i + 1)
                      )
                    }
                    className="btn-primary"
                  >
                    Next
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="btn-highlight inline-flex items-center gap-2"
                >
                  {submitting && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  Submit Exam ({answeredCount}/{questions.length})
                </button>
              </div>
            </div>
          </section>
        </div>
      ) : result ? (
        /* POST-EXAM REPORT */
        <div className="space-y-5">
          <section className="hero-card flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-white/80">
                Mock Exam Complete
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-3">
                <span className="text-4xl font-bold text-white">
                  {result.score} / {result.totalQuestions}
                </span>
                <span className="text-xl font-semibold text-white/90">
                  ({result.accuracyPct}% accuracy)
                </span>
              </div>
              <p className="mt-1 text-xs text-white/80">
                Time spent: {formatCountdown(result.elapsedSeconds)} of{" "}
                {exam.time_limit_minutes}:00
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRetake}
                className="btn-highlight inline-flex items-center gap-1.5"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Retake Exam
              </button>
              <Link
                href={`/study?courseId=${encodeURIComponent(exam.course_id)}`}
                className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-white/30 bg-white/10 px-4 text-sm font-semibold text-white hover:bg-white/20"
              >
                Practice Weak Topics
              </Link>
            </div>
          </section>

          {/* Topic Breakdown + Recommended Revision */}
          <div className="grid gap-5 md:grid-cols-2">
            <section className="panel space-y-3">
              <h2 className="text-base font-bold text-ink">Topic Performance</h2>
              <div className="space-y-2.5">
                {result.topicBreakdown.map((t) => (
                  <div
                    key={t.topic}
                    className="rounded-lg border border-border bg-surface-muted/40 p-3"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-ink">{t.topic}</span>
                      <span
                        className={
                          t.status === "strong"
                            ? "text-emerald-700 dark:text-emerald-300"
                            : t.status === "needs_work"
                              ? "text-amber-700 dark:text-amber-300"
                              : "text-rose-700 dark:text-rose-300"
                        }
                      >
                        {t.correct}/{t.total} ({t.accuracyPct}%)
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border">
                      <div
                        className={`h-full rounded-full ${
                          t.status === "strong"
                            ? "bg-emerald-500"
                            : t.status === "needs_work"
                              ? "bg-amber-500"
                              : "bg-rose-500"
                        }`}
                        style={{ width: `${t.accuracyPct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel space-y-3">
              <h2 className="text-base font-bold text-ink">
                Recommended Revision
              </h2>
              <ul className="space-y-2 text-sm text-ink">
                {result.recommendedRevision.map((rec, i) => (
                  <li
                    key={i}
                    className="rounded-lg border border-border bg-surface-muted/40 px-3.5 py-2.5 text-xs leading-relaxed"
                  >
                    {rec}
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Full Question-by-Question Review */}
          <section className="space-y-3">
            <h2 className="text-base font-bold text-ink">
              Question Review ({questions.length})
            </h2>
            {questions.map((q, idx) => {
              const ans = result.answers.find((a) => a.question_id === q.id);
              const isCorrect = Boolean(ans?.is_correct);
              const userDisplay =
                q.question_type === "mcq" || q.question_type === "true_false"
                  ? typeof ans?.selected_index === "number" && q.options
                    ? q.options[ans.selected_index] ?? "Unanswered"
                    : "Unanswered"
                  : ans?.text_answer?.trim() || "Unanswered";

              return (
                <article
                  key={q.id}
                  className="panel space-y-3 border-l-4"
                  style={{
                    borderLeftColor: isCorrect ? "#10b981" : "#f43f5e",
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                      {isCorrect ? (
                        <CheckCircle2
                          className="h-4 w-4 text-emerald-600"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle
                          className="h-4 w-4 text-rose-600"
                          aria-hidden="true"
                        />
                      )}
                      Q{idx + 1} · {q.topic}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                        <FileText className="h-3 w-3" aria-hidden="true" />
                        Page {q.source_page}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExplainIdx(idx)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-primary hover:text-primary"
                      >
                        <Lightbulb className="h-3 w-3 text-primary" aria-hidden="true" />
                        Explain
                      </button>
                    </div>
                  </div>

                  <p className="text-sm font-semibold text-ink">{q.question}</p>

                  <div className="grid gap-2 text-xs sm:grid-cols-2">
                    <div className="rounded-lg border border-border bg-surface-muted/40 px-3 py-2">
                      <span className="font-semibold text-ink-muted">
                        Your answer:{" "}
                      </span>
                      <span className="text-ink">{userDisplay}</span>
                    </div>
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                      <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                        Expected answer:{" "}
                      </span>
                      <span className="text-ink">{q.correct_answer}</span>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-ink-muted">
                    <strong className="font-semibold text-ink">
                      Explanation:
                    </strong>{" "}
                    {q.explanation}
                  </p>
                </article>
              );
            })}
          </section>
        </div>
      ) : null}

      {explainQuestion && (
        <ExplainThisDrawer
          open={Boolean(explainQuestion)}
          onClose={() => setExplainIdx(null)}
          prompt={explainQuestion.question}
          answer={`${explainQuestion.correct_answer} — ${explainQuestion.explanation}`}
          courseId={exam.course_id}
          courseTitle={courseTitle}
          sourceLabel={`${explainQuestion.source_document ?? courseTitle} — Page ${explainQuestion.source_page}`}
        />
      )}
    </div>
  );
}
