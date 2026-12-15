import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { MockExamRecord } from "@/lib/exams/readiness";
import { MockExamRunner } from "@/components/exams/mock-exam-runner";

export const metadata: Metadata = {
  title: "Timed Mock Exam",
};

export default async function MockExamDetailPage({
  params,
}: {
  params: Promise<{ examId: string }>;
}) {
  const { examId } = await params;
  if (!z.string().uuid().safeParse(examId).success) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    notFound();
  }

  const { data: exam } = await supabase
    .from("mock_exams")
    .select("*")
    .eq("id", examId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!exam) {
    notFound();
  }

  const { data: course } = await supabase
    .from("courses")
    .select("title")
    .eq("id", exam.course_id)
    .eq("user_id", user.id)
    .maybeSingle();

  return (
    <MockExamRunner
      exam={exam as MockExamRecord}
      courseTitle={course?.title ?? "Course"}
    />
  );
}
