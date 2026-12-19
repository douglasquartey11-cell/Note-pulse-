import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { QuizAttempt, QuizQuestion } from "@/types/database";
import { QuizRunner } from "@/components/quizzes/quiz-runner";

export const metadata: Metadata = {
  title: "Practice Quiz",
};

const uuidSchema = z.string().uuid();

export default async function QuizDetailPage({
  params,
}: {
  params: Promise<{ quizId: string }>;
}) {
  const { quizId } = await params;

  if (!uuidSchema.safeParse(quizId).success) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    notFound();
  }

  const [{ data: quiz }, { data: questions }, { data: attempts }] =
    await Promise.all([
      supabase
        .from("quizzes")
        .select("*")
        .eq("id", quizId)
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("quiz_questions")
        .select("*")
        .eq("quiz_id", quizId)
        .eq("user_id", user.id)
        .order("position", { ascending: true }),
      supabase
        .from("quiz_attempts")
        .select("*")
        .eq("quiz_id", quizId)
        .eq("user_id", user.id)
        .order("completed_at", { ascending: false })
        .limit(20),
    ]);

  if (!quiz || !questions || questions.length === 0) {
    notFound();
  }

  const [{ data: course }, { data: doc }] = await Promise.all([
    supabase
      .from("courses")
      .select("title")
      .eq("id", quiz.course_id)
      .eq("user_id", user.id)
      .maybeSingle(),
    quiz.document_id
      ? supabase
          .from("documents")
          .select("file_name")
          .eq("id", quiz.document_id)
          .eq("user_id", user.id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return (
    <QuizRunner
      quizId={quiz.id}
      courseId={quiz.course_id}
      documentId={quiz.document_id}
      title={quiz.title}
      courseTitle={course?.title ?? "Course"}
      documentName={doc?.file_name ?? null}
      questions={questions as QuizQuestion[]}
      initialAttempts={(attempts as QuizAttempt[] | null) ?? []}
    />
  );
}
