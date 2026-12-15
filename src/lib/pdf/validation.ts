import { z } from "zod";

export const MAX_PDF_BYTES = 100 * 1024 * 1024; // 100 MB (104,857,600 bytes)
export const MAX_PDF_PAGES = 100;

export const SUPPORTED_LECTURE_EXTENSIONS = [".pdf", ".ppt", ".pptx"] as const;
export type LectureFileKind = "pdf" | "ppt" | "pptx";

export const ALLOWED_LECTURE_MIME_TYPES = new Set([
  "",
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/octet-stream",
]);

export function getLectureExtension(fileName: string): ".pdf" | ".ppt" | ".pptx" | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".pdf")) return ".pdf";
  if (lower.endsWith(".pptx")) return ".pptx";
  if (lower.endsWith(".ppt")) return ".ppt";
  return null;
}

export function getCanonicalContentType(ext: ".pdf" | ".ppt" | ".pptx"): string {
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".pptx") {
    return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
  }
  return "application/vnd.ms-powerpoint";
}

export function sanitizeLectureFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? "lecture.pdf";
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "lecture.pdf";

  const truncated = cleaned.slice(0, 240);
  if (!getLectureExtension(truncated)) {
    return `${truncated}.pdf`;
  }
  return truncated;
}

/** Backwards-compatible alias */
export const sanitizePdfFileName = sanitizeLectureFileName;

/**
 * Checks the PDF file header signature (`%PDF-`) in the first 1024 bytes.
 */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 1024);
  if (limit < 5) return false;
  for (let i = 0; i <= limit - 5; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks the ZIP header signature (`PK\x03\x04`) used by OOXML `.pptx` files.
 */
export function hasZipMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/**
 * Checks the OLE2 Compound File header (`D0 CF 11 E0 A1 B1 1A E1`) used by legacy `.ppt` files.
 */
export function hasOle2MagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

export function detectLectureFileKind(bytes: Uint8Array): LectureFileKind | null {
  if (hasPdfMagicBytes(bytes)) return "pdf";
  if (hasZipMagicBytes(bytes)) return "pptx";
  if (hasOle2MagicBytes(bytes)) return "ppt";
  return null;
}

export const uploadUrlRequestSchema = z.object({
  courseId: z.string().uuid("Invalid course ID."),
  fileName: z
    .string()
    .trim()
    .min(1, "File name is required.")
    .max(255, "File name is too long.")
    .refine(
      (name) => getLectureExtension(name) !== null,
      "Only PDF (.pdf) and PowerPoint (.ppt, .pptx) files are supported."
    ),
  fileSizeBytes: z
    .number()
    .int()
    .positive("File cannot be empty.")
    .max(MAX_PDF_BYTES, "File must be 100 MB or smaller."),
  mimeType: z
    .string()
    .trim()
    .refine(
      (mime) => ALLOWED_LECTURE_MIME_TYPES.has(mime),
      "File must be a PDF or PowerPoint (.ppt / .pptx) presentation."
    ),
  moduleLabel: z.string().trim().min(1).max(60).optional(),
  documentKind: z.enum(["lecture", "past_paper", "notes"]).optional(),
});

export const confirmUploadRequestSchema = z.object({
  documentId: z.string().uuid("Invalid document ID."),
});

export function validatePdfPageCount(pageCount: number): {
  valid: boolean;
  error?: string;
} {
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    return { valid: false, error: "File does not contain any readable pages." };
  }
  if (pageCount > MAX_PDF_PAGES) {
    return {
      valid: false,
      error: `This PDF has ${pageCount} pages. The maximum allowed is ${MAX_PDF_PAGES} pages.`,
    };
  }
  return { valid: true };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
