import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { StudySessionRecord } from "@/types/database";

const createSessionSchema = z.object({
  courseId: z.string().uuid().optional().nullable(),
  targetMinutes: z.coerce.number().int().min(5).max(180).default(25),
  durationSeconds: z.coerce.number().int().min(1).max(36_000),
  accuracyPct: z.coerce.number().int().min(0).max(100).nullable().optional(),
  conceptsImproved: z.coerce.number().int().min(0).max(500).default(0),
  needsReviewCount: z.coerce.number().int().min(0).max(500).default(0),
  missions: z
    .array(
      z.object({
        id: z.string().max(60),
        label: z.string().max(200),
        completed: z.boolean(),
      })
    )
    .max(12)
    .default([]),
});

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("study_sessions")
    .select("*")
    .eq("user_id", user.id)
    .order("completed_at", { ascending: false })
    .limit(15);

  if (error) {
    if (error.code === "42P01" || error.message.includes("study_sessions")) {
      return NextResponse.json({ sessions: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    sessions: (data as StudySessionRecord[] | null) ?? [],
    tableMissing: false,
  });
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

  const parsed = createSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid session data." },
      { status: 400 }
    );
  }

  const insertPayload = {
    user_id: user.id,
    course_id: parsed.data.courseId ?? null,
    target_minutes: parsed.data.targetMinutes,
    duration_seconds: parsed.data.durationSeconds,
    accuracy_pct: parsed.data.accuracyPct ?? null,
    concepts_improved: parsed.data.conceptsImproved,
    needs_review_count: parsed.data.needsReviewCount,
    missions: parsed.data.missions,
  };

  const { data: savedRow, error } = await supabase
    .from("study_sessions")
    .insert(insertPayload)
    .select("*")
    .single();

  const persisted = !error && Boolean(savedRow);
  const session: StudySessionRecord = persisted
    ? (savedRow as StudySessionRecord)
    : {
        id: crypto.randomUUID(),
        ...insertPayload,
        completed_at: new Date().toISOString(),
      };

  return NextResponse.json({ session, persisted }, { status: 201 });
}
