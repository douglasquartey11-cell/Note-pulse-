"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpenCheck,
  BookText,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Loader2,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { DocumentSummaryRecord } from "@/types/database";
import type { SummaryDepth } from "@/lib/ai/schemas";
import { formatSummaryAsMarkdown } from "@/lib/summaries/format";
import { downloadSummaryAsPdf } from "@/lib/summaries/export-pdf";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export interface SummarizerDocumentOption {
  id: string;
  course_id: string;
  courseTitle: string;
  file_name: string;
  page_count: number | null;
}

interface SummarizerHubProps {
  initialSummaries: DocumentSummaryRecord[];
  documents: SummarizerDocumentOption[];
  initialQuota: { used: number; remaining: number; limit: number };
  activeModelLabel: string;
  tableMissing: boolean;
}

const LOCAL_CACHE_KEY = "notepulse_local_summaries_v1";

const DEPTH_OPTIONS: Array<{
  value: SummaryDepth;
  label: string;
  description: string;
}> = [
  {
    value: "executive",
    label: "Quick (1-min summary)",
    description: "Fast high-yield overview & top takeaways",
  },
  {
    value: "comprehensive",
    label: "Standard (5-min revision)",
    description: "Balanced sections, key terms & review questions",
  },
  {
    value: "deep_dive",
    label: "Detailed (Full study notes)",
    description: "Thorough breakdown for full books & dense decks",
  },
];

const ACCEPTED_TYPES = ".pdf,.epub,.ppt,.pptx,.txt,.md";

export function SummarizerHub({
  initialSummaries,
  documents,
  initialQuota,
  activeModelLabel,
  tableMissing,
}: SummarizerHubProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [sourceMode, setSourceMode] = useState<"upload" | "library">(
    "upload"
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string>(
    documents[0]?.id ?? ""
  );
  const [depth, setDepth] = useState<SummaryDepth>("comprehensive");
  const [summaries, setSummaries] =
    useState<DocumentSummaryRecord[]>(initialSummaries);
  const [activeSummaryId, setActiveSummaryId] = useState<string | null>(
    initialSummaries[0]?.id ?? null
  );
  const [quota, setQuota] = useState(initialQuota);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressStage, setProgressStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>(
    {}
  );
  const [deletingSummary, setDeletingSummary] =
    useState<DocumentSummaryRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Merge any locally cached summaries if migration 0003 hasn't been applied yet
  useEffect(() => {
    if (!tableMissing) return;
    try {
      const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as DocumentSummaryRecord[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        setSummaries(parsed);
        setActiveSummaryId((prev) => prev ?? parsed[0]?.id ?? null);
      }
    } catch {
      // Ignore malformed cache
    }
  }, [tableMissing]);

  const persistLocalCache = (items: DocumentSummaryRecord[]) => {
    try {
      window.localStorage.setItem(
        LOCAL_CACHE_KEY,
        JSON.stringify(items.slice(0, 15))
      );
    } catch {
      // Storage unavailable
    }
  };

  const activeSummary = useMemo(
    () =>
      summaries.find((s) => s.id === activeSummaryId) ?? summaries[0] ?? null,
    [summaries, activeSummaryId]
  );

  const handleFileChosen = (file: File | null) => {
    setError(null);
    if (!file) return;
    if (file.size > 100 * 1024 * 1024) {
      setError("File exceeds the 100 MB limit for summarization.");
      return;
    }
    setSelectedFile(file);
  };

  async function parseJsonSafely<T>(res: Response): Promise<T | null> {
    const raw = await res.text();
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  const handleSummarize = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusNotice(null);

    if (sourceMode === "upload" && !selectedFile) {
      setError(
        "Choose a book (.epub, .pdf, .txt) or presentation (.ppt, .pptx) file first."
      );
      return;
    }
    if (sourceMode === "library" && !selectedDocId) {
      setError("Select one of your uploaded course lectures first.");
      return;
    }

    setIsGenerating(true);

    try {
      let res: Response;
      if (sourceMode === "upload" && selectedFile) {
        // Upload directly to Supabase Storage first so files > 4.5 MB bypass Vercel's serverless body limit
        setProgressStage("Uploading file securely…");
        const initRes = await fetch("/api/summaries/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: selectedFile.name,
            fileSizeBytes: selectedFile.size,
          }),
        });

        const initJson = await parseJsonSafely<{
          storagePath?: string;
          signedUrl?: string;
          contentType?: string;
          error?: string;
        }>(initRes);

        if (!initRes.ok || !initJson?.signedUrl || !initJson?.storagePath) {
          throw new Error(
            initJson?.error ||
              "Could not initialize secure file upload. Please try again."
          );
        }

        const uploadRes = await fetch(initJson.signedUrl, {
          method: "PUT",
          headers: {
            "Content-Type":
              initJson.contentType || "application/octet-stream",
            "x-upsert": "true",
          },
          body: selectedFile,
        });

        if (!uploadRes.ok) {
          throw new Error(
            uploadRes.status === 413
              ? "This file is too large for your storage bucket limit. Try a file under 20 MB."
              : "Could not upload the file to storage. Check your connection and try again."
          );
        }

        setProgressStage("Analyzing & summarizing with AI…");
        res = await fetch("/api/summaries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storagePath: initJson.storagePath,
            fileName: selectedFile.name,
            depth,
          }),
        });
      } else {
        setProgressStage("Analyzing & summarizing with AI…");
        res = await fetch("/api/summaries", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            documentId: selectedDocId,
            depth,
          }),
        });
      }

      const json = await parseJsonSafely<{
        summary?: DocumentSummaryRecord;
        persisted?: boolean;
        truncatedForContext?: boolean;
        quota?: { used: number; remaining: number; limit: number };
        error?: string;
      }>(res);

      if (json?.quota) setQuota(json.quota);

      if (!res.ok || !json?.summary) {
        if (res.status === 413) {
          throw new Error(
            "This file exceeded the upload payload limit. Please try again or upload a smaller file."
          );
        }
        if (res.status === 504 || res.status === 502) {
          throw new Error(
            json?.error ||
              "The AI took longer than the server timeout on this document. Try selecting 'Executive Brief' depth or a smaller file."
          );
        }
        throw new Error(
          json?.error ||
            `Could not summarize this document (status ${res.status}). Please try again.`
        );
      }

      const nextList = [json.summary, ...summaries];
      setSummaries(nextList);
      setActiveSummaryId(json.summary.id);
      setRevealedHints({});

      if (!json.persisted) {
        persistLocalCache(nextList);
        setStatusNotice(
          "Summary generated! Run supabase/migrations/0003_document_summaries.sql in Supabase SQL Editor to sync saved summaries across devices."
        );
      } else if (json.truncatedForContext) {
        setStatusNotice(
          "Very long book: summarized using the first ~360,000 characters within the model context window."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate summary."
      );
    } finally {
      setIsGenerating(false);
      setProgressStage(null);
    }
  };

  const handleCopyMarkdown = async (summary: DocumentSummaryRecord) => {
    try {
      await navigator.clipboard.writeText(formatSummaryAsMarkdown(summary));
      setCopiedId(summary.id);
      setTimeout(() => setCopiedId((cur) => (cur === summary.id ? null : cur)), 2000);
    } catch {
      setError("Could not copy to clipboard.");
    }
  };

  const handleDownloadMarkdown = (summary: DocumentSummaryRecord) => {
    const md = formatSummaryAsMarkdown(summary);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug =
      summary.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "summary";
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}-summary.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleDownloadPdf = async (summary: DocumentSummaryRecord) => {
    setError(null);
    setExportingPdfId(summary.id);
    try {
      await downloadSummaryAsPdf(summary);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not export summary as PDF."
      );
    } finally {
      setExportingPdfId((cur) => (cur === summary.id ? null : cur));
    }
  };

  const handleDownloadSvgDiagram = (title: string, svgMarkup: string) => {
    const blob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 48) || "diagram";
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleConfirmDelete = async () => {
    if (!deletingSummary) return;
    setIsDeleting(true);
    setError(null);
    try {
      if (!tableMissing) {
        await fetch(`/api/summaries/${deletingSummary.id}`, {
          method: "DELETE",
        });
      }
      const remaining = summaries.filter((s) => s.id !== deletingSummary.id);
      setSummaries(remaining);
      if (tableMissing) persistLocalCache(remaining);
      if (activeSummaryId === deletingSummary.id) {
        setActiveSummaryId(remaining[0]?.id ?? null);
      }
      setDeletingSummary(null);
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
          <h1 className="type-h1">Book, PDF &amp; PPT Summarizer</h1>
          <p className="type-body mt-1 text-[#46507a]">
            Distill entire books (.epub, .pdf, .txt) and PowerPoint decks (.ppt,
            .pptx) into structured study guides with citations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <span className="type-badge inline-flex items-center gap-1.5 rounded-full bg-[#1259cd] px-3 py-1.5 text-white">
            <BookText className="h-3.5 w-3.5" aria-hidden="true" />
            {activeModelLabel}
          </span>
          <span className="type-badge inline-flex items-center rounded-full bg-[#0a6de4]/15 px-3 py-1.5 text-[#070141]">
            {quota.remaining} / {quota.limit} AI runs left today
          </span>
        </div>
      </header>

      {/* Input & Depth Controls */}
      <section aria-labelledby="summarizer-form-heading" className="panel space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="summarizer-form-heading" className="type-h3">
              Choose source material
            </h2>
            <p className="type-badge mt-1 !font-normal text-[#46507a]">
              Supports up to 100 MB and 1,000 pages/chapters. Grounded strictly in
              your uploaded text.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Summary input source"
            className="inline-flex rounded-[10px] border border-[#d8e0f5] bg-[#edf1fb] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === "upload"}
              onClick={() => setSourceMode("upload")}
              className={`type-badge cursor-pointer rounded-[8px] px-3 py-2 transition ${
                sourceMode === "upload"
                  ? "bg-[#0a6de4] text-white shadow-sm"
                  : "text-[#46507a] hover:text-[#070141]"
              }`}
            >
              Upload Book / File
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === "library"}
              onClick={() => setSourceMode("library")}
              className={`type-badge cursor-pointer rounded-[8px] px-3 py-2 transition ${
                sourceMode === "library"
                  ? "bg-[#0a6de4] text-white shadow-sm"
                  : "text-[#46507a] hover:text-[#070141]"
              }`}
            >
              Uploaded Lectures ({documents.length})
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleSummarize(e)} className="space-y-5">
          {sourceMode === "upload" ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                handleFileChosen(dropped);
              }}
              className={`flex flex-col items-center justify-center rounded-[12px] border-2 border-dashed px-6 py-8 text-center transition ${
                isDragging
                  ? "border-[#0a6de4] bg-[#0a6de4]/15"
                  : "glass-inset border-[#c4d0ee]"
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#1259cd] text-white">
                <UploadCloud className="h-6 w-6" aria-hidden="true" />
              </div>

              {selectedFile ? (
                <div className="mt-3 space-y-1">
                  <p className="type-nav font-semibold text-[#070141]">
                    {selectedFile.name}
                  </p>
                  <p className="type-badge !font-normal text-[#46507a]">
                    {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Ready
                    to summarize
                  </p>
                </div>
              ) : (
                <div className="mt-3 space-y-1">
                  <p className="type-nav text-[#070141]">
                    Drop a book, PDF, or PowerPoint here
                  </p>
                  <p className="type-badge !font-normal text-[#46507a]">
                    Accepts .pdf, .epub, .ppt, .pptx, .txt, .md (up to 100 MB)
                  </p>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_TYPES}
                onChange={(e) =>
                  handleFileChosen(e.target.files?.[0] ?? null)
                }
                className="sr-only"
                aria-label="Choose book, PDF, or PowerPoint file to summarize"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-secondary mt-4 cursor-pointer"
              >
                {selectedFile ? "Choose a different file" : "Browse files"}
              </button>
            </div>
          ) : documents.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[#c4d0ee] bg-[#f6f8fc] p-6 text-center">
              <p className="type-nav text-[#070141]">
                No course lectures uploaded yet
              </p>
              <p className="type-badge mt-1 !font-normal text-[#46507a]">
                Switch to &ldquo;Upload Book / File&rdquo; above or upload a
                lecture in Courses.
              </p>
            </div>
          ) : (
            <div>
              <label
                htmlFor="summary-lecture-select"
                className="type-nav block text-[#070141]"
              >
                Select an uploaded lecture
              </label>
              <select
                id="summary-lecture-select"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="mt-1.5 block h-11 w-full rounded-[8px] border border-[#c4d0ee] bg-white px-3.5 text-[15px] text-[#070141] focus:border-[#1259cd] focus:outline-none focus:ring-2 focus:ring-[#1259cd]/20"
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.courseTitle} — {doc.file_name}
                    {doc.page_count ? ` (${doc.page_count}p)` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Depth Selector */}
          <fieldset className="space-y-2.5">
            <legend className="type-nav text-[#070141]">Summary depth</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {DEPTH_OPTIONS.map((opt) => {
                const selected = depth === opt.value;
                return (
                  <label
                    key={opt.value}
                    className={`flex cursor-pointer flex-col rounded-[10px] border p-3.5 transition ${
                      selected
                        ? "border-[#0a6de4] bg-[#0a6de4]/15 ring-1 ring-[#0a6de4]"
                        : "glass-inset border-[#d8e0f5] hover:border-[#0a6de4]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="summary-depth"
                      value={opt.value}
                      checked={selected}
                      onChange={() => setDepth(opt.value)}
                      className="sr-only"
                    />
                    <span className="type-nav font-semibold text-[#070141]">
                      {opt.label}
                    </span>
                    <span className="type-badge mt-1 !font-normal text-[#46507a]">
                      {opt.description}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="type-badge !font-normal text-[#46507a]">
              Deep reasoning analysis may take 15–45 seconds on full books.
            </p>
            <button
              type="submit"
              disabled={
                isGenerating ||
                quota.remaining <= 0 ||
                (sourceMode === "upload" ? !selectedFile : !selectedDocId)
              }
              className="btn-primary cursor-pointer"
            >
              {isGenerating ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  {progressStage || `Synthesizing with ${activeModelLabel}...`}
                </>
              ) : (
                <>
                  <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
                  Generate summary
                </>
              )}
            </button>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-start gap-2.5 rounded-[10px] border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2.5 rounded-[10px] border border-[#1259cd]/30 bg-[#0a6de4]/15 p-3.5 text-sm text-[#070141]"
          >
            <FileText
              className="mt-0.5 h-4 w-4 shrink-0 text-[#1259cd]"
              aria-hidden="true"
            />
            <span>{statusNotice}</span>
          </div>
        )}
      </section>

      {/* Summary Viewer + History */}
      {summaries.length === 0 ? (
        <section className="panel border-dashed border-[#1259cd]/45 py-12 text-center">
          <BookText
            className="mx-auto h-8 w-8 text-[#46507a]"
            aria-hidden="true"
          />
          <p className="type-h3 mt-3">No summaries yet</p>
          <p className="type-body mt-1 text-[#46507a]">
            Upload a book, PDF, or PowerPoint above to create your first
            high-reasoning study summary.
          </p>
        </section>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Saved Summaries Selector */}
          <aside className="space-y-2.5 lg:col-span-4">
            <h2 className="type-h3 px-1">
              Saved summaries ({summaries.length})
            </h2>
            <ul className="space-y-2.5">
              {summaries.map((item) => {
                const isSelected = activeSummary?.id === item.id;
                return (
                  <li key={item.id}>
                    <div
                      className={`panel flex items-start justify-between gap-2 !p-4 transition ${
                        isSelected
                          ? "!border-[#0a6de4] ring-1 ring-[#0a6de4]"
                          : "hover:border-[#0a6de4]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSummaryId(item.id);
                          setRevealedHints({});
                        }}
                        className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
                      >
                        <p className="type-nav truncate font-semibold text-[#070141]">
                          {item.title}
                        </p>
                        <p className="type-badge mt-1 truncate !font-normal text-[#46507a]">
                          {item.source_name}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <span className="type-badge rounded-full bg-[#0a6de4]/15 px-2 py-0.5 text-[#070141]">
                            {item.page_count} {item.unit_label}
                            {item.page_count === 1 ? "" : "s"}
                          </span>
                          <span className="type-badge rounded-full bg-[#edf1fb] px-2 py-0.5 text-[#46507a]">
                            {item.model_used}
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeletingSummary(item)}
                        aria-label={`Delete ${item.title}`}
                        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[#46507a] hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </aside>

          {/* Active Summary Reading Pane */}
          {activeSummary && (
            <article className="panel space-y-6 lg:col-span-8">
              <div className="flex flex-col gap-3 border-b border-[#e7ecf8] pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="type-badge rounded-full bg-[#0a6de4] px-2.5 py-1 uppercase text-white">
                      {activeSummary.source_kind}
                    </span>
                    <span className="type-badge rounded-full bg-[#1259cd]/12 px-2.5 py-1 text-[#070141]">
                      {activeSummary.page_count} {activeSummary.unit_label}
                      {activeSummary.page_count === 1 ? "" : "s"}
                    </span>
                    <span className="type-badge rounded-full bg-[#edf1fb] px-2.5 py-1 text-[#46507a]">
                      {activeSummary.model_used}
                    </span>
                  </div>
                  <h2 className="type-h2 mt-2.5">{activeSummary.title}</h2>
                  <p className="type-badge mt-1 !font-normal text-[#46507a]">
                    Source: {activeSummary.source_name}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDownloadPdf(activeSummary)}
                    disabled={exportingPdfId === activeSummary.id}
                    className="btn-primary !h-10 cursor-pointer !px-3.5 !text-xs"
                  >
                    {exportingPdfId === activeSummary.id ? (
                      <>
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        Building PDF…
                      </>
                    ) : (
                      <>
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        Download PDF
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadMarkdown(activeSummary)}
                    className="btn-secondary !h-10 cursor-pointer !px-3 !text-xs"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download .md
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyMarkdown(activeSummary)}
                    className="btn-secondary !h-10 cursor-pointer !px-3 !text-xs"
                  >
                    {copiedId === activeSummary.id ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Executive Overview */}
              <section className="space-y-2">
                <h3 className="type-h3">Overview</h3>
                <p className="type-body whitespace-pre-wrap text-[#1e2454]">
                  {activeSummary.overview}
                </p>
              </section>

              {/* Key Takeaways */}
              {activeSummary.key_takeaways.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="type-h3">Key takeaways</h3>
                  <ul className="space-y-2">
                    {activeSummary.key_takeaways.map((point, idx) => (
                      <li
                        key={idx}
                        className="glass-inset flex items-start gap-3 rounded-[10px] px-4 py-3"
                      >
                        <span className="type-badge mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0a6de4] text-white">
                          {idx + 1}
                        </span>
                        <span className="type-body text-[#070141]">{point}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Section-by-Section Breakdown */}
              {activeSummary.sections.length > 0 && (
                <section className="space-y-3">
                  <h3 className="type-h3 flex items-center gap-2">
                    <Layers
                      className="h-5 w-5 text-[#1259cd]"
                      aria-hidden="true"
                    />
                    Detailed section breakdown
                  </h3>
                  <div className="space-y-3">
                    {activeSummary.sections.map((sec, idx) => (
                      <div
                        key={idx}
                        className="glass-inset space-y-2.5 rounded-[12px] p-4 sm:p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="type-h3">{sec.heading}</h4>
                          <span className="type-badge rounded-full bg-[#0a6de4]/15 px-2.5 py-1 text-[#070141]">
                            {sec.page_range}
                          </span>
                        </div>
                        <p className="type-body whitespace-pre-wrap text-[#1e2454]">
                          {sec.summary}
                        </p>
                        {sec.key_points.length > 0 && (
                          <ul className="list-disc space-y-1 pl-5 text-sm text-[#46507a]">
                            {sec.key_points.map((kp, kpIdx) => (
                              <li key={kpIdx}>{kp}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Worked Calculations & Formulas (shown when quantitative content is present) */}
              {activeSummary.calculations &&
                activeSummary.calculations.length > 0 && (
                  <section className="space-y-3">
                    <h3 className="type-h3 flex items-center gap-2">
                      <Calculator
                        className="h-5 w-5 text-[#1259cd]"
                        aria-hidden="true"
                      />
                      Formulas &amp; worked calculations
                    </h3>
                    <div className="space-y-3">
                      {activeSummary.calculations.map((calc, idx) => (
                        <div
                          key={idx}
                          className="glass-inset space-y-3 rounded-[12px] p-4 sm:p-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="type-h3">{calc.title}</h4>
                            {calc.source_page && (
                              <span className="type-badge rounded-full bg-[#0a6de4]/15 px-2.5 py-1 text-[#070141]">
                                {activeSummary.unit_label} {calc.source_page}
                              </span>
                            )}
                          </div>

                          <div className="overflow-x-auto rounded-[10px] border border-[#1259cd]/25 bg-[#f6f8fc] px-4 py-3 font-mono text-[15px] font-semibold text-[#070141]">
                            {calc.formula}
                          </div>

                          {calc.variables && calc.variables.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {calc.variables.map((v, vIdx) => (
                                <span
                                  key={vIdx}
                                  className="type-badge rounded-[8px] border border-[#d8e0f5] bg-white px-2.5 py-1 !font-normal text-[#46507a]"
                                >
                                  <strong className="font-mono font-semibold text-[#070141]">
                                    {v.symbol}
                                  </strong>{" "}
                                  = {v.meaning}
                                  {v.unit ? ` (${v.unit})` : ""}
                                </span>
                              ))}
                            </div>
                          )}

                          <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-[#1e2454]">
                            {calc.steps.map((step, sIdx) => (
                              <li key={sIdx}>{step}</li>
                            ))}
                          </ol>

                          <div className="inline-flex flex-wrap items-center gap-2 rounded-[8px] bg-[#0a6de4] px-3.5 py-2 text-sm font-semibold text-white">
                            <span>Result:</span>
                            <span className="font-mono">{calc.result}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

              {/* Visual Diagrams & Extracted Source Figures (shown when visuals clarify concepts) */}
              {((activeSummary.diagrams && activeSummary.diagrams.length > 0) ||
                (activeSummary.source_images &&
                  activeSummary.source_images.length > 0)) && (
                <section className="space-y-3">
                  <h3 className="type-h3 flex items-center gap-2">
                    <ImageIcon
                      className="h-5 w-5 text-[#1259cd]"
                      aria-hidden="true"
                    />
                    Visual diagrams &amp; figures
                  </h3>

                  {activeSummary.diagrams &&
                    activeSummary.diagrams.length > 0 && (
                      <div className="grid gap-4">
                        {activeSummary.diagrams.map((diagram, idx) => (
                          <figure
                            key={`diag-${idx}`}
                            className="glass-inset space-y-3 rounded-[12px] p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="type-nav font-semibold text-[#070141]">
                                  {diagram.title}
                                </span>
                                {diagram.source_page && (
                                  <span className="type-badge rounded-full bg-[#0a6de4]/15 px-2.5 py-0.5 text-[#070141]">
                                    {activeSummary.unit_label}{" "}
                                    {diagram.source_page}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDownloadSvgDiagram(
                                    diagram.title,
                                    diagram.svg_markup
                                  )
                                }
                                className="type-badge inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[#c4d0ee] bg-white px-2.5 py-1.5 text-[#070141] transition hover:border-[#0a6de4] hover:text-[#0a6de4]"
                              >
                                <Download
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                Save SVG
                              </button>
                            </div>

                            <div
                              className="overflow-hidden rounded-[10px] border border-[#d8e0f5] bg-[#f6f8fc] p-2 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-h-[360px] [&_svg]:w-full"
                              dangerouslySetInnerHTML={{
                                __html: diagram.svg_markup,
                              }}
                            />

                            <figcaption className="text-sm text-[#46507a]">
                              {diagram.caption}
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    )}

                  {activeSummary.source_images &&
                    activeSummary.source_images.length > 0 && (
                      <div className="grid gap-4 sm:grid-cols-2">
                        {activeSummary.source_images.map((img) => (
                          <figure
                            key={img.id}
                            className="glass-inset flex flex-col justify-between space-y-2.5 rounded-[12px] p-3.5"
                          >
                            <div className="flex items-center justify-center overflow-hidden rounded-[8px] border border-[#d8e0f5] bg-white p-2">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={img.dataUrl}
                                alt={img.caption}
                                className="max-h-56 w-auto object-contain"
                              />
                            </div>
                            <figcaption className="type-badge !font-normal text-[#46507a]">
                              {img.caption}
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    )}
                </section>
              )}

              {/* Key Terms & Concepts */}
              {activeSummary.key_terms.length > 0 && (
                <section className="space-y-3">
                  <h3 className="type-h3">Key terms &amp; formulas</h3>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    {activeSummary.key_terms.map((item, idx) => (
                      <div
                        key={idx}
                        className="glass-inset rounded-[10px] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <dt className="type-nav font-semibold text-[#070141]">
                            {item.term}
                          </dt>
                          {item.source_page && (
                            <span className="type-badge shrink-0 rounded-full bg-[#edf1fb] px-2 py-0.5 text-[#46507a]">
                              {activeSummary.unit_label} {item.source_page}
                            </span>
                          )}
                        </div>
                        <dd className="mt-1.5 text-sm leading-relaxed text-[#46507a]">
                          {item.definition}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}

              {/* Self-Check Study Questions */}
              {activeSummary.study_questions.length > 0 && (
                <section className="space-y-3">
                  <h3 className="type-h3 flex items-center gap-2">
                    <HelpCircle
                      className="h-5 w-5 text-[#1259cd]"
                      aria-hidden="true"
                    />
                    Self-check review questions
                  </h3>
                  <div className="space-y-2.5">
                    {activeSummary.study_questions.map((item, idx) => {
                      const key = `${activeSummary.id}-${idx}`;
                      const open = Boolean(revealedHints[key]);
                      return (
                        <div
                          key={key}
                          className="glass-inset rounded-[10px] p-4"
                        >
                          <p className="type-nav font-semibold text-[#070141]">
                            {idx + 1}. {item.question}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedHints((prev) => ({
                                ...prev,
                                [key]: !prev[key],
                              }))
                            }
                            className="type-badge mt-2 inline-flex cursor-pointer items-center gap-1 text-[#1259cd] hover:underline focus-visible:outline-2 focus-visible:outline-[#0a6de4]"
                          >
                            {open ? (
                              <>
                                <ChevronUp
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Hide hint
                              </>
                            ) : (
                              <>
                                <ChevronDown
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Show answer pointer
                              </>
                            )}
                          </button>
                          {open && (
                            <p className="mt-2 rounded-[8px] border-l-2 border-[#0a6de4] bg-[#f6f8fc] px-3 py-2 text-sm text-[#46507a]">
                              {item.hint}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </article>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingSummary)}
        title={`Delete "${deletingSummary?.title ?? "summary"}"?`}
        description="This permanently removes this saved summary."
        confirmLabel="Delete summary"
        destructive
        loading={isDeleting}
        onCancel={() => setDeletingSummary(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
