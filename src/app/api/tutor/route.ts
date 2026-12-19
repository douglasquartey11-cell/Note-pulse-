import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDailyGenerationLimit } from "@/lib/env";
import { extractLecturePages } from "@/lib/pdf/extract";
import {
  answerStudyTutorQuestion,
  TEACHING_MODE_VALUES,
} from "@/lib/ai/tutor";
import type { TeachingMode } from "@/types/database";

export const maxDuration = 60;

const askTutorSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Enter a question about your notes.")
    .max(1500, "Question is too long."),
  courseId: z.string().uuid("Select a valid course."),
  documentId: z.string().uuid().optional().nullable(),
  teachingMode: z.enum(TEACHING_MODE_VALUES).optional().default("professor"),
  conversationId: z.string().uuid().optional().nullable(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
      })
    )
    .max(12)
    .optional()
    .default([]),
});

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    Boolean(error.message?.includes("ai_conversations")) ||
    Boolean(error.message?.includes("ai_messages"))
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
  const conversationId = url.searchParams.get("conversationId");

  if (conversationId) {
    const validId = z.string().uuid().safeParse(conversationId);
    if (!validId.success) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    const { data: messages, error } = await supabase
      .from("ai_messages")
      .select("id, role, content, citations, teaching_mode, created_at")
      .eq("user_id", user.id)
      .eq("conversation_id", validId.data)
      .order("created_at", { ascending: true })
      .limit(80);

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({ messages: [], tableMissing: true });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      messages: messages ?? [],
      tableMissing: false,
    });
  }

  const { data: conversations, error } = await supabase
    .from("ai_conversations")
    .select("id, course_id, document_id, title, teaching_mode, created_at, updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(20);

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ conversations: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    conversations: conversations ?? [],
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

  const parsed = askTutorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid question payload." },
      { status: 400 }
    );
  }

  const { question, courseId, documentId, teachingMode, conversationId, history } =
    parsed.data;

  // Verify course ownership under RLS
  const { data: course, error: courseError } = await supabase
    .from("courses")
    .select("id, title")
    .eq("id", courseId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (courseError || !course) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  // Load targeted document or up to 3 most recent uploaded/ready documents in the course
  let docsQuery = supabase
    .from("documents")
    .select("id, file_name, storage_path, status")
    .eq("course_id", course.id)
    .eq("user_id", user.id)
    .in("status", ["uploaded", "ready", "processing"]);

  if (documentId) {
    docsQuery = docsQuery.eq("id", documentId);
  } else {
    docsQuery = docsQuery.order("created_at", { ascending: false }).limit(3);
  }

  const { data: docs, error: docsError } = await docsQuery;
  if (docsError) {
    return NextResponse.json({ error: "Could not load course materials." }, { status: 500 });
  }

  if (!docs || docs.length === 0) {
    return NextResponse.json(
      {
        error:
          "Upload at least one lecture PDF or PowerPoint to this course before asking NotePulse.",
      },
      { status: 400 }
    );
  }

  // Extract pages from storage before consuming quota
  const admin = createAdminClient();
  const sources: Array<{
    documentName: string;
    pages: Array<{ pageNumber: number; text: string }>;
  }> = [];

  for (const doc of docs) {
    try {
      const { data: blob, error: dlErr } = await admin.storage
        .from("lecture-pdfs")
        .download(doc.storage_path);
      if (dlErr || !blob) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const extracted = await extractLecturePages(bytes);
      sources.push({
        documentName: doc.file_name,
        pages: extracted.pages,
      });
    } catch {
      // Skip unreadable file so other course files can still ground the answer
    }
  }

  if (sources.length === 0) {
    return NextResponse.json(
      {
        error:
          "Could not extract readable text from the selected lecture files. Try uploading a text-selectable PDF or PowerPoint.",
      },
      { status: 400 }
    );
  }

  // Enforce atomic daily AI generation quota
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

  // Generate grounded answer on the server
  let tutorOutput;
  try {
    tutorOutput = await answerStudyTutorQuestion({
      question,
      courseTitle: course.title,
      teachingMode: teachingMode as TeachingMode,
      sources,
      history,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "NotePulse could not answer right now. Please try again.",
        quota: {
          used: quota.used,
          remaining: quota.remaining,
          limit: dailyLimit,
        },
      },
      { status: 502 }
    );
  }

  const docIdByName = new Map<string, string>();
  for (const d of docs) {
    docIdByName.set(d.file_name.toLowerCase(), d.id);
  }

  const enrichedCitations = tutorOutput.result.citations.map((cit) => {
    const exactId = docIdByName.get(cit.document_name.toLowerCase());
    const fallbackDoc =
      exactId ??
      docs.find((d) =>
        d.file_name.toLowerCase().includes(cit.document_name.toLowerCase()) ||
        cit.document_name.toLowerCase().includes(d.file_name.toLowerCase())
      )?.id ??
      docs[0]?.id ??
      null;
    return {
      ...cit,
      document_id: fallbackDoc,
    };
  });

  // Best-effort persistence if migration 0006 has been applied
  let activeConversationId: string | null = conversationId ?? null;
  let persisted = false;

  try {
    if (!activeConversationId) {
      const title =
        question.length > 64 ? `${question.slice(0, 61).trim()}...` : question;
      const { data: createdConv } = await supabase
        .from("ai_conversations")
        .insert({
          user_id: user.id,
          course_id: course.id,
          document_id: documentId ?? null,
          title,
          teaching_mode: teachingMode,
        })
        .select("id")
        .single();
      if (createdConv?.id) {
        activeConversationId = createdConv.id;
      }
    } else {
      await supabase
        .from("ai_conversations")
        .update({
          teaching_mode: teachingMode,
          updated_at: new Date().toISOString(),
        })
        .eq("id", activeConversationId)
        .eq("user_id", user.id);
    }

    if (activeConversationId) {
      const { error: msgErr } = await supabase.from("ai_messages").insert([
        {
          user_id: user.id,
          conversation_id: activeConversationId,
          role: "user",
          content: question,
          citations: [],
          teaching_mode: teachingMode,
        },
        {
          user_id: user.id,
          conversation_id: activeConversationId,
          role: "assistant",
          content: tutorOutput.result.answer,
          citations: enrichedCitations,
          teaching_mode: teachingMode,
        },
      ]);
      persisted = !msgErr;
    }
  } catch {
    persisted = false;
  }

  return NextResponse.json({
    answer: tutorOutput.result.answer,
    confidence: tutorOutput.result.confidence,
    confidenceNote: tutorOutput.result.confidence_note,
    citations: enrichedCitations,
    followUpPrompts: tutorOutput.result.follow_up_prompts,
    conversationId: activeConversationId,
    persisted,
    modelUsed: tutorOutput.modelUsed,
    sourcesCount: sources.length,
    quota: {
      used: quota.used,
      remaining: quota.remaining,
      limit: dailyLimit,
    },
  });
}
