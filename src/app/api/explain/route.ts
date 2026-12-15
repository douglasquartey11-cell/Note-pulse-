import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit } from "@/lib/env";
import { explainStudyConcept, TEACHING_MODE_VALUES } from "@/lib/ai/tutor";
import type { TeachingMode } from "@/types/database";

export const maxDuration = 60;

const explainBodySchema = z.object({
  prompt: z.string().trim().min(3, "Missing concept to explain.").max(1500),
  answer: z.string().trim().max(1500).optional(),
  courseTitle: z.string().trim().max(160).optional(),
  sourceLabel: z.string().trim().min(1).max(200).default("Uploaded notes"),
  teachingMode: z.enum(TEACHING_MODE_VALUES).optional().default("beginner"),
});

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

  const parsed = explainBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid explain request." },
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
        error: `Daily AI limit reached (${quota?.used ?? dailyLimit}/${dailyLimit} runs used today). Quota resets at midnight UTC.`,
        quota: {
          used: quota?.used ?? dailyLimit,
          remaining: 0,
          limit: dailyLimit,
        },
      },
      { status: 429 }
    );
  }

  try {
    const { explanation, modelUsed } = await explainStudyConcept({
      prompt: parsed.data.prompt,
      answer: parsed.data.answer,
      courseTitle: parsed.data.courseTitle,
      sourceLabel: parsed.data.sourceLabel,
      teachingMode: parsed.data.teachingMode as TeachingMode,
    });

    return NextResponse.json({
      explanation,
      modelUsed,
      quota: {
        used: quota.used,
        remaining: quota.remaining,
        limit: dailyLimit,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not generate an explanation right now. Please try again.",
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
