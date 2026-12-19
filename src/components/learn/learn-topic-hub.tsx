"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileText,
  GraduationCap,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import type {
  LearnTopicModule,
  StudentExplanationEvaluation,
} from "@/lib/ai/learn";
import { COGNITIVE_LEVEL_META } from "@/lib/learning/engine";
import type { CognitiveLevel } from "@/types/database";
import { SourceViewerModal } from "@/components/ui/source-viewer-modal";

export interface LearnCourseOption {
  id: string;
  title: string;
}

export interface LearnDocumentOption {
  id: string;
  course_id: string;
  file_name: string;
  page_count: number | null;
}

interface LearnTopicHubProps {
  courses: LearnCourseOption[];
  documents: LearnDocumentOption[];
  initialCourseId: string | null;
  initialDocumentId: string | null;
  initialTopic: string;
  initialQuota: { used: number; remaining: number; limit: number };
}

const STEPS = [
  { num: 1, label: "Understand" },
  { num: 2, label: "Check" },
  { num: 3, label: "Explain" },
  { num: 4, label: "Apply" },
  { num: 5, label: "Mastery" },
] as const;

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

export function LearnTopicHub({
  courses,
  documents,
  initialCourseId,
  initialDocumentId,
  initialTopic,
  initialQuota,
}: LearnTopicHubProps) {
  const defaultCourseId =
    initialCourseId && courses.some((c) => c.id === initialCourseId)
      ? initialCourseId
      : courses.find((c) => documents.some((d) => d.course_id === c.id))?.id ??
        courses[0]?.id ??
        "";

  const [selectedCourseId, setSelectedCourseId] = useState(defaultCourseId);
  const courseDocs = useMemo(
    () => documents.filter((d) => d.course_id === selectedCourseId),
    [documents, selectedCourseId]
  );

  const [selectedDocumentId, setSelectedDocumentId] = useState<string>(() => {
    if (initialDocumentId && documents.some((d) => d.id === initialDocumentId)) {
      return initialDocumentId;
    }
    return documents.find((d) => d.course_id === defaultCourseId)?.id ?? "";
  });
  const [topicFocus, setTopicFocus] = useState(initialTopic);
  const [quota, setQuota] = useState(initialQuota);

  const [lesson, setLesson] = useState<LearnTopicModule | null>(null);
  const [lessonDocId, setLessonDocId] = useState<string | null>(null);
  const [lessonDocName, setLessonDocName] = useState<string>("");
  const [lessonCourseId, setLessonCourseId] = useState<string>("");
  const [cachedHit, setCachedHit] = useState(false);

  const [loadingLesson, setLoadingLesson] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);

  // Step 2: Check Understanding
  const [step2Pick, setStep2Pick] = useState<number | null>(null);

  // Step 3: Explain in your own words
  const [studentExplanation, setStudentExplanation] = useState("");
  const [evaluatingExplain, setEvaluatingExplain] = useState(false);
  const [explainEval, setExplainEval] =
    useState<StudentExplanationEvaluation | null>(null);

  // Step 4: Apply
  const [step4Pick, setStep4Pick] = useState<number | null>(null);

  // Step 5: Mastery Check
  const [step5Picks, setStep5Picks] = useState<Record<number, number>>({});
  const [savingMastery, setSavingMastery] = useState(false);
  const [masterySummary, setMasterySummary] = useState<{
    understanding: number;
    recall: number;
    application: number;
    overall: number;
    weakArea: string;
    nextReviewDays: number;
  } | null>(null);

  // View Source modal state
  const [sourceModal, setSourceModal] = useState<{
    documentId: string;
    page: number;
  } | null>(null);

  const effectiveDocId = courseDocs.some((d) => d.id === selectedDocumentId)
    ? selectedDocumentId
    : courseDocs[0]?.id ?? "";

  async function startLesson(forceRegenerate = false) {
    if (!effectiveDocId || loadingLesson) return;
    setLoadingLesson(true);
    setError(null);
    setLesson(null);
    setStep(1);
    setStep2Pick(null);
    setStudentExplanation("");
    setExplainEval(null);
    setStep4Pick(null);
    setStep5Picks({});
    setMasterySummary(null);

    try {
      const res = await fetch("/api/learn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          documentId: effectiveDocId,
          topicFocus: topicFocus.trim() || undefined,
          forceRegenerate,
        }),
      });
      const data = (await res.json()) as {
        module?: LearnTopicModule;
        documentName?: string;
        courseId?: string;
        cached?: boolean;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };
      if (data.quota) setQuota(data.quota);
      if (!res.ok || !data.module) {
        throw new Error(
          data.error ??
            "We couldn't generate this lesson right now. Your uploaded file is safe."
        );
      }
      setLesson(data.module);
      setLessonDocId(effectiveDocId);
      setLessonDocName(data.documentName ?? "");
      setLessonCourseId(data.courseId ?? selectedCourseId);
      setCachedHit(Boolean(data.cached));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn't generate this lesson right now. Your uploaded file is safe."
      );
    } finally {
      setLoadingLesson(false);
    }
  }

  async function submitOwnWordsExplanation() {
    if (!lesson || !studentExplanation.trim() || evaluatingExplain) return;
    setEvaluatingExplain(true);
    setError(null);
    try {
      const res = await fetch("/api/learn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "evaluate_explanation",
          topicTitle: lesson.topic_title,
          prompt: lesson.step3_explain_prompt.prompt,
          keyIdeas: lesson.step3_explain_prompt.key_ideas_to_mention,
          modelExplanation: lesson.step3_explain_prompt.model_explanation,
          studentExplanation: studentExplanation.trim(),
        }),
      });
      const data = (await res.json()) as {
        evaluation?: StudentExplanationEvaluation;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };
      if (data.quota) setQuota(data.quota);
      if (!res.ok || !data.evaluation) {
        throw new Error(
          data.error ?? "Could not evaluate your explanation right now."
        );
      }
      setExplainEval(data.evaluation);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not evaluate your explanation right now."
      );
    } finally {
      setEvaluatingExplain(false);
    }
  }

  async function finishMasteryCheck() {
    if (!lesson || savingMastery) return;
    setSavingMastery(true);

    const step2Correct = step2Pick === lesson.step2_check.correct_index ? 100 : 35;
    const explainScore = explainEval?.score ?? 65;
    const understanding = Math.round(step2Correct * 0.45 + explainScore * 0.55);

    const step5Qs = lesson.step5_mastery_check;
    const recallQs = step5Qs.filter((q) => q.cognitive_level <= 2);
    const recallCorrectCount = recallQs.filter(
      (q) => step5Picks[step5Qs.indexOf(q)] === q.correct_index
    ).length;
    const recall =
      recallQs.length > 0
        ? Math.round((recallCorrectCount / recallQs.length) * 100)
        : step2Correct;

    const step4Correct = step4Pick === lesson.step4_apply.correct_index ? 1 : 0;
    const highQs = step5Qs.filter((q) => q.cognitive_level >= 3);
    const highCorrectCount = highQs.filter(
      (q) => step5Picks[step5Qs.indexOf(q)] === q.correct_index
    ).length;
    const application = Math.round(
      ((step4Correct + highCorrectCount) / (1 + highQs.length)) * 100
    );

    const overall = Math.round(
      understanding * 0.35 + recall * 0.35 + application * 0.3
    );

    const mistakesCount =
      (step2Pick !== lesson.step2_check.correct_index ? 1 : 0) +
      (step4Pick !== lesson.step4_apply.correct_index ? 1 : 0) +
      step5Qs.filter((q, i) => step5Picks[i] !== q.correct_index).length;

    const lowest = Math.min(understanding, recall, application);
    const weakArea =
      overall >= 85
        ? "No major weak spots detected — ready for spaced review and exam practice."
        : lowest === application
          ? "Applying the concept to practical and numerical problems."
          : lowest === understanding
            ? "Connecting why the concept works in your own words."
            : "Recalling core definitions and key formulas quickly.";

    let nextReviewDays = overall >= 85 ? 5 : overall >= 65 ? 2 : 1;
    try {
      const res = await fetch("/api/learn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete",
          courseId: lessonCourseId,
          documentId: lessonDocId,
          topicTitle: lesson.topic_title,
          understandingScore: understanding,
          recallScore: recall,
          applicationScore: application,
          mistakesCount,
        }),
      });
      const data = (await res.json()) as { nextReviewInDays?: number };
      if (typeof data.nextReviewInDays === "number") {
        nextReviewDays = data.nextReviewInDays;
      }
    } catch {
      // Non-blocking save
    } finally {
      setMasterySummary({
        understanding,
        recall,
        application,
        overall,
        weakArea,
        nextReviewDays,
      });
      setStep(6);
      setSavingMastery(false);
    }
  }

  if (courses.length === 0 || documents.length === 0) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Learn This Topic
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Guided 5-step active learning grounded directly in your lecture notes.
          </p>
        </header>
        <section className="panel flex flex-col items-center justify-center py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <BookOpen className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-ink">
            You haven&apos;t uploaded any lecture materials yet
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-ink-muted">
            Upload a lecture PDF or PowerPoint deck and NotePulse will walk you
            through understanding, explaining, applying, and mastering each topic.
          </p>
          <Link href="/courses" className="btn-primary mt-5 inline-flex items-center gap-2">
            <Upload className="h-4 w-4" aria-hidden="true" />
            Upload lecture notes
          </Link>
        </section>
      </div>
    );
  }

  const allStep5Answered =
    lesson !== null &&
    lesson.step5_mastery_check.every((_, idx) => step5Picks[idx] !== undefined);

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Learn This Topic
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Understand → Check → Explain in your own words → Apply → Mastery Check.
          </p>
        </div>
        <span className="self-start rounded-lg bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink-muted sm:self-auto">
          {quota.remaining} / {quota.limit} AI runs left today
        </span>
      </header>

      {/* Topic Picker Card */}
      <section className="panel space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="learn-course"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
            >
              Course
            </label>
            <select
              id="learn-course"
              value={selectedCourseId}
              onChange={(e) => {
                setSelectedCourseId(e.target.value);
                const firstDoc = documents.find(
                  (d) => d.course_id === e.target.value
                );
                setSelectedDocumentId(firstDoc?.id ?? "");
              }}
              className="input-field"
              disabled={loadingLesson}
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="learn-doc"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
            >
              Lecture material
            </label>
            <select
              id="learn-doc"
              value={effectiveDocId}
              onChange={(e) => setSelectedDocumentId(e.target.value)}
              className="input-field"
              disabled={loadingLesson || courseDocs.length === 0}
            >
              {courseDocs.length === 0 ? (
                <option value="">No uploaded files in this course</option>
              ) : (
                courseDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.file_name}
                    {d.page_count ? ` (${d.page_count}p)` : ""}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label
              htmlFor="learn-topic-focus"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-muted"
            >
              Specific concept (optional)
            </label>
            <input
              id="learn-topic-focus"
              type="text"
              value={topicFocus}
              onChange={(e) => setTopicFocus(e.target.value)}
              placeholder="e.g., Root Locus, K-Maps, RC Charging..."
              className="input-field"
              disabled={loadingLesson}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-muted">
            Lessons are cached automatically so revisiting a topic is instant and saves daily AI quota.
          </p>
          <div className="flex items-center gap-2">
            {lesson && (
              <button
                type="button"
                disabled={loadingLesson}
                onClick={() => void startLesson(true)}
                className="btn-secondary !h-10 inline-flex items-center gap-1.5 px-3 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Fresh version
              </button>
            )}
            <button
              type="button"
              disabled={loadingLesson || !effectiveDocId}
              onClick={() => void startLesson(false)}
              className="btn-primary !h-10 inline-flex items-center gap-2 px-4 text-xs disabled:opacity-50"
            >
              {loadingLesson ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Building guided lesson...
                </>
              ) : (
                <>
                  <GraduationCap className="h-4 w-4" aria-hidden="true" />
                  {lesson ? "Load Topic" : "Start Guided Lesson"}
                </>
              )}
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Active 5-Step Guided Experience */}
      {lesson && (
        <div className="space-y-4">
          {/* Stepper Bar + Confidence Badge */}
          <div className="panel space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-ink">{lesson.topic_title}</h2>
                <p className="text-xs text-ink-muted">
                  {lessonDocName} {cachedHit ? "· Loaded from cache" : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    lesson.source_confidence === "high"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : lesson.source_confidence === "medium"
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {lesson.source_confidence === "low" ? (
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {lesson.source_confidence.toUpperCase()} CONFIDENCE · Page{" "}
                  {lesson.primary_source_page}
                </span>
                {lessonDocId && (
                  <button
                    type="button"
                    onClick={() =>
                      setSourceModal({
                        documentId: lessonDocId,
                        page: lesson.primary_source_page,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs font-semibold text-primary hover:border-primary"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    View Source
                  </button>
                )}
              </div>
            </div>

            {lesson.source_confidence === "low" && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {lesson.source_confidence_note}
              </p>
            )}

            <ol className="grid grid-cols-5 gap-1.5">
              {STEPS.map((s) => {
                const done = step > s.num;
                const current = step === s.num;
                return (
                  <li key={s.num}>
                    <button
                      type="button"
                      onClick={() => {
                        if (s.num <= step && step <= 5) setStep(s.num);
                      }}
                      className={`w-full rounded-lg border px-2 py-2 text-center text-xs font-semibold transition ${
                        current
                          ? "border-primary bg-primary text-white"
                          : done
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : "border-border bg-surface-muted/40 text-ink-muted"
                      }`}
                    >
                      <span className="block text-[10px] opacity-80">
                        Step {s.num}
                      </span>
                      <span className="truncate block">{s.label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* STEP 1 — UNDERSTAND */}
          {step === 1 && (
            <section className="panel space-y-4 p-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  Step 1 — Understand
                </span>
                {lessonDocId && (
                  <button
                    type="button"
                    onClick={() =>
                      setSourceModal({
                        documentId: lessonDocId,
                        page: lesson.step1_understand.source_page,
                      })
                    }
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Source: Page {lesson.step1_understand.source_page} · View
                  </button>
                )}
              </div>

              <div className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                {lesson.step1_understand.core_explanation}
              </div>

              {lesson.step1_understand.key_formula && (
                <div className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 font-mono text-sm font-semibold text-primary">
                  {lesson.step1_understand.key_formula}
                </div>
              )}

              <div className="rounded-xl border border-border bg-surface-muted/40 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Key points from your notes
                </h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-ink">
                  {lesson.step1_understand.key_points.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="btn-primary inline-flex items-center gap-2"
                >
                  Continue to Check Understanding
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {/* STEP 2 — CHECK UNDERSTANDING */}
          {step === 2 && (
            <section className="panel space-y-4 p-6">
              <span className="text-xs font-bold uppercase tracking-wider text-primary">
                Step 2 — Check Understanding
              </span>
              <h3 className="text-lg font-bold text-ink">
                {lesson.step2_check.question}
              </h3>

              <div className="space-y-2.5">
                {lesson.step2_check.options.map((opt, idx) => {
                  const answered = step2Pick !== null;
                  const isPicked = step2Pick === idx;
                  const isRight = idx === lesson.step2_check.correct_index;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={answered}
                      onClick={() => setStep2Pick(idx)}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left text-sm font-medium transition ${
                        !answered
                          ? "border-border bg-surface hover:border-primary"
                          : isRight
                            ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                            : isPicked
                              ? "border-rose-400 bg-rose-50 text-rose-950"
                              : "border-border bg-surface-muted/30 opacity-65"
                      }`}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xs font-bold text-ink">
                        {OPTION_LETTERS[idx]}
                      </span>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>

              {step2Pick !== null && (
                <div
                  role="status"
                  className={`rounded-xl border-l-4 p-4 text-sm ${
                    step2Pick === lesson.step2_check.correct_index
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                      : "border-rose-500 bg-rose-50 text-rose-950"
                  }`}
                >
                  <p className="font-bold">
                    {step2Pick === lesson.step2_check.correct_index
                      ? "Correct — solid comprehension!"
                      : `Not quite — the correct answer is ${OPTION_LETTERS[lesson.step2_check.correct_index]}.`}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed">
                    {lesson.step2_check.explanation}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="btn-secondary !h-10 px-4 text-xs"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={step2Pick === null}
                  onClick={() => setStep(3)}
                  className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
                >
                  Next: Explain in Your Own Words
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {/* STEP 3 — EXPLAIN IN YOUR OWN WORDS */}
          {step === 3 && (
            <section className="panel space-y-4 p-6">
              <span className="text-xs font-bold uppercase tracking-wider text-primary">
                Step 3 — Explain in Your Own Words
              </span>
              <h3 className="text-lg font-bold text-ink">
                {lesson.step3_explain_prompt.prompt}
              </h3>

              <textarea
                rows={4}
                value={studentExplanation}
                onChange={(e) => setStudentExplanation(e.target.value)}
                placeholder="Explain the idea clearly as if teaching a classmate..."
                className="input-field min-h-[110px] py-3 text-sm"
                disabled={evaluatingExplain}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="btn-secondary !h-10 px-4 text-xs"
                >
                  Back
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      evaluatingExplain || studentExplanation.trim().length < 5
                    }
                    onClick={() => void submitOwnWordsExplanation()}
                    className="btn-primary !h-10 inline-flex items-center gap-2 px-4 text-xs disabled:opacity-50"
                  >
                    {evaluatingExplain ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Evaluating...
                      </>
                    ) : (
                      "Check My Explanation"
                    )}
                  </button>
                  {explainEval && (
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="btn-highlight !h-10 inline-flex items-center gap-1.5 px-4 text-xs"
                    >
                      Continue to Apply
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {explainEval && (
                <div className="space-y-2.5 rounded-xl border border-border bg-surface-muted/40 p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-ink">
                      Explanation Score: {explainEval.score}%
                    </span>
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-semibold capitalize text-primary">
                      {explainEval.verdict.replace("_", " ")}
                    </span>
                  </div>
                  <p className="text-ink">
                    <strong className="text-emerald-700">What you nailed:</strong>{" "}
                    {explainEval.what_you_got_right}
                  </p>
                  <p className="text-ink">
                    <strong className="text-amber-700">To sharpen:</strong>{" "}
                    {explainEval.what_was_missing}
                  </p>
                  <p className="text-ink-muted">
                    <strong className="text-ink">Coach tip:</strong>{" "}
                    {explainEval.coach_tip}
                  </p>
                </div>
              )}
            </section>
          )}

          {/* STEP 4 — APPLY */}
          {step === 4 && (
            <section className="panel space-y-4 p-6">
              <span className="text-xs font-bold uppercase tracking-wider text-primary">
                Step 4 — Apply to a Practical Problem
              </span>
              <div className="rounded-xl border border-border bg-surface-muted/40 p-4 text-sm text-ink">
                {lesson.step4_apply.scenario}
              </div>
              <h3 className="text-base font-bold text-ink">
                {lesson.step4_apply.question}
              </h3>

              <div className="space-y-2.5">
                {lesson.step4_apply.options.map((opt, idx) => {
                  const answered = step4Pick !== null;
                  const isPicked = step4Pick === idx;
                  const isRight = idx === lesson.step4_apply.correct_index;
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={answered}
                      onClick={() => setStep4Pick(idx)}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left text-sm font-medium transition ${
                        !answered
                          ? "border-border bg-surface hover:border-primary"
                          : isRight
                            ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                            : isPicked
                              ? "border-rose-400 bg-rose-50 text-rose-950"
                              : "border-border bg-surface-muted/30 opacity-65"
                      }`}
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-muted text-xs font-bold text-ink">
                        {OPTION_LETTERS[idx]}
                      </span>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>

              {step4Pick !== null && (
                <div className="rounded-xl border border-border bg-surface-muted/50 p-4 text-xs leading-relaxed text-ink">
                  <p className="font-bold text-primary">Worked Solution</p>
                  <p className="mt-1 whitespace-pre-wrap">
                    {lesson.step4_apply.worked_solution}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="btn-secondary !h-10 px-4 text-xs"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={step4Pick === null}
                  onClick={() => setStep(5)}
                  className="btn-primary inline-flex items-center gap-2 disabled:opacity-50"
                >
                  Final Step: Mastery Check
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {/* STEP 5 — MASTERY CHECK (ESCALATING DIFFICULTY) */}
          {step === 5 && (
            <section className="panel space-y-5 p-6">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-primary">
                  Step 5 — Mastery Check (Escalating Difficulty)
                </span>
                <p className="mt-1 text-xs text-ink-muted">
                  Answer all {lesson.step5_mastery_check.length} questions to
                  calculate your topic mastery score.
                </p>
              </div>

              <div className="space-y-5">
                {lesson.step5_mastery_check.map((q, qIdx) => {
                  const picked = step5Picks[qIdx];
                  const answered = picked !== undefined;
                  const levelMeta =
                    COGNITIVE_LEVEL_META[
                      (Math.min(5, Math.max(1, q.cognitive_level)) as CognitiveLevel)
                    ];
                  return (
                    <div
                      key={qIdx}
                      className="rounded-xl border border-border bg-surface-muted/30 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-primary">
                          Question {qIdx + 1} · Level {levelMeta.level} ({levelMeta.name})
                        </span>
                        <span className="text-[11px] font-semibold text-ink-muted">
                          Page {q.source_page}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-ink">
                        {q.question}
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {q.options.map((opt, oIdx) => {
                          const isPicked = picked === oIdx;
                          const isRight = oIdx === q.correct_index;
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={answered}
                              onClick={() =>
                                setStep5Picks((prev) => ({
                                  ...prev,
                                  [qIdx]: oIdx,
                                }))
                              }
                              className={`flex items-start gap-2 rounded-lg border p-2.5 text-left text-xs font-medium transition ${
                                !answered
                                  ? "border-border bg-surface hover:border-primary"
                                  : isRight
                                    ? "border-emerald-400 bg-emerald-50 text-emerald-950"
                                    : isPicked
                                      ? "border-rose-400 bg-rose-50 text-rose-950"
                                      : "border-border bg-surface opacity-60"
                              }`}
                            >
                              <span className="font-bold">
                                {OPTION_LETTERS[oIdx]}.
                              </span>
                              <span>{opt}</span>
                            </button>
                          );
                        })}
                      </div>
                      {answered && (
                        <p className="flex items-start gap-1.5 text-xs text-ink-muted">
                          {picked === q.correct_index ? (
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
                          <span>{q.explanation}</span>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(4)}
                  className="btn-secondary !h-10 px-4 text-xs"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={!allStep5Answered || savingMastery}
                  onClick={() => void finishMasteryCheck()}
                  className="btn-highlight inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {savingMastery && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  See Topic Mastery
                </button>
              </div>
            </section>
          )}

          {/* STEP 6 — TOPIC MASTERY SUMMARY */}
          {step === 6 && masterySummary && (
            <section className="hero-card space-y-5 p-6">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#7cc0ff]">
                  Topic Mastery Recorded · {lesson.topic_title}
                </p>
                <p className="mt-1 text-4xl font-bold text-white">
                  {masterySummary.overall}% Overall
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-white/15 bg-[#070141]/40 p-3.5">
                  <p className="text-xs text-[#7cc0ff]">Understanding</p>
                  <p className="mt-1 text-2xl font-bold text-white">
                    {masterySummary.understanding}%
                  </p>
                </div>
                <div className="rounded-xl border border-white/15 bg-[#070141]/40 p-3.5">
                  <p className="text-xs text-[#7cc0ff]">Recall</p>
                  <p className="mt-1 text-2xl font-bold text-white">
                    {masterySummary.recall}%
                  </p>
                </div>
                <div className="rounded-xl border border-white/15 bg-[#070141]/40 p-3.5">
                  <p className="text-xs text-[#7cc0ff]">Application</p>
                  <p className="mt-1 text-2xl font-bold text-white">
                    {masterySummary.application}%
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-white/15 bg-[#070141]/45 p-4 text-sm text-white">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7cc0ff]">
                  Focus Area
                </p>
                <p className="mt-1">{masterySummary.weakArea}</p>
                <p className="mt-1.5 text-xs text-white/75">
                  Next spaced review scheduled in {masterySummary.nextReviewDays}{" "}
                  {masterySummary.nextReviewDays === 1 ? "day" : "days"}.
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <Link
                  href={`/study?courseId=${encodeURIComponent(lessonCourseId)}`}
                  className="btn-highlight inline-flex items-center gap-2"
                >
                  Practice Spaced Flashcards
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href={`/quizzes?courseId=${encodeURIComponent(lessonCourseId)}`}
                  className="inline-flex h-11 items-center rounded-lg border border-white/30 px-4 text-sm font-semibold text-white hover:bg-[#070141]"
                >
                  Take Adaptive Quiz
                </Link>
                <Link
                  href="/dashboard"
                  className="inline-flex h-11 items-center rounded-lg border border-white/30 px-4 text-sm font-semibold text-white hover:bg-[#070141]"
                >
                  Back to Dashboard
                </Link>
              </div>
            </section>
          )}
        </div>
      )}

      {sourceModal && (
        <SourceViewerModal
          open={Boolean(sourceModal)}
          onClose={() => setSourceModal(null)}
          documentId={sourceModal.documentId}
          pageNumber={sourceModal.page}
        />
      )}
    </div>
  );
}
