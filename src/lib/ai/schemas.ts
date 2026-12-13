import { z } from "zod";
import { MAX_PDF_PAGES } from "@/lib/pdf/validation";

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

export function buildFlashcardItemSchema(maxPage: number) {
  const ceiling = Math.min(Math.max(1, maxPage), MAX_PDF_PAGES);
  return z.object({
    front: z
      .string()
      .trim()
      .min(4, "Flashcard front must be at least 4 characters.")
      .max(400, "Flashcard front must be 400 characters or fewer."),
    back: z
      .string()
      .trim()
      .min(2, "Flashcard back must be at least 2 characters.")
      .max(1200, "Flashcard back must be 1200 characters or fewer."),
    source_page: z
      .number()
      .int("source_page must be an integer.")
      .min(1, "source_page must be at least 1.")
      .max(ceiling, `source_page cannot exceed ${ceiling}.`),
    source_excerpt: z
      .string()
      .trim()
      .max(240, "source_excerpt must be 240 characters or fewer.")
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
  });
}

export function buildFlashcardBatchSchema(maxPage: number) {
  return z.object({
    flashcards: z
      .array(buildFlashcardItemSchema(maxPage))
      .min(1, "At least 1 flashcard must be generated.")
      .max(40, "Too many flashcards in a single batch."),
  });
}

export type GeneratedFlashcard = z.infer<
  ReturnType<typeof buildFlashcardItemSchema>
>;

export function buildQuizQuestionSchema(maxPage: number) {
  const ceiling = Math.min(Math.max(1, maxPage), MAX_PDF_PAGES);
  return z.object({
    question: z
      .string()
      .trim()
      .min(6, "Question must be at least 6 characters.")
      .max(500, "Question must be 500 characters or fewer."),
    options: z
      .tuple([
        z.string().trim().min(1, "Option A cannot be empty.").max(300),
        z.string().trim().min(1, "Option B cannot be empty.").max(300),
        z.string().trim().min(1, "Option C cannot be empty.").max(300),
        z.string().trim().min(1, "Option D cannot be empty.").max(300),
      ])
      .refine(
        (opts) =>
          new Set(opts.map((o) => o.toLowerCase())).size === 4,
        "All 4 options must be distinct."
      ),
    correct_index: z
      .number()
      .int("correct_index must be an integer.")
      .min(0)
      .max(3),
    explanation: z
      .string()
      .trim()
      .min(8, "Explanation must be at least 8 characters.")
      .max(800, "Explanation must be 800 characters or fewer."),
    source_page: z
      .number()
      .int("source_page must be an integer.")
      .min(1, "source_page must be at least 1.")
      .max(ceiling, `source_page cannot exceed ${ceiling}.`),
  });
}

export function buildQuizBatchSchema(maxPage: number) {
  return z.object({
    title: z
      .string()
      .trim()
      .min(3, "Quiz title must be at least 3 characters.")
      .max(160, "Quiz title must be 160 characters or fewer."),
    questions: z
      .array(buildQuizQuestionSchema(maxPage))
      .min(3, "At least 3 quiz questions must be generated.")
      .max(35, "Too many quiz questions in a single batch."),
  });
}

export type GeneratedQuizQuestion = z.infer<
  ReturnType<typeof buildQuizQuestionSchema>
>;

export type GeneratedQuizBatch = z.infer<
  ReturnType<typeof buildQuizBatchSchema>
>;

export const SUMMARY_DEPTH_VALUES = [
  "executive",
  "comprehensive",
  "deep_dive",
] as const;

export type SummaryDepth = (typeof SUMMARY_DEPTH_VALUES)[number];

export function buildDocumentSummarySchema(maxPage: number) {
  const ceiling = Math.max(1, maxPage);
  return z.object({
    title: z
      .string()
      .trim()
      .min(3, "Summary title must be at least 3 characters.")
      .max(180, "Summary title must be 180 characters or fewer."),
    overview: z
      .string()
      .trim()
      .min(40, "Overview must be at least 40 characters.")
      .max(2000, "Overview must be 2000 characters or fewer."),
    key_takeaways: z
      .array(z.string().trim().min(8).max(400))
      .min(3, "At least 3 key takeaways are required.")
      .max(12, "At most 12 key takeaways are allowed."),
    sections: z
      .array(
        z.object({
          heading: z.string().trim().min(2).max(160),
          page_range: z.string().trim().min(1).max(60),
          summary: z.string().trim().min(20).max(2000),
          key_points: z
            .array(z.string().trim().min(5).max(360))
            .min(1)
            .max(8),
        })
      )
      .min(1, "At least 1 structured section is required.")
      .max(24, "At most 24 sections are allowed."),
    key_terms: z
      .array(
        z.object({
          term: z.string().trim().min(1).max(120),
          definition: z.string().trim().min(6).max(500),
          source_page: z.number().int().min(1).max(ceiling).optional().nullable(),
        })
      )
      .max(20)
      .default([]),
    study_questions: z
      .array(
        z.object({
          question: z.string().trim().min(8).max(400),
          hint: z.string().trim().min(4).max(400),
        })
      )
      .max(8)
      .default([]),
    calculations: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(160),
          formula: z.string().trim().min(2).max(400),
          variables: z
            .array(
              z.object({
                symbol: z.string().trim().min(1).max(40),
                meaning: z.string().trim().min(2).max(200),
                unit: z.string().trim().max(40).optional().nullable(),
              })
            )
            .max(12)
            .default([]),
          steps: z.array(z.string().trim().min(3).max(500)).min(1).max(12),
          result: z.string().trim().min(1).max(300),
          source_page: z.number().int().min(1).max(ceiling).optional().nullable(),
        })
      )
      .max(12)
      .default([]),
    diagrams: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(160),
          caption: z.string().trim().min(6).max(400),
          svg_markup: z.string().trim().min(20).max(24_000),
          source_page: z.number().int().min(1).max(ceiling).optional().nullable(),
        })
      )
      .max(4)
      .default([]),
  });
}

export type GeneratedDocumentSummary = z.infer<
  ReturnType<typeof buildDocumentSummarySchema>
>;

/**
 * Neutralizes any attempt inside an untrusted PDF to close our XML data delimiters
 * or inject raw control characters.
 */
export function sanitizeUntrustedPdfText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/<\/?\s*lecture_notes_data\s*>/gi, "[escaped-delimiter]")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Wraps per-page PDF text in clear [PAGE N] markers inside <lecture_notes_data>
 * while respecting a character budget so huge 50-page PDFs stay within context limits.
 */
export function formatPagesForPrompt(
  pages: ExtractedPdfPage[],
  maxTotalChars = 90_000
): string {
  const sections: string[] = [];
  let usedChars = 0;

  for (const page of pages) {
    const cleaned = sanitizeUntrustedPdfText(page.text);
    if (!cleaned) continue;

    const header = `[PAGE ${page.pageNumber}]\n`;
    const remaining = maxTotalChars - usedChars - header.length;
    if (remaining <= 80) break;

    const slice =
      cleaned.length > remaining
        ? `${cleaned.slice(0, remaining - 20)}\n[...truncated]`
        : cleaned;

    sections.push(`${header}${slice}`);
    usedChars += header.length + slice.length + 2;
  }

  return `<lecture_notes_data>\n${sections.join("\n\n")}\n</lecture_notes_data>`;
}

/**
 * Extracts a JSON object string from a model response, tolerating optional markdown code fences.
 */
export function extractJsonFromModelText(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

export interface RetryValidationResult<T> {
  data: T;
  attempts: number;
}

/**
 * Validates model output with Zod and retries at most `maxRetries` times (default: 1)
 * with explicit validation error feedback if JSON parsing or schema validation fails.
 */
export async function generateAndValidateWithRetry<T>({
  schema,
  generate,
  maxRetries = 1,
}: {
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  generate: (correctionFeedback?: string) => Promise<string>;
  maxRetries?: number;
}): Promise<RetryValidationResult<T>> {
  let feedback: string | undefined;
  let lastError = "Invalid AI response.";

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    const rawText = await generate(feedback);
    const jsonText = extractJsonFromModelText(rawText);

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(jsonText);
    } catch (err) {
      lastError =
        err instanceof Error
          ? `Response was not valid JSON: ${err.message}`
          : "Response was not valid JSON.";
      feedback = `Your previous output could not be parsed as JSON (${lastError}). Return ONLY a single valid JSON object matching the required schema, with no extra prose or commentary.`;
      continue;
    }

    const validated = schema.safeParse(parsedJson);
    if (validated.success) {
      return { data: validated.data, attempts: attempt };
    }

    const issueSummary = validated.error.issues
      .slice(0, 8)
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ");
    lastError = `Schema validation failed: ${issueSummary}`;
    feedback = `Your previous JSON failed schema validation (${issueSummary}). Fix every issue and return ONLY valid JSON matching the schema.`;
  }

  throw new Error(
    `AI output failed validation after ${maxRetries + 1} attempts. ${lastError}`
  );
}
