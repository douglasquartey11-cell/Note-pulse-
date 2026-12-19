"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  X,
} from "lucide-react";

interface SourceViewerModalProps {
  open: boolean;
  onClose: () => void;
  documentId: string;
  pageNumber: number;
}

export function SourceViewerModal({
  open,
  onClose,
  documentId,
  pageNumber,
}: SourceViewerModalProps) {
  const [page, setPage] = useState(pageNumber);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{
    fileName: string;
    unitLabel: string;
    pageNumber: number;
    totalPages: number;
    text: string;
  } | null>(null);

  useEffect(() => {
    setPage(pageNumber);
  }, [pageNumber, documentId]);

  useEffect(() => {
    if (!open || !documentId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetch(
      `/api/documents/${encodeURIComponent(documentId)}/source?page=${page}`
    )
      .then(async (res) => {
        const json = (await res.json()) as {
          fileName?: string;
          unitLabel?: string;
          pageNumber?: number;
          totalPages?: number;
          text?: string;
          error?: string;
        };
        if (!res.ok || !json.fileName) {
          throw new Error(json.error ?? "Could not load source page.");
        }
        if (!cancelled) {
          setData({
            fileName: json.fileName,
            unitLabel: json.unitLabel ?? "Page",
            pageNumber: json.pageNumber ?? page,
            totalPages: json.totalPages ?? page,
            text: json.text ?? "",
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not load source page."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, documentId, page]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#050026]/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-viewer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Uploaded Source Verification
            </p>
            <h2
              id="source-viewer-title"
              className="mt-1 truncate text-base font-bold text-ink"
            >
              {data
                ? `${data.fileName} — ${data.unitLabel} ${data.pageNumber} of ${data.totalPages}`
                : `Loading page ${page}...`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source viewer"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-muted text-ink-muted hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Extracting exact text from your uploaded file...
            </div>
          ) : error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : data ? (
            <pre className="whitespace-pre-wrap break-words rounded-xl border border-border bg-surface-muted/45 p-4 font-sans text-sm leading-relaxed text-ink">
              {data.text}
            </pre>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn-secondary !h-9 inline-flex items-center gap-1 px-3 text-xs disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </button>
            <button
              type="button"
              disabled={loading || (data ? page >= data.totalPages : false)}
              onClick={() => setPage((p) => p + 1)}
              className="btn-secondary !h-9 inline-flex items-center gap-1 px-3 text-xs disabled:opacity-50"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary !h-9 px-4 text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
