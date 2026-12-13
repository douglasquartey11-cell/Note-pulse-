import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDailyGenerationLimit } from "@/lib/env";
import { extractDocumentForSummary } from "@/lib/pdf/extract";
import { generateDocumentSummaryFromPages } from "@/lib/ai/claude";
import {
  SUMMARY_DEPTH_VALUES,
  type SummaryDepth,
} from "@/lib/ai/schemas";
import type { DocumentSummaryRecord } from "@/types/database";

export const maxDuration = 60;

const jsonBodySchema = z.union([
  z.object({
    documentId: z.string().uuid("Invalid document ID."),
    depth: z.enum(SUMMARY_DEPTH_VALUES).optional().default("comprehensive"),
  }),
  z.object({
    storagePath: z.string().min(1, "Missing uploaded file path.").max(512),
    fileName: z.string().trim().min(1, "Missing file name.").max(255),
    depth: z.enum(SUMMARY_DEPTH_VALUES).optional().default("comprehensive"),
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
    .from("document_summaries")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    // Gracefully return empty list if migration 0003 hasn't been run yet
    if (error.code === "42P01" || error.message.includes("document_summaries")) {
      return NextResponse.json({ summaries: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    summaries: (data as DocumentSummaryRecord[] | null) ?? [],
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

  const contentType = request.headers.get("content-type") ?? "";
  let bytes: Uint8Array;
  let sourceName: string;
  let depth: SummaryDepth = "comprehensive";
  let courseId: string | null = null;
  let documentId: string | null = null;
  let tempStoragePath: string | null = null;

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const rawDepth = String(formData.get("depth") ?? "comprehensive");
      const rawCourseId = formData.get("courseId");

      if (!(file instanceof File) || file.size === 0) {
        return NextResponse.json(
          { error: "Please choose a book (.epub, .pdf, .txt) or presentation (.ppt, .pptx) file." },
          { status: 400 }
        );
      }

      if (
        rawDepth === "executive" ||
        rawDepth === "comprehensive" ||
        rawDepth === "deep_dive"
      ) {
        depth = rawDepth;
      }

      if (typeof rawCourseId === "string" && rawCourseId.trim().length > 0) {
        const uuidCheck = z.string().uuid().safeParse(rawCourseId.trim());
        if (uuidCheck.success) {
          courseId = uuidCheck.data;
        }
      }

      sourceName = file.name || "Uploaded document";
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      const body: unknown = await request.json();
      const parsed = jsonBodySchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid request." },
          { status: 400 }
        );
      }

      depth = parsed.data.depth;

      if ("storagePath" in parsed.data) {
        const requestedPath = parsed.data.storagePath;
        const expectedPrefix = `${user.id}/summaries/`;
        if (
          !requestedPath.startsWith(expectedPrefix) ||
          requestedPath.includes("..")
        ) {
          return NextResponse.json(
            { error: "Invalid uploaded file reference." },
            { status: 403 }
          );
        }

        tempStoragePath = requestedPath;
        const admin = createAdminClient();
        const { data: blob, error: downloadError } = await admin.storage
          .from("lecture-pdfs")
          .download(requestedPath);

        if (downloadError || !blob) {
          return NextResponse.json(
            { error: "Could not read your uploaded file from storage. Please try uploading again." },
            { status: 500 }
          );
        }

        sourceName = parsed.data.fileName;
        bytes = new Uint8Array(await blob.arrayBuffer());
      } else {
        const { data: doc, error: docError } = await supabase
          .from("documents")
          .select("id, course_id, file_name, storage_path, status")
          .eq("id", parsed.data.documentId)
          .eq("user_id", user.id)
          .maybeSingle();

        if (docError || !doc) {
          return NextResponse.json(
            { error: "Lecture file not found." },
            { status: 404 }
          );
        }

        if (doc.status === "uploading") {
          return NextResponse.json(
            { error: "Wait until this file finishes uploading before summarizing." },
            { status: 400 }
          );
        }

        const admin = createAdminClient();
        const { data: blob, error: downloadError } = await admin.storage
          .from("lecture-pdfs")
          .download(doc.storage_path);

        if (downloadError || !blob) {
          return NextResponse.json(
            { error: "Could not download lecture file from storage." },
            { status: 500 }
          );
        }

        sourceName = doc.file_name;
        courseId = doc.course_id;
        documentId = doc.id;
        bytes = new Uint8Array(await blob.arrayBuffer());
      }
    }
  } catch (err) {
    if (tempStoragePath) {
      try {
        const admin = createAdminClient();
        await admin.storage.from("lecture-pdfs").remove([tempStoragePath]);
      } catch {
        // Best-effort cleanup
      }
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not read the uploaded file.",
      },
      { status: 400 }
    );
  }

  // 1. Extract text before consuming daily AI quota so invalid files never burn quota
  let extracted;
  try {
    extracted = await extractDocumentForSummary(bytes, sourceName);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not extract text from this file.",
      },
      { status: 400 }
    );
  } finally {
    // Always remove temporary direct-uploaded summarizer file after bytes are extracted
    if (tempStoragePath) {
      try {
        const admin = createAdminClient();
        await admin.storage.from("lecture-pdfs").remove([tempStoragePath]);
      } catch {
        // Best-effort cleanup
      }
    }
  }

  // 2. Enforce atomic daily AI generation quota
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

  // 3. Summarize on the server with Gemini 4 Neon (high reasoning strength)
  let generated;
  try {
    generated = await generateDocumentSummaryFromPages({
      fileName: sourceName,
      pageCount: extracted.pageCount,
      unitLabel: extracted.unitLabel,
      pages: extracted.pages,
      depth,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "AI summarization failed unexpectedly.",
        quota: {
          used: quota.used,
          remaining: quota.remaining,
          limit: dailyLimit,
        },
      },
      { status: 502 }
    );
  }

  // 4. Persist summary in Supabase (if migration 0003 has been run); otherwise return directly
  const nowIso = new Date().toISOString();
  const payloadToInsert = {
    user_id: user.id,
    course_id: courseId,
    document_id: documentId,
    source_name: sourceName,
    source_kind: extracted.sourceKind,
    unit_label: extracted.unitLabel,
    page_count: extracted.pageCount,
    depth,
    title: generated.summary.title,
    overview: generated.summary.overview,
    key_takeaways: generated.summary.key_takeaways,
    sections: generated.summary.sections,
    key_terms: generated.summary.key_terms,
    study_questions: generated.summary.study_questions,
    calculations: generated.summary.calculations,
    diagrams: generated.summary.diagrams,
    source_images: extracted.images,
    model_used: generated.modelUsed,
  };

  const { data: savedRow, error: saveError } = await supabase
    .from("document_summaries")
    .insert(payloadToInsert)
    .select("*")
    .single();

  const persisted = !saveError && Boolean(savedRow);
  const summaryRecord: DocumentSummaryRecord = persisted
    ? (savedRow as DocumentSummaryRecord)
    : {
        id: crypto.randomUUID(),
        ...payloadToInsert,
        created_at: nowIso,
      };

  return NextResponse.json(
    {
      summary: summaryRecord,
      persisted,
      truncatedForContext: generated.truncatedForContext,
      quota: {
        used: quota.used,
        remaining: quota.remaining,
        limit: dailyLimit,
      },
    },
    { status: 201 }
  );
}
