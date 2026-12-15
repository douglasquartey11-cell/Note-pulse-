"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Loader2,
  Trash2,
  Trophy,
} from "lucide-react";
import type { GenerationJob } from "@/types/database";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export interface QuizSummaryItem {
  id: string;
  course_id: string;
  courseTitle: string;
  documentName: string | null;
  title: string;
  question_count: number;
  created_at: string;
  attemptCount: number;
  bestPercentage: number | null;
  latestPercentage: number | null;
}

export interface QuizDocumentOption {
  id: string;
  course_id: string;
  courseTitle: string;
  file_name: string;
  page_count: number | null;
}

interface QuizzesHubProps {
  initialQuizzes: QuizSummaryItem[];
  courses: Array<{ id: string; title: string }>;
  documents: QuizDocumentOption[];
  initialJobs: GenerationJob[];
  initialQuota: { used: number; remaining: number; limit: number };
}

const ACTIVE_STATUSES = new Set([
  "queued",
  "extracting",
  "generating",
  "validating",
]);

export function QuizzesHub({
  initialQuizzes,
  courses,
  documents,
  initialJobs,
  initialQuota,
}: QuizzesHubProps) {
  const router = useRouter();
  const [quizzes, setQuizzes] = useState<QuizSummaryItem[]>(initialQuizzes);
  const [jobs, setJobs] = useState<GenerationJob[]>(initialJobs);
  const [quota, setQuota] = useState(initialQuota);
  const [selectedDocId, setSelectedDocId] = useState(documents[0]?.id ?? "");
  const [questionCount, setQuestionCount] = useState(30);
  const [courseFilter, setCourseFilter] = useState("all");
  const [triggering, setTriggering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingQuiz, setDeletingQuiz] = useState<QuizSummaryItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const hadActiveRef = useRef(false);

  useEffect(() => {
    setQuizzes(initialQuizzes);
  }, [initialQuizzes]);

  useEffect(() => {
    setJobs(initialJobs);
  }, [initialJobs]);

  const activeJobs = useMemo(
    () =>
      jobs.filter(
        (j) => j.job_type === "quiz" && ACTIVE_STATUSES.has(j.status)
      ),
    [jobs]
  );

  const latestFailedJob = useMemo(() => {
    const latestQuizJob = jobs.find((j) => j.job_type === "quiz");
    return latestQuizJob?.status === "failed" ? latestQuizJob : undefined;
  }, [jobs]);

  useEffect(() => {
    if (activeJobs.length > 0) {
      hadActiveRef.current = true;
    } else if (hadActiveRef.current) {
      hadActiveRef.current = false;
      router.refresh();
    }

    if (activeJobs.length === 0) return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/jobs", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as {
          jobs?: GenerationJob[];
          quota?: { used: number; remaining: number; limit: number };
        };
        if (json.jobs) setJobs(json.jobs);
        if (json.quota) setQuota(json.quota);
      } catch {
        // retry on next interval
      }
    }, 2500);

    return () => clearInterval(timer);
  }, [activeJobs.length, router]);

  const filteredQuizzes = useMemo(() => {
    if (courseFilter === "all") return quizzes;
    return quizzes.filter((q) => q.course_id === courseFilter);
  }, [quizzes, courseFilter]);

  const handleGenerateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDocId) return;

    setTriggering(true);
    setError(null);

    try {
      const res = await fetch("/api/jobs/quizzes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId: selectedDocId,
          questionCount,
        }),
      });

      const json = (await res.json()) as {
        job?: GenerationJob;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };

      if (json.quota) setQuota(json.quota);

      if (!res.ok) {
        throw new Error(json.error || "Could not start quiz generation.");
      }

      if (json.job) {
        setJobs((prev) => [json.job!, ...prev]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate quiz."
      );
    } finally {
      setTriggering(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingQuiz) return;
    setIsDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/quizzes/${deletingQuiz.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not delete quiz.");
      }
      setQuizzes((prev) => prev.filter((q) => q.id !== deletingQuiz.id));
      setDeletingQuiz(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h1">Quizzes</h1>
          <p className="type-body mt-1 text-[#46507a]">
            Multiple-choice practice quizzes generated from your lecture PDFs with
            explanations and saved scores.
          </p>
        </div>

        <span className="type-badge inline-flex items-center self-start rounded-full bg-[#0a6de4]/15 px-3 py-1.5 text-[#070141] sm:self-auto">
          {quota.remaining} / {quota.limit} AI runs left today
        </span>
      </header>

      {/* Generate Quiz Panel */}
      <section aria-labelledby="generate-quiz-heading" className="panel space-y-4">
        <div>
          <h2 id="generate-quiz-heading" className="type-h3">
            Generate a new quiz
          </h2>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            Questions, explanations, and page citations are generated strictly from
            your uploaded notes.
          </p>
        </div>

        {documents.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] p-5 text-center">
            <p className="type-nav text-[#070141]">
              Upload a lecture PDF first to generate a quiz
            </p>
            <div className="mt-3 flex justify-center">
              <Link href="/courses" className="btn-primary">
                Go to Courses
              </Link>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => void handleGenerateQuiz(e)}
            className="grid gap-3 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-6">
              <label
                htmlFor="quiz-document-select"
                className="type-nav block text-[#070141]"
              >
                Lecture PDF
              </label>
              <select
                id="quiz-document-select"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.courseTitle} — {doc.file_name}
                    {doc.page_count ? ` (${doc.page_count}p)` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="quiz-count-select"
                className="type-nav block text-[#070141]"
              >
                Questions
              </label>
              <select
                id="quiz-count-select"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
              >
                <option value={5}>5 questions</option>
                <option value={10}>10 questions</option>
                <option value={15}>15 questions</option>
                <option value={20}>20 questions</option>
                <option value={25}>25 questions</option>
                <option value={30}>30 questions</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={
                  triggering ||
                  !selectedDocId ||
                  quota.remaining <= 0
                }
                className="btn-primary w-full"
              >
                {triggering ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                {triggering ? "Starting..." : "Generate quiz"}
              </button>
            </div>
          </form>
        )}

        {/* Active Quiz Job Progress */}
        {activeJobs.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="space-y-3 rounded-[10px] border border-[#1259cd]/45 bg-[#f6f8fc] p-4"
          >
            {activeJobs.map((job) => (
              <div key={job.id}>
                <div className="flex items-center justify-between gap-2">
                  <span className="type-nav flex items-center gap-2 text-[#070141]">
                    <Loader2
                      className="h-4 w-4 animate-spin text-[#1259cd]"
                      aria-hidden="true"
                    />
                    {job.stage_message || "Generating quiz in background..."}
                  </span>
                  <span className="type-badge text-[#1259cd]">{job.progress}%</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#d8e0f5]">
                  <div
                    className="h-full rounded-full bg-[#1259cd] transition-all duration-300"
                    style={{ width: `${Math.max(job.progress, 8)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {!error && latestFailedJob?.error_message && activeJobs.length === 0 && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[8px] border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Last quiz job failed: {latestFailedJob.error_message}</span>
          </div>
        )}
      </section>

      {/* Saved Quizzes List */}
      <section aria-labelledby="saved-quizzes-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="saved-quizzes-heading" className="type-h2">
            Saved quizzes ({filteredQuizzes.length})
          </h2>

          {courses.length > 1 && (
            <div>
              <label htmlFor="quiz-course-filter" className="sr-only">
                Filter quizzes by course
              </label>
              <select
                id="quiz-course-filter"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="h-11 rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
              >
                <option value="all">All courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {filteredQuizzes.length === 0 ? (
          <div className="panel border-dashed border-[#1259cd]/45 py-12 text-center">
            <ClipboardCheck
              className="mx-auto h-8 w-8 text-[#46507a]"
              aria-hidden="true"
            />
            <p className="type-h3 mt-3">No quizzes yet</p>
            <p className="type-body mt-1 text-[#46507a]">
              Select a lecture PDF above to generate your first multiple-choice
              practice quiz.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {filteredQuizzes.map((quiz) => (
              <article
                key={quiz.id}
                className="panel flex flex-col justify-between transition hover:border-[#0a6de4]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="type-badge rounded-full bg-[#1259cd]/12 px-2.5 py-1 text-[#070141]">
                      {quiz.courseTitle}
                    </span>

                    <button
                      type="button"
                      onClick={() => setDeletingQuiz(quiz)}
                      aria-label={`Delete ${quiz.title}`}
                      className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <h3 className="type-h3 mt-2.5">{quiz.title}</h3>

                  {quiz.documentName && (
                    <p className="type-badge mt-1.5 flex items-center gap-1.5 !font-normal text-[#46507a]">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      {quiz.documentName}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <span className="type-badge rounded-full bg-[#edf1fb] px-2.5 py-1 text-[#070141]">
                      {quiz.question_count} questions
                    </span>
                    {quiz.bestPercentage !== null ? (
                      <>
                        <span className="type-badge inline-flex items-center gap-1 rounded-full bg-[#0a6de4] px-2.5 py-1 text-white">
                          <Trophy className="h-3 w-3" aria-hidden="true" />
                          Best: {quiz.bestPercentage}%
                        </span>
                        <span className="type-badge inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          {quiz.attemptCount}{" "}
                          {quiz.attemptCount === 1 ? "attempt" : "attempts"}
                        </span>
                      </>
                    ) : (
                      <span className="type-badge rounded-full bg-[#f6f8fc] px-2.5 py-1 text-[#46507a]">
                        Not attempted yet
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-5 border-t border-[#e7ecf8] pt-4">
                  <Link
                    href={`/quizzes/${quiz.id}`}
                    className="btn-primary w-full justify-between"
                  >
                    <span>
                      {quiz.attemptCount > 0 ? "Take quiz again" : "Start quiz"}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deletingQuiz)}
        title={`Delete "${deletingQuiz?.title ?? "quiz"}"?`}
        description="This permanently removes the quiz, all its questions, and its saved score history."
        confirmLabel="Delete quiz"
        destructive
        loading={isDeleting}
        onCancel={() => setDeletingQuiz(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
