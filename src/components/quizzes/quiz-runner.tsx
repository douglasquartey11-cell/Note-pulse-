"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  Lightbulb,
  Loader2,
  MessageSquareText,
  RotateCcw,
  XCircle,
} from "lucide-react";
import type { QuizAttempt, QuizQuestion } from "@/types/database";
import { ExplainThisDrawer } from "@/components/ui/explain-this-drawer";
import { WrongAnswerCoach } from "@/components/quizzes/wrong-answer-coach";
import { SourceViewerModal } from "@/components/ui/source-viewer-modal";

interface QuizRunnerProps {
  quizId: string;
  courseId?: string;
  documentId?: string | null;
  title: string;
  courseTitle: string;
  documentName: string | null;
  questions: QuizQuestion[];
  initialAttempts: QuizAttempt[];
}

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

export function QuizRunner({
  quizId,
  courseId,
  documentId,
  title,
  courseTitle,
  documentName,
  questions,
  initialAttempts,
}: QuizRunnerProps) {
  const router = useRouter();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selections, setSelections] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<QuizAttempt[]>(initialAttempts);
  const [explainOpen, setExplainOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    score: number;
    totalQuestions: number;
    percentage: number;
    answersByQuestion: Record<
      string,
      { selected_index: number; is_correct: boolean }
    >;
  } | null>(null);

  const currentQuestion = questions[currentIndex];
  const answeredCount = Object.keys(selections).length;
  const correctSoFar = questions.reduce(
    (acc, q) =>
      selections[q.id] !== undefined && selections[q.id] === q.correct_index
        ? acc + 1
        : acc,
    0
  );
  const allAnswered = answeredCount === questions.length;
  const isSlideDeck = Boolean(documentName && /\.pptx?$/i.test(documentName));
  const unitLabel = isSlideDeck ? "Slide" : "Page";

  const handleSelect = (questionId: string, optionIndex: number) => {
    setSelections((prev) => {
      // Lock the user's first choice per question so instant feedback stays honest for scoring
      if (prev[questionId] !== undefined) return prev;
      return { ...prev, [questionId]: optionIndex };
    });
  };

  const handleSubmitQuiz = async () => {
    setSubmitting(true);
    setError(null);

    try {
      const payload = {
        answers: questions.map((q) => ({
          questionId: q.id,
          selectedIndex: selections[q.id] ?? 0,
        })),
      };

      const res = await fetch(`/api/quizzes/${quizId}/attempts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = (await res.json()) as {
        attempt?: QuizAttempt;
        score?: number;
        totalQuestions?: number;
        percentage?: number;
        gradedAnswers?: Array<{
          question_id: string;
          selected_index: number;
          is_correct: boolean;
        }>;
        error?: string;
      };

      if (!res.ok || !json.attempt || !json.gradedAnswers) {
        throw new Error(json.error || "Could not submit quiz attempt.");
      }

      const map: Record<
        string,
        { selected_index: number; is_correct: boolean }
      > = {};
      for (const item of json.gradedAnswers) {
        map[item.question_id] = {
          selected_index: item.selected_index,
          is_correct: item.is_correct,
        };
      }

      setSubmittedResult({
        score: json.score ?? 0,
        totalQuestions: json.totalQuestions ?? questions.length,
        percentage: json.percentage ?? 0,
        answersByQuestion: map,
      });
      setAttempts((prev) => [json.attempt!, ...prev]);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save attempt.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetake = () => {
    setSelections({});
    setCurrentIndex(0);
    setSubmittedResult(null);
    setError(null);
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Link
          href="/quizzes"
          className="type-nav inline-flex items-center gap-1.5 text-[#1259cd] hover:text-[#070141] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All quizzes
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <span className="type-badge rounded-full bg-[#1259cd] px-3 py-1 text-white">
            {courseTitle}
          </span>
          {documentName && (
            <span className="type-badge inline-flex items-center gap-1 rounded-full bg-[#0a6de4]/15 px-3 py-1 text-[#070141]">
              <FileText className="h-3 w-3" aria-hidden="true" />
              {documentName}
            </span>
          )}
        </div>

        <h1 className="type-h1">{title}</h1>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!submittedResult && currentQuestion ? (
        /* Active Quiz Runner */
        <div className="space-y-5">
          {/* Question progress & jump pills */}
          <div className="panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="type-badge text-[#070141]">
                Question {currentIndex + 1} of {questions.length} ·{" "}
                {answeredCount} answered
                {answeredCount > 0 ? ` (${correctSoFar} correct)` : ""}
              </span>
              <span className="type-badge rounded-full bg-[#0a6de4] px-2.5 py-1 text-white">
                {unitLabel} {currentQuestion.source_page}
              </span>
            </div>

            <div
              className="flex flex-wrap gap-1.5"
              role="navigation"
              aria-label="Quiz questions"
            >
              {questions.map((q, idx) => {
                const isCurrent = idx === currentIndex;
                const picked = selections[q.id];
                const isAnswered = picked !== undefined;
                const isPickedCorrect = isAnswered && picked === q.correct_index;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`Question ${idx + 1}${
                      isAnswered
                        ? isPickedCorrect
                          ? " (correct)"
                          : " (incorrect)"
                        : ""
                    }`}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`type-badge flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border transition focus-visible:outline-2 focus-visible:outline-[#1259cd] ${
                      isCurrent
                        ? "border-[#1259cd] bg-[#1259cd] text-white"
                        : isAnswered
                          ? isPickedCorrect
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : "border-red-300 bg-red-50 text-red-800"
                          : "border-[#d8e0f5] bg-[#f6f8fc] text-[#46507a] hover:bg-[#edf1fb]"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Current Question Card */}
          {(() => {
            const selectedIdx = selections[currentQuestion.id];
            const isAnswered = selectedIdx !== undefined;
            const isCorrectPick =
              isAnswered && selectedIdx === currentQuestion.correct_index;
            const correctLetter = OPTION_LETTERS[currentQuestion.correct_index];

            return (
              <fieldset className="panel space-y-5 p-5 sm:p-8">
                <legend className="sr-only">{currentQuestion.question}</legend>
                <h2 className="type-h2 w-full">{currentQuestion.question}</h2>

                <div className="space-y-3">
                  {currentQuestion.options.map((option, optIdx) => {
                    const isSelected = selectedIdx === optIdx;
                    const isRightOption = optIdx === currentQuestion.correct_index;

                    let cardStyle =
                      "glass-inset text-[#070141] hover:border-[#0a6de4] cursor-pointer";
                    let badgeStyle = "bg-[#edf1fb] text-[#070141]";

                    if (isAnswered) {
                      if (isRightOption) {
                        cardStyle =
                          "border-emerald-400 bg-emerald-50 text-emerald-950 cursor-default";
                        badgeStyle = "bg-emerald-600 text-white";
                      } else if (isSelected) {
                        cardStyle =
                          "border-red-400 bg-red-50 text-red-950 cursor-default";
                        badgeStyle = "bg-red-600 text-white";
                      } else {
                        cardStyle =
                          "glass-inset text-[#46507a] opacity-70 cursor-default";
                      }
                    }

                    return (
                      <label
                        key={optIdx}
                        className={`type-nav flex items-start justify-between gap-3 rounded-[10px] border p-4 transition focus-within:outline-2 focus-within:outline-[#1259cd] ${cardStyle}`}
                      >
                        <div className="flex min-w-0 items-start gap-3.5">
                          <input
                            type="radio"
                            name={`question-${currentQuestion.id}`}
                            value={optIdx}
                            checked={isSelected}
                            disabled={isAnswered}
                            onChange={() =>
                              handleSelect(currentQuestion.id, optIdx)
                            }
                            className="sr-only"
                          />
                          <span
                            className={`type-badge flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${badgeStyle}`}
                          >
                            {OPTION_LETTERS[optIdx]}
                          </span>
                          <span className="pt-0.5">{option}</span>
                        </div>

                        {isAnswered && isRightOption && (
                          <span className="type-badge inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-800">
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            {isSelected ? "Correct" : "Correct answer"}
                          </span>
                        )}
                        {isAnswered && isSelected && !isRightOption && (
                          <span className="type-badge inline-flex shrink-0 items-center gap-1 rounded-full bg-red-100 px-2.5 py-1 text-red-800">
                            <XCircle
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Your answer
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>

                {/* Instant Correctness Feedback & Slide / Page Reference */}
                {isAnswered && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-[12px] border-l-4 p-4 sm:p-5 ${
                      isCorrectPick
                        ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                        : "border-red-500 bg-red-50 text-red-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="type-nav inline-flex items-center gap-2 font-semibold">
                        {isCorrectPick ? (
                          <>
                            <CheckCircle2
                              className="h-4.5 w-4.5 text-emerald-600"
                              aria-hidden="true"
                            />
                            Correct!
                          </>
                        ) : (
                          <>
                            <XCircle
                              className="h-4.5 w-4.5 text-red-600"
                              aria-hidden="true"
                            />
                            Not quite — the correct answer is {correctLetter}
                          </>
                        )}
                      </p>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="type-badge inline-flex items-center gap-1.5 rounded-full bg-[#0a6de4] px-3 py-1 text-white">
                          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                          {unitLabel} {currentQuestion.source_page}
                          {documentName ? ` · ${documentName}` : ""}
                        </span>
                        {documentId && (
                          <button
                            type="button"
                            onClick={() => setSourceOpen(true)}
                            className="type-badge inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border border-[#0a6de4]/40 bg-white px-2.5 text-[#1259cd] hover:bg-[#edf1fb]"
                          >
                            View Source
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="type-body mt-2.5 text-[#070141]">
                      <strong className="font-semibold">
                        Reference from your {isSlideDeck ? "slides" : "notes"}:
                      </strong>{" "}
                      {currentQuestion.explanation}
                    </p>

                    {!isCorrectPick && selectedIdx !== undefined && (
                      <WrongAnswerCoach
                        courseId={courseId}
                        documentId={documentId}
                        courseTitle={courseTitle}
                        question={currentQuestion.question}
                        studentAnswer={currentQuestion.options[selectedIdx] ?? ""}
                        correctAnswer={
                          currentQuestion.options[currentQuestion.correct_index] ?? ""
                        }
                        referenceExplanation={currentQuestion.explanation}
                        sourcePage={currentQuestion.source_page}
                      />
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setExplainOpen(true)}
                        className="type-badge inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-[#070141] transition hover:border-[#0a6de4] hover:text-[#0a6de4]"
                      >
                        <Lightbulb className="h-3.5 w-3.5 text-[#0a6de4]" aria-hidden="true" />
                        Explain this
                      </button>
                      <Link
                        href={
                          courseId
                            ? `/tutor?courseId=${encodeURIComponent(
                                courseId
                              )}&prompt=${encodeURIComponent(
                                `Explain this quiz question: ${currentQuestion.question.slice(0, 180)}`
                              )}`
                            : `/tutor?prompt=${encodeURIComponent(
                                `Explain this quiz question: ${currentQuestion.question.slice(0, 180)}`
                              )}`
                        }
                        className="type-badge inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-transparent px-2.5 text-[#1259cd] transition hover:bg-white/70"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                        Ask AI Tutor
                      </Link>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e7ecf8] pt-5">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    className="btn-secondary"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Previous
                  </button>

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
                      Next question
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!allAnswered || submitting}
                      onClick={() => void handleSubmitQuiz()}
                      className="btn-highlight"
                    >
                      {submitting && (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      )}
                      {allAnswered
                        ? submitting
                          ? "Saving score..."
                          : "Finish & save score"
                        : `Answer all ${questions.length} questions (${answeredCount}/${questions.length})`}
                    </button>
                  )}
                </div>
              </fieldset>
            );
          })()}
        </div>
      ) : submittedResult ? (
        /* Graded Results & Explanations */
        <div className="space-y-5">
          <section className="hero-card flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="type-badge inline-flex items-center gap-1.5 rounded-full bg-[#070141] px-3 py-1 text-[#7cc0ff]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Score saved
              </span>
              <p
                className="mt-3 font-bold text-white"
                style={{
                  fontFamily: "var(--font-heading)",
                  fontSize: "clamp(2.25rem, 4vw, 3rem)",
                  lineHeight: 1.15,
                }}
              >
                {submittedResult.score} / {submittedResult.totalQuestions}{" "}
                <span className="text-xl text-[#7cc0ff]">
                  ({submittedResult.percentage}%)
                </span>
              </p>
              <p className="type-body mt-1 text-[#d5e2ff]">
                Review each explanation and source page below to strengthen weak
                areas.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleRetake}
                className="btn-highlight"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Retake quiz
              </button>
              <Link
                href="/quizzes"
                className="type-nav inline-flex h-11 items-center rounded-[8px] border border-white/25 px-4 text-white hover:bg-[#070141]"
              >
                All quizzes
              </Link>
            </div>
          </section>

          <ol className="space-y-4">
            {questions.map((q, idx) => {
              const result = submittedResult.answersByQuestion[q.id];
              const isCorrect = result?.is_correct ?? false;
              const selectedIdx = result?.selected_index ?? -1;

              return (
                <li key={q.id} className="panel space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`type-badge inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${
                        isCorrect
                          ? "bg-emerald-50 text-emerald-800"
                          : "bg-red-50 text-red-800"
                      }`}
                    >
                      {isCorrect ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Question {idx + 1}: {isCorrect ? "Correct" : "Incorrect"}
                    </span>

                    <span className="type-badge inline-flex items-center gap-1 rounded-full bg-[#0a6de4] px-2.5 py-1 text-white">
                      <FileText className="h-3 w-3" aria-hidden="true" />
                      {unitLabel} {q.source_page}
                    </span>
                  </div>

                  <h2 className="type-h3">{q.question}</h2>

                  <ul className="space-y-2">
                    {q.options.map((opt, optIdx) => {
                      const isRightOption = optIdx === q.correct_index;
                      const isUserPick = optIdx === selectedIdx;

                      let rowClass = "border-[#d8e0f5] bg-white text-[#46507a]";
                      if (isRightOption) {
                        rowClass =
                          "border-emerald-300 bg-emerald-50 font-semibold text-emerald-950";
                      } else if (isUserPick && !isRightOption) {
                        rowClass =
                          "border-red-300 bg-red-50 font-semibold text-red-950";
                      }

                      return (
                        <li
                          key={optIdx}
                          className={`type-nav flex items-center justify-between gap-2 rounded-[8px] border px-3.5 py-2.5 ${rowClass}`}
                        >
                          <span>
                            <strong>{OPTION_LETTERS[optIdx]}.</strong> {opt}
                          </span>
                          {isRightOption && (
                            <span className="type-badge text-emerald-800">
                              Correct answer
                            </span>
                          )}
                          {isUserPick && !isRightOption && (
                            <span className="type-badge text-red-800">
                              Your choice
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  <div className="rounded-[10px] border-l-4 border-[#1259cd]/45 bg-[#f6f8fc] p-4">
                    <p className="type-badge uppercase tracking-wide text-[#1259cd]">
                      Reference ({unitLabel} {q.source_page}
                      {documentName ? ` · ${documentName}` : ""})
                    </p>
                    <p className="type-body mt-1 text-[#070141]">
                      {q.explanation}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}

      {/* Saved Attempt History */}
      {attempts.length > 0 && (
        <section aria-labelledby="attempt-history-heading" className="panel">
          <h2 id="attempt-history-heading" className="type-h3">
            Saved score history ({attempts.length})
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse text-left">
              <thead>
                <tr className="type-badge border-b border-[#d8e0f5] uppercase tracking-wide text-[#46507a]">
                  <th scope="col" className="py-2.5 pr-4">
                    Completed
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Score
                  </th>
                  <th scope="col" className="py-2.5 pl-3 text-right">
                    Percentage
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e7ecf8]">
                {attempts.map((a) => {
                  const pct =
                    a.total_questions > 0
                      ? Math.round((a.score / a.total_questions) * 100)
                      : 0;
                  return (
                    <tr key={a.id}>
                      <td className="type-nav py-3 pr-4 text-[#46507a]">
                        {new Date(a.completed_at).toLocaleString(undefined, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className="type-nav px-3 py-3 text-[#070141]">
                        {a.score} / {a.total_questions}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <span className="type-badge rounded-full bg-[#0a6de4]/15 px-2.5 py-1 text-[#070141]">
                          {pct}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {currentQuestion && (
        <ExplainThisDrawer
          open={explainOpen}
          onClose={() => setExplainOpen(false)}
          prompt={currentQuestion.question}
          answer={`${currentQuestion.options[currentQuestion.correct_index]} — ${currentQuestion.explanation}`}
          courseId={courseId}
          courseTitle={courseTitle}
          sourceLabel={`${documentName ?? courseTitle} — ${unitLabel} ${currentQuestion.source_page}`}
        />
      )}

      {currentQuestion && documentId && (
        <SourceViewerModal
          open={sourceOpen}
          onClose={() => setSourceOpen(false)}
          documentId={documentId}
          pageNumber={currentQuestion.source_page}
        />
      )}
    </div>
  );
}
