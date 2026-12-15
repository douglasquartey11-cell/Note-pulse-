import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  gradeMockExam,
  type MockExamQuestion,
  type MockExamRecord,
} from "@/lib/exams/readiness";

const submitExamSchema = z.object({
  submissions: z.record(
    z.string(),
    z.object({
      selectedIndex: z.number().int().min(0).max(5).nullable().optional(),
      textAnswer: z.string().max(1500).nullable().optional(),
    })
  ),
  elapsedSeconds: z.coerce.number().int().min(0).max(36_000).default(0),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { examId } = await context.params;
  if (!z.string().uuid().safeParse(examId).success) {
    return NextResponse.json({ error: "Invalid exam ID." }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("mock_exams")
    .select("*")
    .eq("id", examId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json({ error: "Mock exam not found." }, { status: 404 });
  }

  return NextResponse.json({ exam: data as MockExamRecord });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { examId } = await context.params;
  if (!z.string().uuid().safeParse(examId).success) {
    return NextResponse.json({ error: "Invalid exam ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = submitExamSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid submission." },
      { status: 400 }
    );
  }

  const { data: exam, error: fetchError } = await supabase
    .from("mock_exams")
    .select("*")
    .eq("id", examId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError || !exam) {
    return NextResponse.json({ error: "Mock exam not found." }, { status: 404 });
  }

  const questions = (exam.questions as MockExamQuestion[] | null) ?? [];
  const graded = gradeMockExam(questions, parsed.data.submissions);
  const completedAt = new Date().toISOString();

  const { error: updateError } = await supabase
    .from("mock_exams")
    .update({
      answers: graded.answers,
      score: graded.score,
      elapsed_seconds: parsed.data.elapsedSeconds,
      topic_breakdown: graded.topicBreakdown,
      completed_at: completedAt,
    })
    .eq("id", examId)
    .eq("user_id", user.id);

  if (updateError) {
    return NextResponse.json(
      { error: "Could not save exam results." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ...graded,
    elapsedSeconds: parsed.data.elapsedSeconds,
    completedAt,
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ examId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { examId } = await context.params;
  if (!z.string().uuid().safeParse(examId).success) {
    return NextResponse.json({ error: "Invalid exam ID." }, { status: 400 });
  }

  const { error } = await supabase
    .from("mock_exams")
    .delete()
    .eq("id", examId)
    .eq("user_id", user.id);

  if (error && error.code !== "42P01") {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
