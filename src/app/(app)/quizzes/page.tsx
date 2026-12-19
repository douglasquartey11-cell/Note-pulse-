import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit, isSupabaseConfigured } from "@/lib/env";
import type { GenerationJob, Quiz, QuizAttempt } from "@/types/database";
import {
  QuizzesHub,
  type QuizDocumentOption,
  type QuizSummaryItem,
} from "@/components/quizzes/quizzes-hub";
import { InterleavedPracticePanel } from "@/components/quizzes/interleaved-practice-panel";

export const metadata: Metadata = {
  title: "Quizzes",
};

export default async function QuizzesPage() {
  const dailyLimit = getDailyGenerationLimit();
  let courses: Array<{ id: string; title: string }> = [];
  let documents: QuizDocumentOption[] = [];
  let quizzes: QuizSummaryItem[] = [];
  let jobs: GenerationJob[] = [];
  let used = 0;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const todayUtc = new Date().toISOString().slice(0, 10);

      const [coursesRes, docsRes, quizzesRes, attemptsRes, jobsRes, usageRes] =
        await Promise.all([
          supabase
            .from("courses")
            .select("id, title")
            .eq("user_id", user.id)
            .order("title", { ascending: true }),
          supabase
            .from("documents")
            .select("id, course_id, file_name, page_count")
            .eq("user_id", user.id)
            .neq("status", "uploading")
            .order("created_at", { ascending: false }),
          supabase
            .from("quizzes")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false }),
          supabase
            .from("quiz_attempts")
            .select("quiz_id, score, total_questions, completed_at")
            .eq("user_id", user.id)
            .order("completed_at", { ascending: false }),
          supabase
            .from("generation_jobs")
            .select("*")
            .eq("user_id", user.id)
            .eq("job_type", "quiz")
            .order("created_at", { ascending: false })
            .limit(15),
          supabase
            .from("daily_usage")
            .select("generation_count")
            .eq("user_id", user.id)
            .eq("usage_date", todayUtc)
            .maybeSingle(),
        ]);

      courses =
        (coursesRes.data as Array<{ id: string; title: string }> | null) ?? [];
      const courseMap = new Map(courses.map((c) => [c.id, c.title]));

      const rawDocs =
        (docsRes.data as Array<{
          id: string;
          course_id: string;
          file_name: string;
          page_count: number | null;
        }> | null) ?? [];

      const docMap = new Map(rawDocs.map((d) => [d.id, d.file_name]));
      documents = rawDocs.map((d) => ({
        ...d,
        courseTitle: courseMap.get(d.course_id) ?? "Course",
      }));

      const attemptsByQuiz = new Map<
        string,
        Array<Pick<QuizAttempt, "score" | "total_questions" | "completed_at">>
      >();
      for (const a of (attemptsRes.data ?? []) as Array<
        Pick<
          QuizAttempt,
          "quiz_id" | "score" | "total_questions" | "completed_at"
        >
      >) {
        const list = attemptsByQuiz.get(a.quiz_id) ?? [];
        list.push(a);
        attemptsByQuiz.set(a.quiz_id, list);
      }

      quizzes = ((quizzesRes.data as Quiz[] | null) ?? []).map((quiz) => {
        const list = attemptsByQuiz.get(quiz.id) ?? [];
        const percentages = list.map((a) =>
          a.total_questions > 0
            ? Math.round((a.score / a.total_questions) * 100)
            : 0
        );

        return {
          id: quiz.id,
          course_id: quiz.course_id,
          courseTitle: courseMap.get(quiz.course_id) ?? "Course",
          documentName: quiz.document_id
            ? docMap.get(quiz.document_id) ?? null
            : null,
          title: quiz.title,
          question_count: quiz.question_count,
          created_at: quiz.created_at,
          attemptCount: list.length,
          bestPercentage:
            percentages.length > 0 ? Math.max(...percentages) : null,
          latestPercentage: percentages.length > 0 ? percentages[0] : null,
        };
      });

      jobs = (jobsRes.data as GenerationJob[] | null) ?? [];
      used = usageRes.data?.generation_count ?? 0;
    }
  }

  return (
    <div className="space-y-5">
      <InterleavedPracticePanel courses={courses} />
      <QuizzesHub
        initialQuizzes={quizzes}
        courses={courses}
        documents={documents}
        initialJobs={jobs}
        initialQuota={{
          used,
          remaining: Math.max(dailyLimit - used, 0),
          limit: dailyLimit,
        }}
      />
    </div>
  );
}
