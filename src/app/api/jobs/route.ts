import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDailyGenerationLimit } from "@/lib/env";

const STALE_JOB_MS = 95_000;
const ACTIVE_JOB_STATUSES = new Set([
  "queued",
  "extracting",
  "generating",
  "validating",
]);

const uuidSchema = z.string().uuid();

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const courseId = request.nextUrl.searchParams.get("courseId");
  const documentId = request.nextUrl.searchParams.get("documentId");

  if (courseId && !uuidSchema.safeParse(courseId).success) {
    return NextResponse.json({ error: "Invalid courseId" }, { status: 400 });
  }
  if (documentId && !uuidSchema.safeParse(documentId).success) {
    return NextResponse.json({ error: "Invalid documentId" }, { status: 400 });
  }

  let query = supabase
    .from("generation_jobs")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  if (courseId) query = query.eq("course_id", courseId);
  if (documentId) query = query.eq("document_id", documentId);

  const todayUtc = new Date().toISOString().slice(0, 10);
  const dailyLimit = getDailyGenerationLimit();

  const [jobsRes, usageRes] = await Promise.all([
    query,
    supabase
      .from("daily_usage")
      .select("generation_count")
      .eq("user_id", user.id)
      .eq("usage_date", todayUtc)
      .maybeSingle(),
  ]);

  if (jobsRes.error) {
    return NextResponse.json(
      { error: "Failed to load generation jobs." },
      { status: 500 }
    );
  }

  const used = usageRes.data?.generation_count ?? 0;
  const jobs = jobsRes.data ?? [];

  // Recover any background job killed silently by a serverless timeout so UI never spins forever
  const nowMs = Date.now();
  const staleIds = jobs
    .filter((job) => {
      if (!ACTIVE_JOB_STATUSES.has(job.status)) return false;
      const refTime = new Date(
        job.started_at || job.created_at
      ).getTime();
      return Number.isFinite(refTime) && nowMs - refTime > STALE_JOB_MS;
    })
    .map((job) => job.id);

  if (staleIds.length > 0) {
    try {
      const admin = createAdminClient();
      const completedAt = new Date(nowMs).toISOString();
      await admin
        .from("generation_jobs")
        .update({
          status: "failed",
          stage_message: "Generation timed out",
          error_message:
            "Generation timed out before finishing. Please try again.",
          completed_at: completedAt,
        })
        .eq("user_id", user.id)
        .in("id", staleIds);

      for (const job of jobs) {
        if (staleIds.includes(job.id)) {
          job.status = "failed";
          job.stage_message = "Generation timed out";
          job.error_message =
            "Generation timed out before finishing. Please try again.";
          job.completed_at = completedAt;
        }
      }
    } catch {
      // Non-fatal: return jobs as-is
    }
  }

  return NextResponse.json({
    jobs,
    quota: {
      used,
      remaining: Math.max(dailyLimit - used, 0),
      limit: dailyLimit,
    },
  });
}
