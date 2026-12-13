export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getPublicSupabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Copy .env.example to .env.local and add your Supabase credentials."
    );
  }

  return { url, anonKey };
}

export function getDailyGenerationLimit(): number {
  const raw = process.env.DAILY_GENERATION_LIMIT;
  const parsed = raw ? Number.parseInt(raw, 10) : 50;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 50;
}

export function getAnthropicModel(): string {
  const model = process.env.ANTHROPIC_MODEL?.trim();
  return model && model.length > 0 ? model : "claude-sonnet-5-5";
}

export function getGeminiModel(): string {
  const model = process.env.GEMINI_MODEL?.trim();
  return model && model.length > 0 ? model : "gemini-4-hydrogen";
}

/**
 * Frontier reasoning model for deep book, PDF, and PowerPoint summarization.
 * Defaults to Gemini 4 Neon (`gemini-4-neon`, 1M-token context window).
 */
export function getGeminiSummaryModel(): string {
  const model = process.env.GEMINI_SUMMARY_MODEL?.trim();
  return model && model.length > 0 ? model : "gemini-4-neon";
}

export type AiProvider = "gemini" | "anthropic";

/**
 * Selects the active server-only AI provider.
 * - Honors explicit `AI_PROVIDER` (`gemini` or `anthropic`)
 * - Otherwise auto-selects `gemini` when `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) is configured,
 *   falling back to `anthropic` when `ANTHROPIC_API_KEY` is configured.
 */
export function getAiProvider(): AiProvider {
  const explicit = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (explicit === "gemini") return "gemini";
  if (explicit === "anthropic") return "anthropic";

  const hasGeminiKey = Boolean(
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim()
  );
  if (hasGeminiKey) return "gemini";

  return "anthropic";
}
