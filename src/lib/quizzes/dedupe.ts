import type { ExtractedPdfPage } from "@/lib/ai/schemas";

export interface QuizQuestionFingerprint {
  question: string;
  correctAnswer?: string;
  sourcePage?: number;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "being",
  "between",
  "both",
  "by",
  "can",
  "correct",
  "correctly",
  "describes",
  "describe",
  "did",
  "do",
  "does",
  "during",
  "each",
  "false",
  "following",
  "for",
  "from",
  "given",
  "has",
  "have",
  "how",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "may",
  "most",
  "not",
  "of",
  "on",
  "one",
  "or",
  "statement",
  "such",
  "than",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "to",
  "true",
  "under",
  "used",
  "using",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "while",
  "who",
  "why",
  "will",
  "with",
  "would",
]);

function stemSimple(word: string): string {
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

export function normalizeQuizText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractContentTokens(text: string): Set<string> {
  const normalized = normalizeQuizText(text);
  const tokens = new Set<string>();
  for (const raw of normalized.split(" ")) {
    if (!raw || raw.length < 2) continue;
    if (STOP_WORDS.has(raw)) continue;
    tokens.add(stemSimple(raw));
  }
  return tokens;
}

export function computeTokenSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;
  // Containment catches a shorter paraphrase that is a subset of a longer stem
  const minSize = Math.min(a.size, b.size);
  const containment = minSize >= 4 ? intersection / minSize : 0;
  return Math.max(jaccard, containment * 0.85);
}

/**
 * Returns true if `candidate` duplicates or closely paraphrases any question in `existing`.
 */
export function isDuplicateQuizQuestion(
  candidate: QuizQuestionFingerprint,
  existing: QuizQuestionFingerprint[]
): boolean {
  const candNorm = normalizeQuizText(candidate.question);
  if (!candNorm) return true;

  const candStemTokens = extractContentTokens(candidate.question);
  const candAnsNorm = candidate.correctAnswer
    ? normalizeQuizText(candidate.correctAnswer)
    : "";
  const candAnsTokens = candidate.correctAnswer
    ? extractContentTokens(candidate.correctAnswer)
    : new Set<string>();

  for (const prior of existing) {
    const priorNorm = normalizeQuizText(prior.question);
    if (!priorNorm) continue;

    // 1. Exact normalized stem match
    if (candNorm === priorNorm) return true;

    // 2. Semantic paraphrase / high content-token overlap on question stem
    const priorStemTokens = extractContentTokens(prior.question);
    const stemSim = computeTokenSimilarity(candStemTokens, priorStemTokens);
    if (stemSim >= 0.55) return true;

    // 3. Same source page + overlapping concept & same/near-identical correct answer
    const samePage =
      candidate.sourcePage !== undefined &&
      prior.sourcePage !== undefined &&
      candidate.sourcePage === prior.sourcePage;

    if (candAnsNorm && prior.correctAnswer) {
      const priorAnsNorm = normalizeQuizText(prior.correctAnswer);
      const priorAnsTokens = extractContentTokens(prior.correctAnswer);
      const ansSim = computeTokenSimilarity(candAnsTokens, priorAnsTokens);

      if (candAnsNorm === priorAnsNorm && (samePage || stemSim >= 0.25)) {
        return true;
      }
      if (samePage && ansSim >= 0.65 && stemSim >= 0.28) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Splits a document's pages into non-overlapping contiguous ranges for multi-batch
 * quiz generation so each batch explores different slides/pages of the lecture.
 * For short documents (< batchCount * 2 pages), returns the full page list for each batch.
 */
export function partitionPagesForBatches(
  pages: ExtractedPdfPage[],
  batchCount: number
): Array<{
  pages: ExtractedPdfPage[];
  startPage: number;
  endPage: number;
}> {
  if (pages.length === 0 || batchCount <= 1) {
    const startPage = pages[0]?.pageNumber ?? 1;
    const endPage = pages[pages.length - 1]?.pageNumber ?? 1;
    return [{ pages, startPage, endPage }];
  }

  // Short deck: give every batch full context so each batch still has plenty of facts
  if (pages.length < batchCount * 2) {
    const startPage = pages[0].pageNumber;
    const endPage = pages[pages.length - 1].pageNumber;
    return Array.from({ length: batchCount }, () => ({
      pages,
      startPage,
      endPage,
    }));
  }

  const slices: Array<{
    pages: ExtractedPdfPage[];
    startPage: number;
    endPage: number;
  }> = [];
  for (let i = 0; i < batchCount; i++) {
    const startIdx = Math.floor((i * pages.length) / batchCount);
    const endIdx = Math.floor(((i + 1) * pages.length) / batchCount);
    const slice = pages.slice(startIdx, Math.max(startIdx + 1, endIdx));
    slices.push({
      pages: slice,
      startPage: slice[0].pageNumber,
      endPage: slice[slice.length - 1].pageNumber,
    });
  }
  return slices;
}
