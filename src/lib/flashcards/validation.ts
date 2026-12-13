import { z } from "zod";
import { MAX_PDF_PAGES } from "@/lib/pdf/validation";

export const createCardSchema = z.object({
  courseId: z.string().uuid("Invalid course ID."),
  documentId: z.string().uuid("Invalid document ID.").optional().nullable(),
  front: z
    .string()
    .trim()
    .min(2, "Question / front must be at least 2 characters.")
    .max(600, "Question / front must be 600 characters or fewer."),
  back: z
    .string()
    .trim()
    .min(1, "Answer / back is required.")
    .max(1500, "Answer / back must be 1500 characters or fewer."),
  sourcePage: z.coerce
    .number()
    .int("Source page must be a whole number.")
    .min(1, "Source page must be at least 1.")
    .max(MAX_PDF_PAGES, `Source page cannot exceed ${MAX_PDF_PAGES}.`),
  sourceExcerpt: z
    .string()
    .trim()
    .max(300, "Excerpt must be 300 characters or fewer.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const updateCardSchema = z.object({
  front: z
    .string()
    .trim()
    .min(2, "Question / front must be at least 2 characters.")
    .max(600, "Question / front must be 600 characters or fewer."),
  back: z
    .string()
    .trim()
    .min(1, "Answer / back is required.")
    .max(1500, "Answer / back must be 1500 characters or fewer."),
  sourcePage: z.coerce
    .number()
    .int("Source page must be a whole number.")
    .min(1, "Source page must be at least 1.")
    .max(MAX_PDF_PAGES, `Source page cannot exceed ${MAX_PDF_PAGES}.`),
  sourceExcerpt: z
    .string()
    .trim()
    .max(300, "Excerpt must be 300 characters or fewer.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
});

export const CARD_STATE_LABELS: Record<0 | 1 | 2 | 3, string> = {
  0: "New",
  1: "Learning",
  2: "Review",
  3: "Relearning",
};
