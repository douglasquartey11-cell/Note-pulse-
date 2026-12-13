import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { QuizQuestion } from "@/types/database";
import {
  gradeQuizSubmission,
  submitQuizAttemptSchema,
} from "@/lib/quizzes/scoring";

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  context: { params: Promise<{ quizId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { quizId } = await context.params;
  if (!uuidSchema.safeParse(quizId).success) {
    return NextResponse.json({ error: "Invalid quiz ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = submitQuizAttemptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid quiz answers." },
      { status: 400 }
    );
  }

  const [{ data: quiz }, { data: questions }] = await Promise.all([
    supabase
      .from("quizzes")
      .select("id, course_id, title")
      .eq("id", quizId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("quiz_questions")
      .select("*")
      .eq("quiz_id", quizId)
      .eq("user_id", user.id)
      .order("position", { ascending: true }),
  ]);

  if (!quiz || !questions || questions.length === 0) {
    return NextResponse.json({ error: "Quiz not found." }, { status: 404 });
  }

  const typedQuestions = questions as QuizQuestion[];
  const graded = gradeQuizSubmission(typedQuestions, parsed.data.answers);

  const { data: attempt, error: insertError } = await supabase
    .from("quiz_attempts")
    .insert({
      user_id: user.id,
      quiz_id: quiz.id,
      course_id: quiz.course_id,
      answers: graded.gradedAnswers,
      score: graded.score,
      total_questions: graded.totalQuestions,
    })
    .select("*")
    .single();

  if (insertError || !attempt) {
    return NextResponse.json(
      { error: "Failed to save quiz score." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    attempt,
    score: graded.score,
    totalQuestions: graded.totalQuestions,
    percentage: graded.percentage,
    gradedAnswers: graded.gradedAnswers,
  });
}
