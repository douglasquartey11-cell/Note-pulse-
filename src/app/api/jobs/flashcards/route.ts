import { after, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit } from "@/lib/env";
import { inngest } from "@/inngest/client";
import { runFlashcardPipelineLocal } from "@/lib/jobs/runners";

export const maxDuration = 60;

const triggerSchema = z.object({
  documentId: z.string().uuid("Invalid document ID."),
  targetCount: z.number().int().min(4).max(30).optional(),
});

const ACTIVE_STATUSES = ["queued", "extracting", "generating", "validating"];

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

  const parsed = triggerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const { documentId, targetCount } = parsed.data;

  // Verify document exists and belongs to the authenticated user (RLS)
  const { data: doc, error: docError } = await supabase
    .from("documents")
    .select("id, course_id, file_name, status")
    .eq("id", documentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (docError || !doc) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  if (doc.status === "uploading") {
    return NextResponse.json(
      { error: "Finish uploading this PDF before generating flashcards." },
      { status: 400 }
    );
  }

  // Prevent duplicate concurrent jobs for the same document
  const { data: existingActive } = await supabase
    .from("generation_jobs")
    .select("id, status")
    .eq("document_id", documentId)
    .eq("user_id", user.id)
    .eq("job_type", "flashcards")
    .in("status", ACTIVE_STATUSES)
    .limit(1)
    .maybeSingle();

  if (existingActive) {
    return NextResponse.json(
      { error: "Flashcard generation is already running for this lecture." },
      { status: 409 }
    );
  }

  // Atomically enforce daily generation limit per user via Postgres RPC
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
        error: `Daily AI generation limit reached (${quota?.used ?? dailyLimit}/${dailyLimit} runs used today). Quota resets at midnight UTC.`,
        quota: {
          used: quota?.used ?? dailyLimit,
          remaining: 0,
          limit: dailyLimit,
        },
      },
      { status: 429 }
    );
  }

  // Create visible queued job record
  const { data: job, error: jobError } = await supabase
    .from("generation_jobs")
    .insert({
      user_id: user.id,
      course_id: doc.course_id,
      document_id: doc.id,
      job_type: "flashcards",
      status: "queued",
      progress: 5,
      stage_message: "Queued for background processing...",
    })
    .select("*")
    .single();

  if (jobError || !job) {
    return NextResponse.json(
      { error: "Failed to create generation job." },
      { status: 500 }
    );
  }

  await supabase
    .from("documents")
    .update({ status: "processing", error_message: null })
    .eq("id", doc.id)
    .eq("user_id", user.id);

  // Dispatch Inngest background event (with graceful local-dev fallback if Inngest Dev Server isn't running)
  const payload = {
    jobId: job.id,
    userId: user.id,
    courseId: doc.course_id,
    documentId: doc.id,
    targetCount,
  };

  const useInngest = Boolean(process.env.INNGEST_EVENT_KEY?.trim());

  if (!useInngest) {
    after(async () => {
      await runFlashcardPipelineLocal(payload);
    });
  } else {
    try {
      const sent = await inngest.send({
        name: "study/flashcards.generate",
        data: payload,
      });

      const eventId = sent.ids?.[0] ?? null;
      if (eventId) {
        await supabase
          .from("generation_jobs")
          .update({ inngest_event_id: eventId })
          .eq("id", job.id)
          .eq("user_id", user.id);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? `Background worker dispatch failed: ${err.message}. Ensure Inngest is configured properly.`
          : "Background worker dispatch failed.";

      await Promise.all([
        supabase
          .from("generation_jobs")
          .update({
            status: "failed",
            stage_message: "Dispatch failed",
            error_message: message,
            completed_at: new Date().toISOString(),
          })
          .eq("id", job.id)
          .eq("user_id", user.id),
        supabase
          .from("documents")
          .update({ status: "failed", error_message: message })
          .eq("id", doc.id)
          .eq("user_id", user.id),
      ]);

      return NextResponse.json(
        {
          error: message,
          jobId: job.id,
          quota: {
            used: quota.used,
            remaining: quota.remaining,
            limit: dailyLimit,
          },
        },
        { status: 502 }
      );
    }
  }

  return NextResponse.json(
    {
      job,
      quota: {
        used: quota.used,
        remaining: quota.remaining,
        limit: dailyLimit,
      },
    },
    { status: 202 }
  );
}
