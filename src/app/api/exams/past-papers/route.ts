import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDailyGenerationLimit } from "@/lib/env";
import { extractLecturePages } from "@/lib/pdf/extract";
import { analyzePastPapersFromPages } from "@/lib/ai/exams";
import type { StudyArtifactRecord } from "@/lib/tutor/modes";

export const maxDuration = 60;

const analyzeSchema = z.union([
  z.object({
    documentId: z.string().uuid("Select a valid past paper file."),
  }),
  z.object({
    courseId: z.string().uuid("Select a valid course."),
    storagePath: z.string().min(1).max(512),
    fileName: z.string().trim().min(1).max(255),
  }),
]);

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("study_artifacts")
    .select("*")
    .eq("user_id", user.id)
    .eq("artifact_type", "past_paper_analysis")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    if (error.code === "42P01" || error.message.includes("study_artifacts")) {
      return NextResponse.json({ analyses: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    analyses: (data as StudyArtifactRecord[] | null) ?? [],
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

  const parsed = analyzeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  let bytes: Uint8Array;
  let fileName: string;
  let courseId: string;
  let courseTitle = "Course";
  let documentId: string | null = null;
  let tempStoragePath: string | null = null;

  if ("documentId" in parsed.data) {
    const { data: doc } = await supabase
      .from("documents")
      .select("id, course_id, file_name, storage_path")
      .eq("id", parsed.data.documentId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!doc) {
      return NextResponse.json({ error: "File not found." }, { status: 404 });
    }

    const { data: course } = await supabase
      .from("courses")
      .select("title")
      .eq("id", doc.course_id)
      .eq("user_id", user.id)
      .maybeSingle();

    const { data: blob, error: dlErr } = await admin.storage
      .from("lecture-pdfs")
      .download(doc.storage_path);

    if (dlErr || !blob) {
      return NextResponse.json(
        { error: "Could not read file from storage." },
        { status: 500 }
      );
    }

    bytes = new Uint8Array(await blob.arrayBuffer());
    fileName = doc.file_name;
    courseId = doc.course_id;
    courseTitle = course?.title ?? "Course";
    documentId = doc.id;
  } else {
    const expectedPrefix = `${user.id}/summaries/`;
    if (
      !parsed.data.storagePath.startsWith(expectedPrefix) ||
      parsed.data.storagePath.includes("..")
    ) {
      return NextResponse.json({ error: "Invalid upload path." }, { status: 403 });
    }

    const { data: course } = await supabase
      .from("courses")
      .select("id, title")
      .eq("id", parsed.data.courseId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!course) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    tempStoragePath = parsed.data.storagePath;
    const { data: blob, error: dlErr } = await admin.storage
      .from("lecture-pdfs")
      .download(parsed.data.storagePath);

    if (dlErr || !blob) {
      return NextResponse.json(
        { error: "Could not read uploaded past paper from storage." },
        { status: 500 }
      );
    }

    bytes = new Uint8Array(await blob.arrayBuffer());
    fileName = parsed.data.fileName;
    courseId = course.id;
    courseTitle = course.title;
  }

  let extracted;
  try {
    extracted = await extractLecturePages(bytes);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not read text from this past paper.",
      },
      { status: 400 }
    );
  } finally {
    if (tempStoragePath) {
      try {
        await admin.storage.from("lecture-pdfs").remove([tempStoragePath]);
      } catch {
        // Best-effort cleanup
      }
    }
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

  let generated;
  try {
    generated = await analyzePastPapersFromPages({
      courseTitle,
      fileName,
      pageCount: extracted.pageCount,
      pages: extracted.pages,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Past paper analysis failed. Please try again.",
        quota: {
          used: quota.used,
          remaining: quota.remaining,
          limit: dailyLimit,
        },
      },
      { status: 502 }
    );
  }

  const insertPayload = {
    user_id: user.id,
    course_id: courseId,
    document_id: documentId,
    artifact_type: "past_paper_analysis" as const,
    title: generated.analysis.title,
    payload: generated.analysis as unknown as Record<string, unknown>,
    model_used: generated.modelUsed,
  };

  const { data: savedRow, error: saveError } = await supabase
    .from("study_artifacts")
    .insert(insertPayload)
    .select("*")
    .single();

  const persisted = !saveError && Boolean(savedRow);
  const artifact: StudyArtifactRecord = persisted
    ? (savedRow as StudyArtifactRecord)
    : {
        id: crypto.randomUUID(),
        ...insertPayload,
        created_at: new Date().toISOString(),
      };

  return NextResponse.json(
    {
      artifact,
      persisted,
      quota: {
        used: quota.used,
        remaining: quota.remaining,
        limit: dailyLimit,
      },
    },
    { status: 201 }
  );
}
