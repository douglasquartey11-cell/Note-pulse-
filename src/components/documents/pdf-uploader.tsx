"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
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

export function PdfUploader({ courseId }: PdfUploaderProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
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

      setStatus({
        state: "success",
        message: `Uploaded "${confirmJson.document.file_name}" (${confirmJson.document.page_count} ${
          confirmJson.document.page_count === 1 ? unitSingular : unitPlural
        }).`,
      });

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

  const isBusy = status.state === "working";

  return (
    <section aria-labelledby="upload-heading" className="panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="upload-heading" className="type-h3">
            Upload lecture notes (PDF, PPT, PPTX)
          </h2>
          <p className="type-badge mt-1 !font-normal text-[#46507a]">
            Direct private upload to Supabase Storage · Max 100 MB and{" "}
            {MAX_PDF_PAGES} pages/slides
          </p>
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
          className="mt-4 flex items-start gap-2.5 rounded-[8px] border border-red-200 bg-red-50 p-3.5 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{status.message}</span>
        </div>
      )}

      {status.state === "success" && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-start gap-2.5 rounded-[8px] border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{status.message}</span>
        </div>
      )}
    </section>
  );
}
