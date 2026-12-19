import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDailyGenerationLimit } from "@/lib/env";
import { extractLecturePages } from "@/lib/pdf/extract";
import {
  evaluateStudentExplanation,
  generateLearnTopicModule,
  type LearnTopicModule,
} from "@/lib/ai/learn";

export const maxDuration = 60;

const generateSchema = z.object({
  action: z.literal("generate"),
  documentId: z.string().uuid("Select a valid lecture file."),
  topicFocus: z.string().trim().max(140).optional(),
  forceRegenerate: z.boolean().optional().default(false),
});

const evaluateSchema = z.object({
  action: z.literal("evaluate_explanation"),
  topicTitle: z.string().trim().min(2).max(160),
  prompt: z.string().trim().min(5).max(400),
  keyIdeas: z.array(z.string().trim().max(200)).min(1).max(6),
  modelExplanation: z.string().trim().min(10).max(1200),
  studentExplanation: z.string().trim().min(5, "Write at least a short sentence in your own words.").max(1500),
});

const completeSchema = z.object({
  action: z.literal("complete"),
  courseId: z.string().uuid(),
  documentId: z.string().uuid().optional().nullable(),
  topicTitle: z.string().trim().min(2).max(140),
  understandingScore: z.coerce.number().int().min(0).max(100),
  recallScore: z.coerce.number().int().min(0).max(100),
  applicationScore: z.coerce.number().int().min(0).max(100),
  mistakesCount: z.coerce.number().int().min(0).max(20).default(0),
});

const bodySchema = z.discriminatedUnion("action", [
  generateSchema,
  evaluateSchema,
  completeSchema,
]);

function makeCacheKey(documentId: string, topicFocus?: string): string {
  const raw = `learn:v1:${documentId}:${(topicFocus ?? "").trim().toLowerCase()}`;
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 48);
}

function makeConceptKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid learn request." },
      { status: 400 }
    );
  }

  const payload = parsed.data;

  /* ------------------------------------------------------------------------
   * ACTION 3: Complete Topic Mastery & Update Concept Learning Profile
   * ---------------------------------------------------------------------- */
  if (payload.action === "complete") {
    const overall = Math.round(
      payload.understandingScore * 0.35 +
        payload.recallScore * 0.35 +
        payload.applicationScore * 0.3
    );
    const now = new Date();
    const intervalDays = overall >= 85 ? 5 : overall >= 65 ? 2 : 1;
    const nextReview = new Date(
      now.getTime() + intervalDays * 86_400_000
    ).toISOString();

    let persisted = false;
    try {
      const { error } = await supabase.from("concept_mastery").upsert(
        {
          user_id: user.id,
          course_id: payload.courseId,
          document_id: payload.documentId ?? null,
          concept_key: makeConceptKey(payload.topicTitle),
          concept_title: payload.topicTitle,
          understanding_score: payload.understandingScore,
          recall_score: payload.recallScore,
          application_score: payload.applicationScore,
          accuracy_score: overall,
          confidence_score: overall,
          mastery_score: overall,
          mistake_count: payload.mistakesCount,
          difficulty_level: overall >= 80 ? 4 : overall >= 60 ? 3 : 2,
          review_interval_days: intervalDays,
          last_reviewed_at: now.toISOString(),
          next_review_at: nextReview,
          updated_at: now.toISOString(),
        },
        { onConflict: "user_id,course_id,concept_key" }
      );
      persisted = !error;
    } catch {
      persisted = false;
    }

    return NextResponse.json({
      overall,
      nextReviewInDays: intervalDays,
      persisted,
    });
  }

  /* ------------------------------------------------------------------------
   * ACTION 2: Evaluate Student's Own-Words Explanation
   * ---------------------------------------------------------------------- */
  if (payload.action === "evaluate_explanation") {
    const dailyLimit = getDailyGenerationLimit();
    const { data: quotaRows, error: quotaError } = await supabase.rpc(
      "consume_daily_generation_quota",
      { p_limit: dailyLimit }
    );
    if (quotaError) {
      return NextResponse.json(
        { error: "Could not check daily generation limit." },
        { status: 500 }
      );
    }
    const quota = Array.isArray(quotaRows) ? quotaRows[0] : quotaRows;
    if (!quota?.allowed) {
      return NextResponse.json(
        {
          error: `Daily AI limit reached (${quota?.used ?? dailyLimit}/${dailyLimit}). Resets at midnight UTC.`,
        },
        { status: 429 }
      );
    }

    try {
      const { evaluation, modelUsed } = await evaluateStudentExplanation({
        topicTitle: payload.topicTitle,
        prompt: payload.prompt,
        keyIdeas: payload.keyIdeas,
        modelExplanation: payload.modelExplanation,
        studentExplanation: payload.studentExplanation,
      });
      return NextResponse.json({
        evaluation,
        modelUsed,
        quota: { used: quota.used, remaining: quota.remaining, limit: dailyLimit },
      });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "We couldn't evaluate your explanation right now. Please try again.",
        },
        { status: 502 }
      );
    }
  }

  /* ------------------------------------------------------------------------
   * ACTION 1: Generate (or load cached) 5-Step Guided Learning Module
   * ---------------------------------------------------------------------- */
  const { data: doc } = await supabase
    .from("documents")
    .select("id, course_id, file_name, storage_path, status")
    .eq("id", payload.documentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!doc) {
    return NextResponse.json(
      { error: "Lecture file not found." },
      { status: 404 }
    );
  }

  const { data: course } = await supabase
    .from("courses")
    .select("id, title")
    .eq("id", doc.course_id)
    .eq("user_id", user.id)
    .maybeSingle();

  // Check server-side AI response cache first (AI Cost Control — Section 27)
  const cacheKey = makeCacheKey(doc.id, payload.topicFocus);
  if (!payload.forceRegenerate) {
    try {
      const { data: cached } = await supabase
        .from("ai_response_cache")
        .select("payload, model_used")
        .eq("user_id", user.id)
        .eq("cache_key", cacheKey)
        .maybeSingle();
      if (cached?.payload) {
        return NextResponse.json({
          module: cached.payload as LearnTopicModule,
          documentName: doc.file_name,
          courseId: doc.course_id,
          courseTitle: course?.title ?? "Course",
          cached: true,
          modelUsed: cached.model_used ?? "cached",
        });
      }
    } catch {
      // Cache table optional until migration 0007 runs
    }
  }

  // Extract pages before consuming quota
  const admin = createAdminClient();
  const { data: blob, error: dlErr } = await admin.storage
    .from("lecture-pdfs")
    .download(doc.storage_path);

  if (dlErr || !blob) {
    return NextResponse.json(
      { error: "Your uploaded file couldn't be read right now. Try again in a moment." },
      { status: 500 }
    );
  }

  let extracted;
  try {
    extracted = await extractLecturePages(new Uint8Array(await blob.arrayBuffer()));
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Your file couldn't be processed. Try again or upload another file.",
      },
      { status: 400 }
    );
  }

  const dailyLimit = getDailyGenerationLimit();
  const { data: quotaRows, error: quotaError } = await supabase.rpc(
    "consume_daily_generation_quota",
    { p_limit: dailyLimit }
  );
  if (quotaError) {
    return NextResponse.json(
      { error: "Could not check daily generation limit." },
      { status: 500 }
    );
  }
  const quota = Array.isArray(quotaRows) ? quotaRows[0] : quotaRows;
  if (!quota?.allowed) {
    return NextResponse.json(
      {
        error: `Daily AI limit reached (${quota?.used ?? dailyLimit}/${dailyLimit}). Resets at midnight UTC.`,
        quota: { used: quota?.used ?? dailyLimit, remaining: 0, limit: dailyLimit },
      },
      { status: 429 }
    );
  }

  let generated;
  try {
    generated = await generateLearnTopicModule({
      courseTitle: course?.title ?? "Course",
      fileName: doc.file_name,
      topicFocus: payload.topicFocus,
      pageCount: extracted.pageCount,
      pages: extracted.pages,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "We couldn't generate this lesson right now. Your uploaded file is safe.",
        quota: { used: quota.used, remaining: quota.remaining, limit: dailyLimit },
      },
      { status: 502 }
    );
  }

  // Save in cache best-effort so repeat visits don't burn AI tokens
  try {
    await supabase.from("ai_response_cache").upsert(
      {
        user_id: user.id,
        cache_key: cacheKey,
        kind: "learn_topic",
        payload: generated.module as unknown as Record<string, unknown>,
        model_used: generated.modelUsed,
      },
      { onConflict: "user_id,cache_key" }
    );
  } catch {
    // Optional cache
  }

  return NextResponse.json({
    module: generated.module,
    documentName: doc.file_name,
    courseId: doc.course_id,
    courseTitle: course?.title ?? "Course",
    cached: false,
    modelUsed: generated.modelUsed,
    quota: { used: quota.used, remaining: quota.remaining, limit: dailyLimit },
  });
}
