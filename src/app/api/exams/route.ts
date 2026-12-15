import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDailyGenerationLimit } from "@/lib/env";
import { extractLecturePages } from "@/lib/pdf/extract";
import { generateMockExamQuestions } from "@/lib/ai/exams";
import type {
  MockExamDifficulty,
  MockExamQuestionType,
  MockExamRecord,
  MockExamStyleSource,
} from "@/lib/exams/readiness";

export const maxDuration = 60;

const createExamSchema = z.object({
  courseId: z.string().uuid("Select a valid course."),
  documentId: z.string().uuid().optional().nullable(),
  title: z.string().trim().max(160).optional(),
  questionCount: z
    .coerce
    .number()
    .int()
    .refine((n) => [10, 20, 40, 60].includes(n), {
      message: "Choose 10, 20, 40, or 60 questions.",
    })
    .default(20),
  difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
  questionTypes: z
    .array(z.enum(["mcq", "true_false", "short_answer", "calculation"]))
    .min(1)
    .default(["mcq"]),
  timeLimitMinutes: z
    .coerce
    .number()
    .int()
    .min(5)
    .max(180)
    .default(30),
  styleSource: z
    .enum(["course_notes", "past_papers", "lecturer_style"])
    .default("course_notes"),
  lecturerStyleNotes: z.string().trim().max(2500).optional().nullable(),
  focusTopics: z.array(z.string().trim().max(120)).max(10).optional(),
});

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || Boolean(error.message?.includes("mock_exams"));
}

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("mock_exams")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ exams: [], tableMissing: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    exams: (data as MockExamRecord[] | null) ?? [],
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

  const parsed = createExamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid mock exam request." },
      { status: 400 }
    );
  }

  const {
    courseId,
    documentId,
    title,
    questionCount,
    difficulty,
    questionTypes,
    timeLimitMinutes,
    styleSource,
    lecturerStyleNotes,
    focusTopics,
  } = parsed.data;

  const { data: course } = await supabase
    .from("courses")
    .select("id, title")
    .eq("id", courseId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!course) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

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
  if (docsError || !docs || docs.length === 0) {
    return NextResponse.json(
      {
        error:
          "Upload at least one lecture PDF or PowerPoint to this course before generating a mock exam.",
      },
      { status: 400 }
    );
  }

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
      const extracted = await extractLecturePages(
        new Uint8Array(await blob.arrayBuffer())
      );
      sources.push({ documentName: doc.file_name, pages: extracted.pages });
    } catch {
      // Skip unreadable file if other files are valid
    }
  }

  if (sources.length === 0) {
    return NextResponse.json(
      { error: "Could not read text from the selected lecture files." },
      { status: 400 }
    );
  }

  // Enforce atomic daily quota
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
    generated = await generateMockExamQuestions({
      courseTitle: course.title,
      sources,
      questionCount,
      difficulty: difficulty as MockExamDifficulty,
      questionTypes: questionTypes as MockExamQuestionType[],
      styleSource: styleSource as MockExamStyleSource,
      lecturerStyleNotes,
      focusTopics,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not generate mock exam right now. Please try again.",
        quota: {
          used: quota.used,
          remaining: quota.remaining,
          limit: dailyLimit,
        },
      },
      { status: 502 }
    );
  }

  const examTitle =
    title && title.length > 0
      ? title
      : styleSource === "lecturer_style"
        ? `${course.title} — Lecturer-Style Practice Exam`
        : `${course.title} — ${difficulty[0].toUpperCase() + difficulty.slice(1)} Mock Exam`;

  const insertPayload = {
    user_id: user.id,
    course_id: course.id,
    title: examTitle,
    difficulty,
    question_types: questionTypes,
    time_limit_minutes: timeLimitMinutes,
    questions: generated.questions,
    total_questions: generated.questions.length,
    style_source: styleSource,
  };

  const { data: savedRow, error: saveError } = await supabase
    .from("mock_exams")
    .insert(insertPayload)
    .select("*")
    .single();

  const persisted = !saveError && Boolean(savedRow);
  const exam: MockExamRecord = persisted
    ? (savedRow as MockExamRecord)
    : {
        id: crypto.randomUUID(),
        ...insertPayload,
        difficulty: difficulty as MockExamDifficulty,
        style_source: styleSource as MockExamStyleSource,
        answers: null,
        score: null,
        elapsed_seconds: null,
        topic_breakdown: null,
        completed_at: null,
        created_at: new Date().toISOString(),
      };

  return NextResponse.json(
    {
      exam,
      persisted,
      modelUsed: generated.modelUsed,
      quota: {
        used: quota.used,
        remaining: quota.remaining,
        limit: dailyLimit,
      },
    },
    { status: 201 }
  );
}
