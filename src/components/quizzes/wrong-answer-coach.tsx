"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  Loader2,
  RotateCcw,
  XCircle,
} from "lucide-react";
import type { WrongAnswerDiagnosis } from "@/lib/ai/learn";

interface WrongAnswerCoachProps {
  courseId?: string | null;
  documentId?: string | null;
  courseTitle?: string;
  question: string;
  studentAnswer: string;
  correctAnswer: string;
  referenceExplanation: string;
  sourcePage?: number | null;
}

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

export function WrongAnswerCoach({
  courseId,
  documentId,
  courseTitle,
  question,
  studentAnswer,
  correctAnswer,
  referenceExplanation,
  sourcePage,
}: WrongAnswerCoachProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mistakeId, setMistakeId] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<WrongAnswerDiagnosis | null>(null);
  const [retryPick, setRetryPick] = useState<number | null>(null);

  // Reset when moving to a different question
  useEffect(() => {
    setDiagnosis(null);
    setMistakeId(null);
    setRetryPick(null);
    setError(null);
    setLoading(false);
  }, [question, studentAnswer]);

  async function runDiagnosis() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/mistakes/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: courseId ?? null,
          documentId: documentId ?? null,
          courseTitle,
          question,
          studentAnswer,
          correctAnswer,
          referenceExplanation,
          sourcePage: sourcePage ?? null,
        }),
      });
      const data = (await res.json()) as {
        mistakeId?: string | null;
        diagnosis?: WrongAnswerDiagnosis;
        error?: string;
      };
      if (!res.ok || !data.diagnosis) {
        throw new Error(
          data.error ?? "Could not diagnose this mistake right now."
        );
      }
      setDiagnosis(data.diagnosis);
      setMistakeId(data.mistakeId ?? null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not diagnose this mistake right now."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleRetryPick(index: number) {
    if (!diagnosis || retryPick !== null) return;
    setRetryPick(index);
    const passed = index === diagnosis.retry_question.correct_index;
    if (passed && mistakeId) {
      try {
        await fetch("/api/mistakes/diagnose", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mistakeId, retryPassed: true }),
        });
      } catch {
        // Non-blocking update
      }
    }
  }

  if (!diagnosis) {
    return (
      <div className="mt-3 space-y-2">
        <button
          type="button"
          disabled={loading}
          onClick={() => void runDiagnosis()}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-800 transition hover:bg-rose-100/70 disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              Diagnosing what went wrong...
            </>
          ) : (
            <>
              <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Why did I get this wrong? + Try a similar question
            </>
          )}
        </button>

        {error && (
          <p role="alert" className="flex items-center gap-1.5 text-xs text-rose-700">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}
      </div>
    );
  }

  const retryAnswered = retryPick !== null;
  const retryCorrect =
    retryAnswered && retryPick === diagnosis.retry_question.correct_index;

  return (
    <div className="mt-4 space-y-3 rounded-xl border border-rose-200 bg-white p-4 text-left text-xs text-[#070141]">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2.5">
          <p className="font-bold uppercase tracking-wider text-rose-700">
            Your Answer
          </p>
          <p className="mt-1 font-medium text-rose-950">{studentAnswer}</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
          <p className="font-bold uppercase tracking-wider text-emerald-700">
            Correct Answer
          </p>
          <p className="mt-1 font-medium text-emerald-950">{correctAnswer}</p>
        </div>
      </div>

      <div className="rounded-lg border border-[#e7ecf8] bg-[#f6f8fc] p-3">
        <p className="font-bold uppercase tracking-wider text-[#1259cd]">
          What Went Wrong
        </p>
        <p className="mt-1 leading-relaxed text-[#070141]">
          {diagnosis.what_went_wrong}
        </p>
      </div>

      <div className="rounded-lg border border-[#0a6de4]/25 bg-[#0a6de4]/5 p-3">
        <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#0a6de4]">
          <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
          How to Remember It
        </p>
        <p className="mt-1 font-medium leading-relaxed text-[#070141]">
          {diagnosis.how_to_remember}
        </p>
      </div>

      {/* Instant Similar Retry Question */}
      <div className="space-y-2.5 border-t border-[#e7ecf8] pt-3">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#070141]">
            <RotateCcw className="h-3.5 w-3.5 text-[#1259cd]" aria-hidden="true" />
            Try Again — Similar Question
          </p>
          {retryCorrect && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Mistake fixed!
            </span>
          )}
        </div>

        <p className="text-sm font-semibold text-[#070141]">
          {diagnosis.retry_question.question}
        </p>

        <div className="grid gap-2 sm:grid-cols-2">
          {diagnosis.retry_question.options.map((opt, idx) => {
            const isPicked = retryPick === idx;
            const isRight = idx === diagnosis.retry_question.correct_index;
            return (
              <button
                key={idx}
                type="button"
                disabled={retryAnswered}
                onClick={() => void handleRetryPick(idx)}
                className={`flex items-start gap-2 rounded-lg border p-2.5 text-left text-xs font-medium transition ${
                  !retryAnswered
                    ? "cursor-pointer border-[#d8e0f5] bg-white hover:border-[#0a6de4]"
                    : isRight
                      ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                      : isPicked
                        ? "border-rose-400 bg-rose-50 text-rose-950"
                        : "border-[#e7ecf8] bg-[#f6f8fc] opacity-60"
                }`}
              >
                <span className="font-bold">{OPTION_LETTERS[idx]}.</span>
                <span>{opt}</span>
              </button>
            );
          })}
        </div>

        {retryAnswered && (
          <p className="flex items-start gap-1.5 text-xs text-[#46507a]">
            {retryCorrect ? (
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
            <span>{diagnosis.retry_question.explanation}</span>
          </p>
        )}
      </div>
    </div>
  );
}
