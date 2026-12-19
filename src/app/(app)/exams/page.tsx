import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit, isSupabaseConfigured } from "@/lib/env";
import {
  computeExamReadiness,
  type CourseExamReadiness,
  type MockExamRecord,
} from "@/lib/exams/readiness";
import type { StudyArtifactRecord } from "@/lib/tutor/modes";
import {
  ExamModeHub,
  type ExamCourseOption,
  type ExamDocumentOption,
} from "@/components/exams/exam-mode-hub";

export const metadata: Metadata = {
  title: "Exam Mode",
};

interface ExamsPageProps {
  searchParams: Promise<{ courseId?: string; tab?: string }>;
}

export default async function ExamsPage({ searchParams }: ExamsPageProps) {
  const params = await searchParams;
  const dailyLimit = getDailyGenerationLimit();

  let courses: ExamCourseOption[] = [];
  let documents: ExamDocumentOption[] = [];
  let readinessList: CourseExamReadiness[] = [];
  let mockExams: MockExamRecord[] = [];
  let pastPaperAnalyses: StudyArtifactRecord[] = [];
  let usedToday = 0;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const todayUtc = new Date().toISOString().slice(0, 10);

      const [
        coursesRes,
        docsRes,
        cardsRes,
        attemptsRes,
        examsRes,
        analysesRes,
        quotaRes,
        profileRes,
      ] = await Promise.all([
        supabase
          .from("courses")
          .select("id, title, exam_date")
          .eq("user_id", user.id)
          .order("title", { ascending: true }),
        supabase
          .from("documents")
          .select("id, course_id, file_name, page_count, status")
          .eq("user_id", user.id)
          .in("status", ["uploaded", "ready", "processing"])
          .order("created_at", { ascending: false }),
        supabase
          .from("flashcards")
          .select("course_id, document_id, state, reps, lapses, stability, due_at")
          .eq("user_id", user.id),
        supabase
          .from("quiz_attempts")
          .select("course_id, score, total_questions")
          .eq("user_id", user.id),
        supabase
          .from("mock_exams")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(25),
        supabase
          .from("study_artifacts")
          .select("*")
          .eq("user_id", user.id)
          .eq("artifact_type", "past_paper_analysis")
          .order("created_at", { ascending: false })
          .limit(20),
        supabase
          .from("daily_usage")
          .select("generation_count")
          .eq("user_id", user.id)
          .eq("usage_date", todayUtc)
          .maybeSingle(),
        supabase
          .from("profiles")
          .select("daily_study_minutes")
          .eq("id", user.id)
          .maybeSingle(),
      ]);

      courses = (coursesRes.data as ExamCourseOption[] | null) ?? [];
      documents = (docsRes.data as ExamDocumentOption[] | null) ?? [];

      const allCards =
        (cardsRes.data as Array<{
          course_id: string;
          document_id: string | null;
          state: number;
          reps: number;
          lapses: number;
          stability: number;
          due_at: string;
        }> | null) ?? [];

      const allAttempts =
        (attemptsRes.data as Array<{
          course_id: string;
          score: number;
          total_questions: number;
        }> | null) ?? [];

      if (!examsRes.error && examsRes.data) {
        mockExams = examsRes.data as MockExamRecord[];
      }

      if (!analysesRes.error && analysesRes.data) {
        pastPaperAnalyses = analysesRes.data as StudyArtifactRecord[];
      }

      usedToday = quotaRes.data?.generation_count ?? 0;
      const dailyStudyMinutes =
        !profileRes.error &&
        profileRes.data &&
        typeof (profileRes.data as { daily_study_minutes?: number })
          .daily_study_minutes === "number"
          ? (profileRes.data as { daily_study_minutes: number })
              .daily_study_minutes
          : 60;

      readinessList = courses.map((course) =>
        computeExamReadiness({
          courseId: course.id,
          courseTitle: course.title,
          examDate: course.exam_date,
          availableDailyMinutes: dailyStudyMinutes,
          documents: documents.filter((d) => d.course_id === course.id),
          flashcards: allCards.filter((c) => c.course_id === course.id),
          quizAttempts: allAttempts.filter((a) => a.course_id === course.id),
          mockExams: mockExams.filter((m) => m.course_id === course.id),
        })
      );
    }
  }

  const initialTab =
    params.tab === "mock"
      ? "mock"
      : params.tab === "past-papers"
        ? "past-papers"
        : "readiness";

  return (
    <ExamModeHub
      courses={courses}
      documents={documents}
      readinessList={readinessList}
      initialMockExams={mockExams}
      initialAnalyses={pastPaperAnalyses}
      initialCourseId={params.courseId ?? null}
      initialTab={initialTab}
      initialQuota={{
        used: usedToday,
        remaining: Math.max(0, dailyLimit - usedToday),
        limit: dailyLimit,
      }}
    />
  );
}
