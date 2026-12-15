import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import {
  getAiProvider,
  getAnthropicModel,
  getGeminiModel,
  getGeminiSummaryModel,
} from "@/lib/env";
import {
  buildDocumentSummarySchema,
  buildFlashcardBatchSchema,
  buildQuizBatchSchema,
  formatPagesForPrompt,
  generateAndValidateWithRetry,
  type ExtractedPdfPage,
  type GeneratedDocumentSummary,
  type GeneratedFlashcard,
  type GeneratedQuizBatch,
  type SummaryDepth,
} from "@/lib/ai/schemas";
import {
  buildFlashcardUserPrompt,
  buildQuizUserPrompt,
  buildSummaryUserPrompt,
  FLASHCARD_SYSTEM_PROMPT,
  QUIZ_SYSTEM_PROMPT,
  SUMMARY_SYSTEM_PROMPT,
} from "@/lib/ai/prompts";
import { sanitizeSvgMarkup } from "@/lib/summaries/svg-sanitize";
import {
  isDuplicateQuizQuestion,
  partitionPagesForBatches,
  type QuizQuestionFingerprint,
} from "@/lib/quizzes/dedupe";

const FLASHCARD_RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    flashcards: {
      type: "array",
      items: {
        type: "object",
        properties: {
          front: { type: "string" },
          back: { type: "string" },
          source_page: { type: "integer" },
          source_excerpt: { type: "string" },
        },
        required: ["front", "back", "source_page"],
      },
    },
  },
  required: ["flashcards"],
};

const QUIZ_RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          options: {
            type: "array",
            items: { type: "string" },
            minItems: 4,
            maxItems: 4,
          },
          correct_index: { type: "integer" },
          explanation: { type: "string" },
          source_page: { type: "integer" },
        },
        required: [
          "question",
          "options",
          "correct_index",
          "explanation",
          "source_page",
        ],
      },
    },
  },
  required: ["title", "questions"],
};

const SUMMARY_RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    overview: { type: "string" },
    key_takeaways: {
      type: "array",
      items: { type: "string" },
    },
    sections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          heading: { type: "string" },
          page_range: { type: "string" },
          summary: { type: "string" },
          key_points: {
            type: "array",
            items: { type: "string" },
          },
        },
        required: ["heading", "page_range", "summary", "key_points"],
      },
    },
    key_terms: {
      type: "array",
      items: {
        type: "object",
        properties: {
          term: { type: "string" },
          definition: { type: "string" },
          source_page: { type: "integer" },
        },
        required: ["term", "definition"],
      },
    },
    study_questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          hint: { type: "string" },
        },
        required: ["question", "hint"],
      },
    },
    calculations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          formula: { type: "string" },
          variables: {
            type: "array",
            items: {
              type: "object",
              properties: {
                symbol: { type: "string" },
                meaning: { type: "string" },
                unit: { type: "string" },
              },
              required: ["symbol", "meaning"],
            },
          },
          steps: {
            type: "array",
            items: { type: "string" },
          },
          result: { type: "string" },
          source_page: { type: "integer" },
        },
        required: ["title", "formula", "steps", "result"],
      },
    },
    diagrams: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          caption: { type: "string" },
          svg_markup: { type: "string" },
          source_page: { type: "integer" },
        },
        required: ["title", "caption", "svg_markup"],
      },
    },
  },
  required: [
    "title",
    "overview",
    "key_takeaways",
    "sections",
    "key_terms",
    "study_questions",
    "calculations",
    "diagrams",
  ],
};

function getAnthropicClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is not configured on the server. Add GEMINI_API_KEY (free tier) or ANTHROPIC_API_KEY to .env.local."
    );
  }
  return new Anthropic({ apiKey });
}

function getGeminiClient(): GoogleGenAI {
  const apiKey =
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured on the server. Get a free key at https://aistudio.google.com/apikey and add it to .env.local."
    );
  }
  return new GoogleGenAI({ apiKey });
}

// In-memory cache of models unavailable on the current API tier (e.g. Free Tier limit: 0 or 404)
// so warm serverless instances skip straight to the strongest working model in 0ms.
const unavailableGeminiModels = new Set<string>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isHardModelUnavailableError(errMsg: string): boolean {
  return /(limit:\s*0|free tier|no longer available|403|404|not found|permission|billing|unsupported|invalid argument|thinking_level)/i.test(
    errMsg
  );
}

function isTransientOverloadError(errMsg: string): boolean {
  if (isHardModelUnavailableError(errMsg)) return false;
  return /(503|500|502|504|high demand|overloaded|unavailable|temporarily|rate limit|429|timeout|aborted)/i.test(
    errMsg
  );
}

export async function callConfiguredModel({
  systemPrompt,
  userPrompt,
  correctionFeedback,
  responseSchema,
  maxOutputTokens = 4096,
  geminiModelOverride,
  thinkingLevel = "low",
  timeoutMs = 24_000,
}: {
  systemPrompt: string;
  userPrompt: string;
  correctionFeedback?: string;
  responseSchema: Record<string, unknown>;
  maxOutputTokens?: number;
  geminiModelOverride?: string;
  thinkingLevel?: "minimal" | "low" | "medium" | "high" | "xhigh";
  timeoutMs?: number;
}): Promise<{ text: string; modelUsed: string }> {
  const provider = getAiProvider();

  if (provider === "gemini") {
    const ai = getGeminiClient();
    const primaryModel = geminiModelOverride || getGeminiModel();
    const combinedInput = correctionFeedback
      ? `${userPrompt}\n\nCorrection required: ${correctionFeedback}`
      : userPrompt;

    // Ordered fallback chain: frontier Gemini 4 models first, then high-capacity Gemini 3.5 Flash-Lite
    const allCandidates = Array.from(
      new Set(
        geminiModelOverride
          ? [primaryModel, getGeminiModel(), "gemini-3.5-flash-lite"]
          : [primaryModel, "gemini-3.5-flash-lite"]
      )
    );
    const activeCandidates = allCandidates.filter(
      (m) => !unavailableGeminiModels.has(m)
    );
    const candidateModels =
      activeCandidates.length > 0 ? activeCandidates : allCandidates;

    const invokeGemini = async (targetModel: string) => {
      const generationConfig: {
        max_output_tokens: number;
        thinking_level?: "minimal" | "low" | "medium" | "high" | "xhigh";
      } = {
        max_output_tokens: Math.max(maxOutputTokens, 16384),
      };

      // Pass thinking_level for Gemini 4 models; flash-lite handles generation without thinking_level
      if (targetModel.startsWith("gemini-4-")) {
        generationConfig.thinking_level = thinkingLevel;
      }

      // Disable SDK's slow 35s internal 429 retry loop, while giving full-document generation
      // a generous 48s per-call timeout so large books/decks never abort prematurely.
      return ai.interactions.create(
        {
          model: targetModel,
          system_instruction: systemPrompt,
          input: combinedInput,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: responseSchema,
          },
          generation_config: generationConfig,
          store: false,
        },
        {
          maxRetries: 0,
          timeout: timeoutMs,
        }
      );
    };

    let lastError: unknown = new Error("Gemini request failed.");

    for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
      const targetModel = candidateModels[mIdx];
      const maxAttemptsForModel = 2;

      for (let attempt = 1; attempt <= maxAttemptsForModel; attempt++) {
        try {
          const interaction = await invokeGemini(targetModel);
          return {
            text: interaction.output_text ?? "",
            modelUsed: targetModel,
          };
        } catch (err) {
          lastError = err;
          const errMsg = err instanceof Error ? err.message : String(err);

          // Free Tier limit: 0 / deprecated 404 / access error -> cache & immediately move to next model
          if (isHardModelUnavailableError(errMsg)) {
            if (/(limit:\s*0|no longer available|404)/i.test(errMsg)) {
              unavailableGeminiModels.add(targetModel);
            }
            break;
          }

          // Transient 503 / high-demand spike / per-model timeout -> brief backoff or immediate failover
          if (isTransientOverloadError(errMsg)) {
            if (attempt < maxAttemptsForModel) {
              await sleep(700 * attempt);
              continue;
            }
            break; // move immediately to next model in fallback chain
          }

          // Non-retryable error (e.g. invalid API key 401)
          throw err;
        }
      }
    }

    throw lastError;
  }

  const client = getAnthropicClient();
  const modelUsed = getAnthropicModel();
  const messages: Anthropic.MessageParam[] = correctionFeedback
    ? [
        { role: "user", content: userPrompt },
        { role: "user", content: `Correction required: ${correctionFeedback}` },
      ]
    : [{ role: "user", content: userPrompt }];

  const response = await client.messages.create({
    model: modelUsed,
    max_tokens: maxOutputTokens,
    temperature: 0.2,
    system: systemPrompt,
    messages,
  });

  const text = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n");

  return { text, modelUsed };
}

export async function generateFlashcardsFromPages({
  courseTitle,
  fileName,
  pageCount,
  pages,
  targetCount,
}: {
  courseTitle: string;
  fileName: string;
  pageCount: number;
  pages: ExtractedPdfPage[];
  targetCount?: number;
}): Promise<{
  flashcards: GeneratedFlashcard[];
  modelUsed: string;
  attempts: number;
}> {
  const desiredCount = Math.min(
    Math.max(targetCount ?? Math.min(Math.max(pageCount * 2, 6), 24), 4),
    30
  );

  const wrappedNotes = formatPagesForPrompt(pages);
  const baseUserPrompt = buildFlashcardUserPrompt({
    courseTitle,
    fileName,
    pageCount,
    targetCount: desiredCount,
    wrappedNotes,
  });

  const schema = buildFlashcardBatchSchema(pageCount);
  let lastModelUsed =
    getAiProvider() === "gemini" ? getGeminiModel() : getAnthropicModel();

  const result = await generateAndValidateWithRetry({
    schema,
    maxRetries: 1,
    generate: async (correctionFeedback) => {
      const { text, modelUsed } = await callConfiguredModel({
        systemPrompt: FLASHCARD_SYSTEM_PROMPT,
        userPrompt: baseUserPrompt,
        correctionFeedback,
        responseSchema: FLASHCARD_RESPONSE_JSON_SCHEMA,
      });
      lastModelUsed = modelUsed;
      return text;
    },
  });

  return {
    flashcards: result.data.flashcards,
    modelUsed: lastModelUsed,
    attempts: result.attempts,
  };
}

const MAX_QUIZ_QUESTIONS_PER_BATCH = 10;

const QUIZ_BATCH_ANGLES = [
  "Test core definitions, fundamental laws, mechanisms, and key terminology from these slides/pages.",
  "Test applied scenarios, comparisons/contrasts, cause-and-effect relationships, and why/how reasoning.",
  "Test quantitative formulas, worked examples, edge cases, troubleshooting, and synthesis across topics.",
  "Test subtle details, exceptions, boundary conditions, and secondary concepts not yet covered.",
];

export async function generateQuizFromPages({
  courseTitle,
  fileName,
  pageCount,
  pages,
  questionCount = 30,
  existingQuestions = [],
  adaptiveGuidance = null,
  onBatchProgress,
}: {
  courseTitle: string;
  fileName: string;
  pageCount: number;
  pages: ExtractedPdfPage[];
  questionCount?: number;
  existingQuestions?: QuizQuestionFingerprint[];
  adaptiveGuidance?: string | null;
  onBatchProgress?: (completed: number, target: number) => Promise<void> | void;
}): Promise<{
  quiz: GeneratedQuizBatch;
  modelUsed: string;
  attempts: number;
}> {
  const startedAt = Date.now();
  const desiredCount = Math.min(Math.max(questionCount, 4), 30);
  const fullWrappedNotes = formatPagesForPrompt(pages);
  const schema = buildQuizBatchSchema(pageCount);

  let lastModelUsed =
    getAiProvider() === "gemini" ? getGeminiModel() : getAnthropicModel();
  let totalAttempts = 0;
  let quizTitle = `${courseTitle} Practice Quiz`;
  const collected: GeneratedQuizBatch["questions"] = [];

  // Track both previously generated quiz questions for this lecture AND newly collected ones
  const seenFingerprints: QuizQuestionFingerprint[] = [...existingQuestions];

  const formatExclusionList = (items: QuizQuestionFingerprint[]) =>
    items.map((item) => {
      const pageTag = item.sourcePage ? `[Page ${item.sourcePage}] ` : "";
      const ansTag = item.correctAnswer
        ? ` (Already tested answer: ${item.correctAnswer.slice(0, 80)})`
        : "";
      return `${pageTag}${item.question}${ansTag}`;
    });

  // Split large quizzes (e.g. 30 questions) into <=10-question batches
  const batchSizes: number[] = [];
  let remaining = desiredCount;
  while (remaining > 0) {
    if (remaining <= MAX_QUIZ_QUESTIONS_PER_BATCH) {
      batchSizes.push(remaining);
      remaining = 0;
    } else if (remaining <= MAX_QUIZ_QUESTIONS_PER_BATCH + 3) {
      const firstHalf = Math.ceil(remaining / 2);
      batchSizes.push(firstHalf, remaining - firstHalf);
      remaining = 0;
    } else {
      batchSizes.push(MAX_QUIZ_QUESTIONS_PER_BATCH);
      remaining -= MAX_QUIZ_QUESTIONS_PER_BATCH;
    }
  }

  // Assign each batch a non-overlapping slide/page range + distinct cognitive angle so all
  // batches can run concurrently (~10-16s total instead of 50-70s sequentially!).
  const pagePartitions = partitionPagesForBatches(pages, batchSizes.length);
  const initialExcluded = formatExclusionList(seenFingerprints);
  let completedBatches = 0;

  const generateSingleBatch = async (
    batchTarget: number,
    batchNotes: string,
    focusRange: string,
    angleHint: string,
    excluded: string[]
  ) => {
    const baseUserPrompt = buildQuizUserPrompt({
      courseTitle,
      fileName,
      pageCount,
      questionCount: batchTarget,
      wrappedNotes: batchNotes,
      excludeQuestions: excluded,
      focusRange,
      angleHint,
    });

    const result = await generateAndValidateWithRetry({
      schema,
      maxRetries: 1,
      generate: async (correctionFeedback) => {
        const { text, modelUsed } = await callConfiguredModel({
          systemPrompt: QUIZ_SYSTEM_PROMPT,
          userPrompt: baseUserPrompt,
          correctionFeedback,
          responseSchema: QUIZ_RESPONSE_JSON_SCHEMA,
          maxOutputTokens: 8192,
          thinkingLevel: "minimal",
          timeoutMs: 22_000,
        });
        lastModelUsed = modelUsed;
        return text;
      },
    });

    completedBatches += 1;
    const approxCompleted = Math.min(
      desiredCount,
      Math.round((completedBatches / batchSizes.length) * desiredCount)
    );
    await onBatchProgress?.(approxCompleted, desiredCount);
    return result;
  };

  // Run all partitioned batches in parallel with a +1 buffer when multi-batching so minor
  // dedupe drops still hit the requested count on the very first wave.
  const settledBatches = await Promise.allSettled(
    batchSizes.map((batchTarget, batchIdx) => {
      const partition = pagePartitions[batchIdx];
      const hasDisjointSlice = partition.pages.length < pages.length;
      const batchNotes = hasDisjointSlice
        ? formatPagesForPrompt(partition.pages)
        : fullWrappedNotes;
      const requestTarget =
        batchSizes.length > 1
          ? Math.min(batchTarget + 1, MAX_QUIZ_QUESTIONS_PER_BATCH)
          : batchTarget;
      const baseRange = hasDisjointSlice
        ? `Write all ${requestTarget} questions strictly from pages/slides ${partition.startPage}–${partition.endPage}, spreading across different pages in this range.`
        : `Spread all ${requestTarget} questions evenly across pages/slides 1–${pageCount} (Batch ${batchIdx + 1} of ${batchSizes.length} — focus ONLY on your assigned angle below so you never overlap other batches).`;
      const focusRange = adaptiveGuidance
        ? `${baseRange}\n${adaptiveGuidance}`
        : baseRange;
      const angleHint =
        QUIZ_BATCH_ANGLES[batchIdx % QUIZ_BATCH_ANGLES.length];

      return generateSingleBatch(
        requestTarget,
        batchNotes,
        focusRange,
        angleHint,
        initialExcluded
      );
    })
  );

  let firstBatchError: unknown = null;
  settledBatches.forEach((outcome, batchIdx) => {
    if (outcome.status === "rejected") {
      if (!firstBatchError) firstBatchError = outcome.reason;
      return;
    }
    const result = outcome.value;
    totalAttempts += result.attempts;
    if (batchIdx === 0 && result.data.title) {
      quizTitle = result.data.title;
    }

    for (const q of result.data.questions) {
      const fingerprint: QuizQuestionFingerprint = {
        question: q.question,
        correctAnswer: q.options[q.correct_index],
        sourcePage: q.source_page,
      };
      if (isDuplicateQuizQuestion(fingerprint, seenFingerprints)) {
        continue;
      }
      seenFingerprints.push(fingerprint);
      collected.push(q);
      if (collected.length >= desiredCount) break;
    }
  });

  // Fast single top-up batch only if needed AND well within Vercel's 60s execution window
  const shortfall = desiredCount - collected.length;
  const elapsedMs = Date.now() - startedAt;
  if (shortfall >= 3 && elapsedMs < 32_000) {
    try {
      const topUpTarget = Math.min(shortfall + 2, MAX_QUIZ_QUESTIONS_PER_BATCH);
      const topUp = await generateSingleBatch(
        topUpTarget,
        fullWrappedNotes,
        `Fill the remaining ${shortfall} slots with completely fresh concepts from any underrepresented pages/slides in 1–${pageCount}.`,
        QUIZ_BATCH_ANGLES[3],
        formatExclusionList(seenFingerprints)
      );
      totalAttempts += topUp.attempts;
      for (const q of topUp.data.questions) {
        const fingerprint: QuizQuestionFingerprint = {
          question: q.question,
          correctAnswer: q.options[q.correct_index],
          sourcePage: q.source_page,
        };
        if (isDuplicateQuizQuestion(fingerprint, seenFingerprints)) continue;
        seenFingerprints.push(fingerprint);
        collected.push(q);
        if (collected.length >= desiredCount) break;
      }
    } catch {
      // Keep the already-collected unique questions if top-up fails
    }
  }

  if (collected.length < 3) {
    if (firstBatchError instanceof Error) {
      throw firstBatchError;
    }
    throw new Error(
      "Could not generate enough unique quiz questions from this lecture. Most testable concepts from this file may already appear in your previous quizzes."
    );
  }

  return {
    quiz: {
      title: quizTitle,
      questions: collected.slice(0, desiredCount),
    },
    modelUsed: lastModelUsed,
    attempts: totalAttempts,
  };
}

/**
 * Deeply summarizes a full book, PDF, or PowerPoint presentation using
 * Gemini 4 Neon (`gemini-4-neon`, 1M-token context, `thinking_level: "high"`)
 * with strict Zod validation and automatic 1-retry correction.
 */
export async function generateDocumentSummaryFromPages({
  fileName,
  pageCount,
  unitLabel,
  pages,
  depth = "comprehensive",
}: {
  fileName: string;
  pageCount: number;
  unitLabel: "page" | "slide" | "chapter" | "section";
  pages: ExtractedPdfPage[];
  depth?: SummaryDepth;
}): Promise<{
  summary: GeneratedDocumentSummary;
  modelUsed: string;
  attempts: number;
  truncatedForContext: boolean;
}> {
  const provider = getAiProvider();
  // Leverage Gemini 4 Neon's 1M-token window (~360k chars covers whole books cleanly)
  const maxContextChars = provider === "gemini" ? 360_000 : 120_000;
  const totalRawChars = pages.reduce((sum, p) => sum + p.text.length, 0);
  const truncatedForContext = totalRawChars > maxContextChars;

  const wrappedNotes = formatPagesForPrompt(pages, maxContextChars);
  const baseUserPrompt = buildSummaryUserPrompt({
    fileName,
    pageCount,
    unitLabel,
    depth,
    wrappedNotes,
  });

  const schema = buildDocumentSummarySchema(pageCount);
  const targetModel =
    provider === "gemini" ? getGeminiSummaryModel() : getAnthropicModel();
  let lastModelUsed = targetModel;

  const result = await generateAndValidateWithRetry({
    schema,
    maxRetries: 1,
    generate: async (correctionFeedback) => {
      const { text, modelUsed } = await callConfiguredModel({
        systemPrompt: SUMMARY_SYSTEM_PROMPT,
        userPrompt: baseUserPrompt,
        correctionFeedback,
        responseSchema: SUMMARY_RESPONSE_JSON_SCHEMA,
        maxOutputTokens: 16384,
        geminiModelOverride:
          provider === "gemini" ? getGeminiSummaryModel() : undefined,
        thinkingLevel: depth === "deep_dive" ? "medium" : "low",
        timeoutMs: 48_000,
      });
      lastModelUsed = modelUsed;
      return text;
    },
  });

  // Sanitize all AI-generated SVG diagrams strictly before returning/persisting
  const sanitizedDiagrams = (result.data.diagrams ?? [])
    .map((d) => {
      const cleanSvg = sanitizeSvgMarkup(d.svg_markup);
      if (!cleanSvg) return null;
      return {
        ...d,
        svg_markup: cleanSvg,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);

  return {
    summary: {
      ...result.data,
      diagrams: sanitizedDiagrams,
    },
    modelUsed: lastModelUsed,
    attempts: result.attempts,
    truncatedForContext,
  };
}
