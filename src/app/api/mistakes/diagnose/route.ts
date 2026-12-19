import crypto from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit } from "@/lib/env";
import {
  diagnoseWrongAnswer,
  type WrongAnswerDiagnosis,
} from "@/lib/ai/learn";

export const maxDuration = 60;

const diagnoseSchema = z.object({
  courseId: z.string().uuid().optional().nullable(),
  documentId: z.string().uuid().optional().nullable(),
  conceptTitle: z.string().trim().max(160).optional(),
  question: z.string().trim().min(5).max(800),
  studentAnswer: z.string().trim().min(1).max(400),
  correctAnswer: z.string().trim().min(1).max(400),
  referenceExplanation: z.string().trim().min(2).max(1200),
  courseTitle: z.string().trim().max(160).optional(),
  sourcePage: z.coerce.number().int().min(1).max(1000).optional().nullable(),
});

const patchSchema = z.object({
  mistakeId: z.string().uuid(),
  retryPassed: z.boolean(),
});

function makeDiagnosisCacheKey(question: string, studentAnswer: string): string {
  const raw = `mistake:v1:${question.trim().toLowerCase()}:${studentAnswer.trim().toLowerCase()}`;
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 48);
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

  const parsed = diagnoseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const cacheKey = makeDiagnosisCacheKey(data.question, data.studentAnswer);

  let diagnosis: WrongAnswerDiagnosis | null = null;
  let cached = false;
  let modelUsed = "cached";

  // 1. Check server-side AI cache first (zero quota cost on repeated lookup)
  try {
    const { data: cachedRow } = await supabase
      .from("ai_response_cache")
      .select("payload, model_used")
      .eq("user_id", user.id)
      .eq("cache_key", cacheKey)
      .maybeSingle();

    if (cachedRow?.payload) {
      diagnosis = cachedRow.payload as WrongAnswerDiagnosis;
      modelUsed = cachedRow.model_used ?? "cached";
      cached = true;
    }
  } catch {
    // Cache table optional before migration 0007
  }

  // 2. Otherwise consume quota and diagnose with server-only AI
  if (!diagnosis) {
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
      const out = await diagnoseWrongAnswer({
        question: data.question,
        studentAnswer: data.studentAnswer,
        correctAnswer: data.correctAnswer,
        referenceExplanation: data.referenceExplanation,
        courseTitle: data.courseTitle,
      });
      diagnosis = out.diagnosis;
      modelUsed = out.modelUsed;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Could not diagnose this answer right now. Please try again.",
        },
        { status: 502 }
      );
    }

    // Store in cache best-effort
    try {
      await supabase.from("ai_response_cache").upsert(
        {
          user_id: user.id,
          cache_key: cacheKey,
          kind: "mistake_diagnosis",
          payload: diagnosis as unknown as Record<string, unknown>,
          model_used: modelUsed,
        },
        { onConflict: "user_id,cache_key" }
      );
    } catch {
      // Optional cache
    }
  }

  // 3. Log the mistake into mistake_logs (best-effort if migration 0007 is applied)
  let mistakeId: string | null = null;
  if (data.courseId) {
    try {
      const { data: inserted } = await supabase
        .from("mistake_logs")
        .insert({
          user_id: user.id,
          course_id: data.courseId,
          document_id: data.documentId ?? null,
          concept_title: data.conceptTitle || data.courseTitle || "Course Concept",
          question: data.question,
          user_answer: data.studentAnswer,
          correct_answer: data.correctAnswer,
          misconception: diagnosis.what_went_wrong,
          memory_hook: diagnosis.how_to_remember,
          retry_passed: false,
          source_page: data.sourcePage ?? null,
        })
        .select("id")
        .single();
      mistakeId = inserted?.id ?? null;
    } catch {
      mistakeId = null;
    }
  }

  return NextResponse.json({
    mistakeId,
    diagnosis,
    cached,
    modelUsed,
  });
}

export async function PATCH(request: Request) {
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

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  try {
    await supabase
      .from("mistake_logs")
      .update({ retry_passed: parsed.data.retryPassed })
      .eq("id", parsed.data.mistakeId)
      .eq("user_id", user.id);
  } catch {
    // Optional until migration 0007 runs
  }

  return NextResponse.json({ updated: true });
}
