import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit } from "@/lib/env";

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

  return NextResponse.json({
    jobs: jobsRes.data ?? [],
    quota: {
      used,
      remaining: Math.max(dailyLimit - used, 0),
      limit: dailyLimit,
    },
  });
}
