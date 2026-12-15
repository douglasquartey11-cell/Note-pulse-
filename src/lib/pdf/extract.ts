import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import {
  detectLectureFileKind,
  MAX_PDF_BYTES,
  validatePdfPageCount,
} from "@/lib/pdf/validation";
import {
  extractPptxSlides,
  type ExtractedSourceImage,
} from "@/lib/documents/pptx";
import { extractPptSlides } from "@/lib/documents/ppt";
import {
  extractEpubChapters,
  extractPlainTextBook,
} from "@/lib/documents/epub";
import type { ExtractedPdfPage } from "@/lib/ai/schemas";

export interface ExtractedPdfDocument {
  pageCount: number;
  pages: ExtractedPdfPage[];
  totalCharacters: number;
}

export const MAX_SUMMARY_FILE_BYTES = 100 * 1024 * 1024; // 100 MB for full books/PDFs/slides
export const MAX_SUMMARY_PAGES = 1000;

export interface ExtractedSummaryDocument extends ExtractedPdfDocument {
  sourceKind: "pdf" | "pptx" | "ppt" | "epub" | "txt";
  unitLabel: "page" | "slide" | "chapter" | "section";
  images: ExtractedSourceImage[];
}

/**
 * Extracts per-page/slide text from a lecture PDF, PPTX, or legacy PPT buffer on the server.
 * Enforces size <= 100 MB, valid file signature, and 1..100 pages/slides.
 */
export async function extractLecturePages(
  bytes: Uint8Array
): Promise<ExtractedPdfDocument> {
  if (bytes.byteLength === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new Error("Uploaded file exceeds the 100 MB maximum size.");
  }

  const kind = detectLectureFileKind(bytes);
  if (!kind) {
    throw new Error(
      "File is not a valid PDF (.pdf) or PowerPoint (.ppt / .pptx) document."
    );
  }

  if (kind === "pptx") {
    return extractPptxSlides(bytes);
  }

  if (kind === "ppt") {
    return extractPptSlides(bytes);
  }

  const pdf = await getDocumentProxy(bytes);
  try {
    const pageCheck = validatePdfPageCount(pdf.numPages);
    if (!pageCheck.valid) {
      throw new Error(pageCheck.error);
    }

    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const rawPages = Array.isArray(text) ? text : [String(text ?? "")];

    const pages: ExtractedPdfPage[] = rawPages.map((pageText, index) => ({
      pageNumber: index + 1,
      text: (pageText ?? "").trim(),
    }));

    const totalCharacters = pages.reduce((sum, p) => sum + p.text.length, 0);
    if (totalCharacters < 40) {
      throw new Error(
        "No readable text was found in this PDF. Scanned image-only PDFs without OCR text cannot be processed yet."
      );
    }

    return {
      pageCount: totalPages || pdf.numPages,
      pages,
      totalCharacters,
    };
  } finally {
    await pdf.destroy();
  }
}

/** Backwards-compatible alias */
export const extractPdfPages = extractLecturePages;

function hasZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05)
  );
}

/**
 * Extracts text from a Book (.epub, .pdf, .txt, .md) or Presentation (.ppt, .pptx)
 * for deep summarization with Gemini 4 Neon (supports up to 50 MB and 1,000 pages/chapters).
 */
export async function extractDocumentForSummary(
  bytes: Uint8Array,
  fileName: string
): Promise<ExtractedSummaryDocument> {
  if (bytes.byteLength === 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (bytes.byteLength > MAX_SUMMARY_FILE_BYTES) {
    throw new Error("File exceeds the 50 MB maximum size for summarization.");
  }

  const lower = fileName.trim().toLowerCase();

  if (lower.endsWith(".epub")) {
    if (!hasZipSignature(bytes)) {
      throw new Error("File does not have a valid EPUB archive header.");
    }
    const epub = extractEpubChapters(bytes);
    return { ...epub, sourceKind: "epub", images: [] };
  }

  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    const txt = extractPlainTextBook(bytes);
    return { ...txt, sourceKind: "txt", images: [] };
  }

  const kind = detectLectureFileKind(bytes);
  if (!kind) {
    if (hasZipSignature(bytes)) {
      // Some EPUBs uploaded without extension
      const epub = extractEpubChapters(bytes);
      return { ...epub, sourceKind: "epub", images: [] };
    }
    throw new Error(
      "Unsupported file format. Upload a Book (.epub, .pdf, .txt), PDF (.pdf), or PowerPoint (.ppt, .pptx)."
    );
  }

  if (kind === "pptx") {
    const slides = extractPptxSlides(bytes, {
      maxSlides: 300,
      includeImages: true,
    });
    return { ...slides, sourceKind: "pptx", unitLabel: "slide" };
  }

  if (kind === "ppt") {
    const slides = extractPptSlides(bytes);
    return { ...slides, sourceKind: "ppt", unitLabel: "slide", images: [] };
  }

  // Book-scale PDF extraction (up to 1,000 pages)
  const pdf = await getDocumentProxy(bytes);
  try {
    const numPages = pdf.numPages;
    if (!Number.isInteger(numPages) || numPages < 1) {
      throw new Error("This PDF appears to have no pages.");
    }
    if (numPages > MAX_SUMMARY_PAGES) {
      throw new Error(
        `This PDF has ${numPages} pages. Summarization supports up to ${MAX_SUMMARY_PAGES} pages per file.`
      );
    }

    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const rawPages = Array.isArray(text) ? text : [String(text ?? "")];

    const pages: ExtractedPdfPage[] = rawPages.map((pageText, index) => ({
      pageNumber: index + 1,
      text: (pageText ?? "").trim(),
    }));

    const totalCharacters = pages.reduce((sum, p) => sum + p.text.length, 0);
    if (totalCharacters < 40) {
      throw new Error(
        "No readable text was found in this PDF. Scanned image-only PDFs without OCR text cannot be summarized yet."
      );
    }

    return {
      pageCount: totalPages || numPages,
      pages,
      totalCharacters,
      sourceKind: "pdf",
      unitLabel: "page",
      images: [],
    };
  } finally {
    await pdf.destroy();
  }
}
