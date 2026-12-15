import "server-only";
import { getDocumentProxy } from "unpdf";
import {
  detectLectureFileKind,
  MAX_PDF_BYTES,
  validatePdfPageCount,
} from "@/lib/pdf/validation";
import { inspectPptxBytes } from "@/lib/documents/pptx";
import { inspectPptBytes } from "@/lib/documents/ppt";

export interface PdfInspectionResult {
  valid: true;
  pageCount: number;
  fileSizeBytes: number;
}

export interface PdfInspectionError {
  valid: false;
  error: string;
}

/**
 * Authoritatively verifies a lecture PDF, PPTX, or legacy PPT buffer on the server:
 * size <= 100 MB, valid file signature, readable structure, and 1..100 pages/slides.
 */
export async function inspectLectureBytes(
  bytes: Uint8Array
): Promise<PdfInspectionResult | PdfInspectionError> {
  if (bytes.byteLength === 0) {
    return { valid: false, error: "Uploaded file is empty." };
  }

  if (bytes.byteLength > MAX_PDF_BYTES) {
    return {
      valid: false,
      error: "Uploaded file exceeds the 100 MB maximum file size.",
    };
  }

  const kind = detectLectureFileKind(bytes);
  if (!kind) {
    return {
      valid: false,
      error:
        "File does not appear to be a valid PDF (.pdf) or PowerPoint (.ppt / .pptx) file.",
    };
  }

  if (kind === "pptx") {
    return inspectPptxBytes(bytes);
  }

  if (kind === "ppt") {
    return inspectPptBytes(bytes);
  }

  try {
    const pdf = await getDocumentProxy(bytes);
    const pageCount = pdf.numPages;
    await pdf.destroy();

    const pageCheck = validatePdfPageCount(pageCount);
    if (!pageCheck.valid) {
      return { valid: false, error: pageCheck.error! };
    }

    return {
      valid: true,
      pageCount,
      fileSizeBytes: bytes.byteLength,
    };
  } catch {
    return {
      valid: false,
      error:
        "Could not read this PDF. Make sure it is not corrupted or password-protected.",
    };
  }
}

/** Backwards-compatible alias */
export const inspectPdfBytes = inspectLectureBytes;
