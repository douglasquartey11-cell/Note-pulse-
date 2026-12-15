import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDailyGenerationLimit } from "@/lib/env";
import { extractLecturePages } from "@/lib/pdf/extract";
import {
  generateFormulaSheetFromPages,
  generateKeyDefinitionsFromPages,
} from "@/lib/ai/tutor";
import type { StudyArtifactRecord } from "@/lib/tutor/modes";

export const maxDuration = 60;

const createArtifactSchema = z.object({
  documentId: z.string().uuid("Select a valid lecture file."),
  artifactType: z.enum(["formula_sheet", "key_definitions"]),
});

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" || Boolean(error.message?.includes("study_artifacts"))
  );
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const typeParam = url.searchParams.get("type");

  let query = supabase
    .from("study_artifacts")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);

  if (
    typeParam === "formula_sheet" ||
    typeParam === "key_definitions" ||
    typeParam === "past_paper_analysis"
  ) {
    query = query.eq("artifact_type", typeParam);
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ artifacts: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    artifacts: (data as StudyArtifactRecord[] | null) ?? [],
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

  const parsed = createArtifactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const { documentId, artifactType } = parsed.data;

  const { data: doc, error: docError } = await supabase
    .from("documents")
    .select("id, course_id, file_name, storage_path, status")
    .eq("id", documentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (docError || !doc) {
    return NextResponse.json({ error: "Lecture file not found." }, { status: 404 });
  }

  if (doc.status === "uploading") {
    return NextResponse.json(
      { error: "Wait until this file finishes uploading before generating." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: blob, error: dlError } = await admin.storage
    .from("lecture-pdfs")
    .download(doc.storage_path);

  if (dlError || !blob) {
    return NextResponse.json(
      { error: "Could not download lecture file from storage." },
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
            : "Could not read text from this file.",
      },
      { status: 400 }
    );
  }

  // Enforce atomic daily quota after verifying the file is readable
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

  let title: string;
  let payload: Record<string, unknown>;
  let modelUsed: string;

  try {
    if (artifactType === "formula_sheet") {
      const generated = await generateFormulaSheetFromPages({
        fileName: doc.file_name,
        pageCount: extracted.pageCount,
        pages: extracted.pages,
      });
      title = generated.sheet.title;
      payload = generated.sheet as unknown as Record<string, unknown>;
      modelUsed = generated.modelUsed;
    } else {
      const generated = await generateKeyDefinitionsFromPages({
        fileName: doc.file_name,
        pageCount: extracted.pageCount,
        pages: extracted.pages,
      });
      title = generated.sheet.title;
      payload = generated.sheet as unknown as Record<string, unknown>;
      modelUsed = generated.modelUsed;
    }
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Generation failed unexpectedly. Please try again.",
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
    course_id: doc.course_id,
    document_id: doc.id,
    artifact_type: artifactType,
    title,
    payload,
    model_used: modelUsed,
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
