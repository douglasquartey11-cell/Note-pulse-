import { describe, expect, it } from "vitest";
import {
  createCourseSchema,
  getExamCountdown,
} from "@/lib/courses/validation";
import {
  formatFileSize,
  hasPdfMagicBytes,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  sanitizePdfFileName,
  uploadUrlRequestSchema,
  validatePdfPageCount,
} from "@/lib/pdf/validation";

describe("course validation and exam countdown", () => {
  it("accepts a course with optional exam date and trims inputs", () => {
    const parsed = createCourseSchema.safeParse({
      title: "  Cell Biology 101  ",
      description: "  Week 1-12 lecture notes  ",
      examDate: "2026-06-15",
      color: "emerald",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.title).toBe("Cell Biology 101");
      expect(parsed.data.examDate).toBe("2026-06-15");
    }
  });

  it("normalizes empty exam date to null and rejects impossible calendar dates", () => {
    const emptyDate = createCourseSchema.safeParse({
      title: "Linear Algebra",
      examDate: "",
    });
    expect(emptyDate.success).toBe(true);
    if (emptyDate.success) {
      expect(emptyDate.data.examDate).toBeNull();
    }

    const badDate = createCourseSchema.safeParse({
      title: "Linear Algebra",
      examDate: "2026-02-31",
    });
    expect(badDate.success).toBe(false);
  });

  it("computes exam countdown accurately", () => {
    const ref = new Date("2026-05-01T10:00:00Z");
    expect(getExamCountdown(null, ref)).toEqual({
      daysRemaining: null,
      label: "No exam date",
      urgent: false,
    });
    expect(getExamCountdown("2026-05-01", ref)).toEqual({
      daysRemaining: 0,
      label: "Exam today",
      urgent: true,
    });
    expect(getExamCountdown("2026-05-02", ref)).toEqual({
      daysRemaining: 1,
      label: "Exam tomorrow",
      urgent: true,
    });
    expect(getExamCountdown("2026-05-10", ref)).toEqual({
      daysRemaining: 9,
      label: "9 days to exam",
      urgent: true,
    });
    expect(getExamCountdown("2026-06-20", ref)).toEqual({
      daysRemaining: 50,
      label: "50 days to exam",
      urgent: false,
    });
    expect(getExamCountdown("2026-04-28", ref)).toEqual({
      daysRemaining: -3,
      label: "Exam passed",
      urgent: false,
    });
  });
});

describe("PDF upload validation and limits", () => {
  it("sanitizes filenames and enforces .pdf extension", () => {
    expect(sanitizePdfFileName("C:\\fakepath\\Week 1: Intro*.pdf")).toBe(
      "Week 1 Intro.pdf"
    );
    expect(sanitizePdfFileName("../secret/notes")).toBe("notes.pdf");
  });

  it("detects valid %PDF- magic bytes and rejects non-PDF buffers", () => {
    const valid = new TextEncoder().encode("%PDF-1.7\n1 0 obj");
    const fake = new TextEncoder().encode("<html>not a pdf</html>");
    expect(hasPdfMagicBytes(valid)).toBe(true);
    expect(hasPdfMagicBytes(fake)).toBe(false);
    expect(hasPdfMagicBytes(new Uint8Array([0x25, 0x50]))).toBe(false);
  });

  it("enforces 100 MB size limit and PDF/PPT mime/extension", () => {
    const validCourseId = "11111111-1111-4111-8111-111111111111";

    expect(
      uploadUrlRequestSchema.safeParse({
        courseId: validCourseId,
        fileName: "lecture-01.pdf",
        fileSizeBytes: MAX_PDF_BYTES,
        mimeType: "application/pdf",
      }).success
    ).toBe(true);

    expect(
      uploadUrlRequestSchema.safeParse({
        courseId: validCourseId,
        fileName: "lecture-01.pdf",
        fileSizeBytes: MAX_PDF_BYTES + 1,
        mimeType: "application/pdf",
      }).success
    ).toBe(false);

    expect(
      uploadUrlRequestSchema.safeParse({
        courseId: validCourseId,
        fileName: "slides.pptx",
        fileSizeBytes: 1024,
        mimeType:
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      }).success
    ).toBe(true);

    expect(
      uploadUrlRequestSchema.safeParse({
        courseId: validCourseId,
        fileName: "lecture.ppt",
        fileSizeBytes: 1024,
        mimeType: "application/vnd.ms-powerpoint",
      }).success
    ).toBe(true);

    expect(
      uploadUrlRequestSchema.safeParse({
        courseId: validCourseId,
        fileName: "essay.docx",
        fileSizeBytes: 1024,
        mimeType: "application/pdf",
      }).success
    ).toBe(false);
  });

  it("enforces 1..100 page limit", () => {
    expect(validatePdfPageCount(1).valid).toBe(true);
    expect(validatePdfPageCount(MAX_PDF_PAGES).valid).toBe(true);
    expect(validatePdfPageCount(0).valid).toBe(false);
    expect(validatePdfPageCount(MAX_PDF_PAGES + 1).valid).toBe(false);
    expect(validatePdfPageCount(101).error).toContain("100 pages");
  });

  it("formats file sizes readably", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5.00 MB");
  });
});
