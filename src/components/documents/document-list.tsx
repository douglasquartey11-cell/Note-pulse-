"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { GenerationJob, StudyDocument } from "@/types/database";
import { formatFileSize } from "@/lib/pdf/validation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface DocumentListProps {
  courseId: string;
  documents: StudyDocument[];
  initialJobs: GenerationJob[];
  initialQuota: { used: number; remaining: number; limit: number };
  cardCountByDoc: Record<string, number>;
}

const ACTIVE_JOB_STATUSES = new Set([
  "queued",
  "extracting",
  "generating",
  "validating",
]);

const STATUS_BADGE: Record<
  StudyDocument["status"],
  { label: string; className: string }
> = {
  uploading: {
    label: "Uploading",
    className: "bg-[#edf1fb] text-[#46507a]",
  },
  uploaded: {
    label: "Uploaded",
    className: "bg-[#1259cd]/12 text-[#070141]",
  },
  processing: {
    label: "Generating",
    className: "bg-[#0a6de4]/15 text-[#070141]",
  },
  ready: {
    label: "Ready",
    className: "bg-emerald-50 text-emerald-800",
  },
  failed: {
    label: "Failed",
    className: "bg-red-50 text-red-800",
  },
};

export function DocumentList({
  courseId,
  documents,
  initialJobs,
  initialQuota,
  cardCountByDoc,
}: DocumentListProps) {
  const router = useRouter();
  const [jobs, setJobs] = useState<GenerationJob[]>(initialJobs);
  const [quota, setQuota] = useState(initialQuota);
  const [triggeringDocId, setTriggeringDocId] = useState<string | null>(null);
  const [triggeringQuizDocId, setTriggeringQuizDocId] = useState<string | null>(
    null
  );
  const [deletingDoc, setDeletingDoc] = useState<StudyDocument | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hadActiveJobRef = useRef(false);

  const hasActiveJobs = useMemo(
    () => jobs.some((job) => ACTIVE_JOB_STATUSES.has(job.status)),
    [jobs]
  );

  // Latest flashcard job per document
  const latestJobByDoc = useMemo(() => {
    const map = new Map<string, GenerationJob>();
    for (const job of jobs) {
      if (job.job_type !== "flashcards" || !job.document_id) continue;
      if (!map.has(job.document_id)) {
        map.set(job.document_id, job);
      }
    }
    return map;
  }, [jobs]);

  // Poll live background job progress every 2.5s while any job is active
  useEffect(() => {
    if (hasActiveJobs) {
      hadActiveJobRef.current = true;
    } else if (hadActiveJobRef.current) {
      hadActiveJobRef.current = false;
      router.refresh();
    }

    if (!hasActiveJobs) return;

    const intervalId = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs?courseId=${courseId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          jobs?: GenerationJob[];
          quota?: { used: number; remaining: number; limit: number };
        };
        if (data.jobs) setJobs(data.jobs);
        if (data.quota) setQuota(data.quota);
      } catch {
        // Ignore transient poll errors; next tick will retry
      }
    }, 2500);

    return () => clearInterval(intervalId);
  }, [hasActiveJobs, courseId, router]);

  const handleGenerate = async (doc: StudyDocument) => {
    setError(null);
    setTriggeringDocId(doc.id);
    try {
      const res = await fetch("/api/jobs/flashcards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: doc.id }),
      });
      const json = (await res.json()) as {
        job?: GenerationJob;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };

      if (json.quota) setQuota(json.quota);

      if (!res.ok) {
        throw new Error(json.error || "Failed to start flashcard generation.");
      }

      if (json.job) {
        setJobs((prev) => [json.job!, ...prev]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not start generation job."
      );
      router.refresh();
    } finally {
      setTriggeringDocId(null);
    }
  };

  const handleGenerateQuiz = async (doc: StudyDocument) => {
    setError(null);
    setTriggeringQuizDocId(doc.id);
    try {
      const res = await fetch("/api/jobs/quizzes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: doc.id, questionCount: 30 }),
      });
      const json = (await res.json()) as {
        job?: GenerationJob;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      };
      if (json.quota) setQuota(json.quota);
      if (!res.ok) {
        throw new Error(json.error || "Failed to start quiz generation.");
      }
      if (json.job) {
        setJobs((prev) => [json.job!, ...prev]);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not start quiz generation."
      );
    } finally {
      setTriggeringQuizDocId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingDoc) return;
    setIsDeleting(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${deletingDoc.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not delete PDF.");
      }
      setDeletingDoc(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setIsDeleting(false);
    }
  };

  const activeJobs = jobs.filter((j) => ACTIVE_JOB_STATUSES.has(j.status));

  return (
    <section aria-labelledby="documents-heading" className="panel space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="documents-heading" className="type-h3">
          Uploaded lectures ({documents.length})
        </h2>
        <span className="type-badge inline-flex items-center rounded-full bg-[#0a6de4]/15 px-3 py-1.5 text-[#070141]">
          {quota.remaining} / {quota.limit} AI runs left today
        </span>
      </div>

      {/* Live background job progress banner */}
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
                  {job.stage_message || "Generating flashcards in background..."}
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
          aria-live="assertive"
          className="flex items-start gap-2 rounded-[8px] border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {documents.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] px-5 py-8 text-center">
          <FileText
            className="mx-auto h-7 w-7 text-[#46507a]"
            aria-hidden="true"
          />
          <p className="type-nav mt-2 text-[#070141]">
            No lecture PDFs uploaded yet
          </p>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            Upload your first lecture PDF above to generate source-cited flashcards.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="type-badge border-b border-[#d8e0f5] uppercase tracking-wide text-[#46507a]">
                <th scope="col" className="py-3 pr-4">
                  Lecture
                </th>
                <th scope="col" className="px-3 py-3">
                  Pages / Slides
                </th>
                <th scope="col" className="px-3 py-3">
                  Cards
                </th>
                <th scope="col" className="px-3 py-3">
                  Status
                </th>
                <th scope="col" className="py-3 pl-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e7ecf8]">
              {documents.map((doc) => {
                const latestJob = latestJobByDoc.get(doc.id);
                const jobActive =
                  latestJob && ACTIVE_JOB_STATUSES.has(latestJob.status);
                const effectiveStatus: StudyDocument["status"] = jobActive
                  ? "processing"
                  : latestJob?.status === "failed"
                    ? "failed"
                    : doc.status;
                const badge =
                  STATUS_BADGE[effectiveStatus] ?? STATUS_BADGE.uploaded;
                const cardCount = cardCountByDoc[doc.id] ?? 0;
                const displayError =
                  latestJob?.status === "failed"
                    ? latestJob.error_message
                    : doc.error_message;
                const isTriggering = triggeringDocId === doc.id;

                return (
                  <tr key={doc.id} className="hover:bg-[#f6f8fc]/70">
                    <td className="py-3.5 pr-4">
                      <div className="flex items-start gap-2.5">
                        <FileText
                          className="mt-1 h-4 w-4 shrink-0 text-[#1259cd]"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="type-nav truncate text-[#070141]">
                              {doc.file_name}
                            </p>
                            {doc.module_label && (
                              <span className="type-badge rounded-full bg-[#0a6de4]/12 px-2 py-0.5 text-[#1259cd]">
                                {doc.module_label}
                              </span>
                            )}
                          </div>
                          <p className="type-badge mt-0.5 !font-normal text-[#46507a]">
                            {formatFileSize(doc.file_size_bytes)}
                          </p>
                          {latestJob?.status === "completed" &&
                            latestJob.result_count > 0 && (
                              <p className="type-badge mt-1 inline-flex items-center gap-1 text-emerald-800">
                                <CheckCircle2
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                Last run generated {latestJob.result_count} cards
                              </p>
                            )}
                          {displayError && (
                            <p className="mt-1 text-xs text-red-700">
                              {displayError}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="type-nav px-3 py-3.5 text-[#46507a]">
                      {doc.page_count ?? "—"}
                    </td>
                    <td className="type-nav px-3 py-3.5 text-[#070141]">
                      {cardCount}
                    </td>
                    <td className="px-3 py-3.5">
                      <span
                        className={`type-badge inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${badge.className}`}
                      >
                        {jobActive && (
                          <Loader2
                            className="h-3 w-3 animate-spin"
                            aria-hidden="true"
                          />
                        )}
                        {badge.label}
                      </span>
                    </td>
                    <td className="py-3.5 pl-3 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={
                            Boolean(jobActive) ||
                            isTriggering ||
                            quota.remaining <= 0
                          }
                          onClick={() => void handleGenerate(doc)}
                          className={
                            effectiveStatus === "failed"
                              ? "btn-highlight !h-10 !px-3 !text-xs"
                              : "btn-primary !h-10 !px-3 !text-xs"
                          }
                        >
                          {isTriggering || jobActive ? (
                            <>
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                              Generating...
                            </>
                          ) : effectiveStatus === "failed" ? (
                            <>
                              <RotateCcw
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              Retry cards
                            </>
                          ) : (
                            <>
                              {cardCount > 0 ? "Generate more" : "Generate cards"}
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={
                            triggeringQuizDocId === doc.id ||
                            quota.remaining <= 0
                          }
                          onClick={() => void handleGenerateQuiz(doc)}
                          className="btn-secondary !h-10 !px-3 !text-xs"
                        >
                          {triggeringQuizDocId === doc.id ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : null}
                          Quiz
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeletingDoc(doc)}
                          aria-label={`Delete ${doc.file_name}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-[8px] text-[#46507a] hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingDoc)}
        title={`Delete "${deletingDoc?.file_name ?? "PDF"}"?`}
        description="The PDF file will be permanently deleted from private storage. Existing flashcards generated from it will remain in your course unless deleted separately."
        confirmLabel="Delete PDF"
        destructive
        loading={isDeleting}
        onCancel={() => setDeletingDoc(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  );
}
