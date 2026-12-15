"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileUp,
  Loader2,
  UploadCloud,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ALLOWED_LECTURE_MIME_TYPES,
  detectLectureFileKind,
  formatFileSize,
  getCanonicalContentType,
  getLectureExtension,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
} from "@/lib/pdf/validation";

interface PdfUploaderProps {
  courseId: string;
}

type UploadStage =
  | { state: "idle" }
  | { state: "working"; message: string; progress: number }
  | { state: "success"; message: string }
  | { state: "error"; message: string };

const MODULE_OPTIONS = [
  "Week 1",
  "Week 2",
  "Week 3",
  "Week 4",
  "Week 5",
  "Week 6",
  "Week 7",
  "Week 8",
  "Week 9",
  "Week 10",
  "Week 11",
  "Week 12",
  "Exam / Past Papers",
  "General",
] as const;

type DifficultyLevel = "easy" | "medium" | "hard" | "university";

interface UploadedSummaryState {
  documentId: string;
  fileName: string;
  pageCount: number;
  isSlides: boolean;
  moduleLabel: string;
  estimatedMinutes: number;
}

export function PdfUploader({ courseId }: PdfUploaderProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [moduleLabel, setModuleLabel] = useState<string>("Week 1");
  const [uploadedDoc, setUploadedDoc] = useState<UploadedSummaryState | null>(
    null
  );
  const [genFlashcards, setGenFlashcards] = useState(true);
  const [genQuiz, setGenQuiz] = useState(true);
  const [difficulty, setDifficulty] = useState<DifficultyLevel>("university");
  const [launchingJobs, setLaunchingJobs] = useState(false);
  const [launchNotice, setLaunchNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<UploadStage>({ state: "idle" });

  const handleFile = async (file: File) => {
    setStatus({ state: "idle" });

    // 1. Immediate client-side validation (.pdf, .ppt, .pptx)
    const ext = getLectureExtension(file.name);
    const mimeOk = ALLOWED_LECTURE_MIME_TYPES.has(file.type || "");
    if (!ext || !mimeOk) {
      setStatus({
        state: "error",
        message:
          "Only PDF (.pdf) and PowerPoint (.ppt, .pptx) files are supported.",
      });
      return;
    }

    if (file.size === 0) {
      setStatus({ state: "error", message: "The selected file is empty." });
      return;
    }

    if (file.size > MAX_PDF_BYTES) {
      setStatus({
        state: "error",
        message: `File is ${formatFileSize(file.size)}. Maximum allowed size is 100 MB.`,
      });
      return;
    }

    // Check file signature (%PDF-, ZIP/PPTX, or OLE2/PPT) before requesting a signed URL
    try {
      const headerBuffer = await file.slice(0, 1024).arrayBuffer();
      const detectedKind = detectLectureFileKind(new Uint8Array(headerBuffer));
      if (!detectedKind) {
        setStatus({
          state: "error",
          message:
            "This file does not appear to be a valid PDF or PowerPoint (.ppt / .pptx) document.",
        });
        return;
      }
    } catch {
      setStatus({
        state: "error",
        message: "Could not read the selected file.",
      });
      return;
    }

    const isSlides = ext === ".ppt" || ext === ".pptx";

    try {
      // 2. Request a short-lived signed upload URL from our server route
      setStatus({
        state: "working",
        message: "Preparing secure direct upload...",
        progress: 20,
      });

      const canonicalMime = getCanonicalContentType(ext);
      const initRes = await fetch("/api/documents/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId,
          fileName: file.name,
          fileSizeBytes: file.size,
          mimeType: file.type || canonicalMime,
          moduleLabel,
          documentKind:
            moduleLabel === "Exam / Past Papers" ? "past_paper" : "lecture",
        }),
      });

      const initJson = (await initRes.json()) as {
        documentId?: string;
        storagePath?: string;
        token?: string;
        contentType?: string;
        error?: string;
      };

      if (
        !initRes.ok ||
        !initJson.documentId ||
        !initJson.storagePath ||
        !initJson.token
      ) {
        throw new Error(initJson.error || "Could not start upload.");
      }

      // 3. Upload binary directly from browser to private Supabase Storage bucket
      setStatus({
        state: "working",
        message: `Uploading ${file.name} (${formatFileSize(file.size)}) directly to storage...`,
        progress: 55,
      });

      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from("lecture-pdfs")
        .uploadToSignedUrl(initJson.storagePath, initJson.token, file, {
          contentType: initJson.contentType || canonicalMime,
        });

      if (uploadError) {
        const msg = uploadError.message || "Upload to storage failed.";
        throw new Error(
          /exceeded the maximum allowed size|payload too large|413/i.test(msg)
            ? "Storage rejected this file size. Run supabase/migrations/0005_increase_upload_limits.sql (note: Supabase Free Plan caps Storage files at 50 MB; Pro allows 100 MB+)."
            : msg
        );
      }

      // 4. Authoritatively verify file structure & <= 100 pages/slides on the server
      setStatus({
        state: "working",
        message: isSlides
          ? `Verifying PowerPoint slides (max ${MAX_PDF_PAGES} slides)...`
          : `Verifying PDF pages (max ${MAX_PDF_PAGES} pages)...`,
        progress: 85,
      });

      const confirmRes = await fetch("/api/documents/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentId: initJson.documentId }),
      });

      const confirmJson = (await confirmRes.json()) as {
        document?: { file_name: string; page_count: number };
        error?: string;
      };

      if (!confirmRes.ok || !confirmJson.document) {
        throw new Error(confirmJson.error || "Document verification failed.");
      }

      const unitSingular = isSlides ? "slide" : "page";
      const unitPlural = isSlides ? "slides" : "pages";
      const pageCount = confirmJson.document.page_count;

      setStatus({
        state: "success",
        message: `Uploaded "${confirmJson.document.file_name}" (${pageCount} ${
          pageCount === 1 ? unitSingular : unitPlural
        }).`,
      });
      setUploadedDoc({
        documentId: initJson.documentId,
        fileName: confirmJson.document.file_name,
        pageCount,
        isSlides,
        moduleLabel,
        estimatedMinutes: Math.max(10, Math.round(pageCount * 1.4)),
      });
      setLaunchNotice(null);

      if (inputRef.current) {
        inputRef.current.value = "";
      }

      router.refresh();
    } catch (err) {
      setStatus({
        state: "error",
        message:
          err instanceof Error ? err.message : "Upload failed. Please try again.",
      });
    }
  };

  const handleGenerateSelected = async () => {
    if (!uploadedDoc) return;
    if (!genFlashcards && !genQuiz) {
      setLaunchNotice("Select at least Flashcards or Smart Quiz to generate.");
      return;
    }

    setLaunchingJobs(true);
    setLaunchNotice(null);
    const launched: string[] = [];

    try {
      if (genFlashcards) {
        const cardCount =
          difficulty === "easy" ? 12 : difficulty === "medium" ? 18 : 24;
        const res = await fetch("/api/jobs/flashcards", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            documentId: uploadedDoc.documentId,
            targetCount: cardCount,
          }),
        });
        if (res.ok) launched.push("Flashcards");
      }

      if (genQuiz) {
        const qCount =
          difficulty === "easy" ? 10 : difficulty === "medium" ? 20 : 30;
        const res = await fetch("/api/jobs/quizzes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            documentId: uploadedDoc.documentId,
            questionCount: qCount,
          }),
        });
        if (res.ok) launched.push("Smart Quiz");
      }

      setLaunchNotice(
        launched.length > 0
          ? `Started generating: ${launched.join(" & ")} (${difficulty} level). Track live progress below.`
          : "Could not start generation right now — you can also trigger generation from the lecture list below."
      );
      router.refresh();
    } catch {
      setLaunchNotice("Could not start generation. Try triggering from the lecture list below.");
    } finally {
      setLaunchingJobs(false);
    }
  };

  const isBusy = status.state === "working";

  return (
    <section aria-labelledby="upload-heading" className="panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="upload-heading" className="type-h3">
            Upload lecture notes (PDF, PPT, PPTX)
          </h2>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            Direct private upload to Supabase Storage · Max 100 MB and{" "}
            {MAX_PDF_PAGES} pages/slides
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="upload-module-select" className="type-badge text-[#46507a]">
            Module / Week
          </label>
          <select
            id="upload-module-select"
            value={moduleLabel}
            disabled={isBusy}
            onChange={(e) => setModuleLabel(e.target.value)}
            className="h-9 rounded-[8px] border border-[#c4d0ee] bg-white px-2.5 text-xs font-medium text-[#070141] focus:border-[#0a6de4] focus:outline-none"
          >
            {MODULE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isBusy) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (isBusy) return;
          const droppedFile = e.dataTransfer.files[0];
          if (droppedFile) void handleFile(droppedFile);
        }}
        className={`mt-4 flex flex-col items-center justify-center rounded-[12px] border-2 border-dashed px-6 py-8 text-center transition ${
          isDragging
            ? "border-[#1259cd] bg-[#0a6de4]/15 backdrop-blur-md"
            : "glass-inset border-[#c4d0ee]"
        }`}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#1259cd] text-[#7cc0ff]">
          {isBusy ? (
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          ) : (
            <UploadCloud className="h-6 w-6" aria-hidden="true" />
          )}
        </div>

        <p className="type-nav mt-3 text-[#070141]">
          Drop a lecture PDF or PowerPoint deck here, or choose a file
        </p>
        <p className="type-badge mt-1 !font-normal text-[#46507a]">
          PDF, PPT, or PPTX · Up to 100 MB · Maximum {MAX_PDF_PAGES} pages/slides
        </p>

        <input
          ref={inputRef}
          id="lecture-pdf-input"
          type="file"
          accept=".pdf,.ppt,.pptx,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          disabled={isBusy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
          className="sr-only"
        />

        <button
          type="button"
          disabled={isBusy}
          onClick={() => inputRef.current?.click()}
          className="btn-primary mt-4"
        >
          <FileUp className="h-4 w-4" aria-hidden="true" />
          {isBusy ? "Uploading..." : "Select PDF or PowerPoint"}
        </button>

        {status.state === "working" && (
          <div className="mt-5 w-full max-w-md" aria-live="polite">
            <div className="type-badge flex justify-between text-[#1259cd]">
              <span>{status.message}</span>
              <span>{status.progress}%</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#d8e0f5]">
              <div
                className="h-full rounded-full bg-[#1259cd] transition-all duration-300"
                style={{ width: `${status.progress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {status.state === "error" && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-4 space-y-2 rounded-[10px] border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <div>
              <p className="font-semibold">We couldn&apos;t process this file.</p>
              <p className="mt-0.5 text-xs text-red-800">{status.message}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pl-6">
            <button
              type="button"
              onClick={() => {
                setStatus({ state: "idle" });
                inputRef.current?.click();
              }}
              className="type-badge cursor-pointer rounded-[8px] border border-red-300 bg-white px-3 py-1.5 text-red-800 hover:bg-red-100"
            >
              Upload another file
            </button>
          </div>
        </div>
      )}

      {status.state === "success" && uploadedDoc && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 space-y-4 rounded-[12px] border border-[#c4d0ee] bg-[#f8faff] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-800">
              <CheckCircle2 className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
              <span className="type-nav font-semibold">{status.message}</span>
            </div>
            <span className="type-badge rounded-full bg-[#0a6de4]/12 px-2.5 py-0.5 text-[#1259cd]">
              {uploadedDoc.moduleLabel} · ~{uploadedDoc.estimatedMinutes} min study
            </span>
          </div>

          <div className="space-y-3 border-t border-[#e4eaf7] pt-3.5">
            <p className="type-nav font-semibold text-[#070141]">
              What would you like NotePulse to generate?
            </p>

            <div className="grid gap-2 sm:grid-cols-3">
              <label className="flex cursor-pointer items-center gap-2.5 rounded-[8px] border border-[#d8e0f5] bg-white px-3 py-2.5 text-sm text-[#070141]">
                <input
                  type="checkbox"
                  checked={genFlashcards}
                  onChange={(e) => setGenFlashcards(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0a6de4]"
                />
                <span>Flashcards</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-[8px] border border-[#d8e0f5] bg-white px-3 py-2.5 text-sm text-[#070141]">
                <input
                  type="checkbox"
                  checked={genQuiz}
                  onChange={(e) => setGenQuiz(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#0a6de4]"
                />
                <span>Smart Quiz</span>
              </label>
              <Link
                href="/summarize"
                className="flex items-center justify-between rounded-[8px] border border-[#d8e0f5] bg-white px-3 py-2.5 text-sm font-medium text-[#1259cd] hover:border-[#0a6de4]"
              >
                <span>Summary &amp; PDF</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="type-badge mr-1 text-[#46507a]">Difficulty:</span>
                {(
                  [
                    ["easy", "Easy"],
                    ["medium", "Medium"],
                    ["hard", "Hard"],
                    ["university", "University"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDifficulty(val)}
                    className={`type-badge cursor-pointer rounded-full px-2.5 py-1 transition ${
                      difficulty === val
                        ? "bg-[#1259cd] text-white"
                        : "bg-white text-[#46507a] hover:text-[#070141]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={launchingJobs}
                onClick={() => void handleGenerateSelected()}
                className="btn-primary !h-10 cursor-pointer !px-4 !text-sm"
              >
                {launchingJobs && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Generate selected
              </button>
            </div>

            {launchNotice && (
              <p className="type-badge !font-normal text-[#1259cd]">
                {launchNotice}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
