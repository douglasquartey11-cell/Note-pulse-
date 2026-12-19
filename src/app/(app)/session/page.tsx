import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { buildLearningDashboardBrief } from "@/lib/learning/engine";
import { computeStudyStreak } from "@/lib/dashboard/analytics";
import type { StudySessionRecord } from "@/types/database";
import {
  FocusSessionHub,
  type FocusMissionItem,
} from "@/components/session/focus-session-hub";

export const metadata: Metadata = {
  title: "Focus Study Session",
};

export default async function FocusSessionPage() {
  let missions: FocusMissionItem[] = [];
  let recentSessions: StudySessionRecord[] = [];
  let primaryCourseId: string | null = null;
  let defaultTargetMinutes = 25;
  let dueCount = 0;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const now = new Date();
      const [
        coursesRes,
        docsRes,
        cardsRes,
        reviewsRes,
        attemptsRes,
        sessionsRes,
      ] = await Promise.all([
        supabase
          .from("courses")
          .select("id, title, exam_date")
          .eq("user_id", user.id),
        supabase
          .from("documents")
          .select("id, course_id, file_name, status")
          .eq("user_id", user.id)
          .neq("status", "uploading"),
        supabase
          .from("flashcards")
          .select("id, course_id, document_id, state, reps, lapses, due_at, last_review_at")
          .eq("user_id", user.id),
        supabase
          .from("review_logs")
          .select("course_id, rating, reviewed_at")
          .eq("user_id", user.id)
          .limit(400),
        supabase
          .from("quiz_attempts")
          .select("course_id, score, total_questions, completed_at")
          .eq("user_id", user.id)
          .limit(100),
        supabase
          .from("study_sessions")
          .select("*")
          .eq("user_id", user.id)
          .order("completed_at", { ascending: false })
          .limit(10),
      ]);

      const courses =
        (coursesRes.data as Array<{
          id: string;
          title: string;
          exam_date: string | null;
        }> | null) ?? [];
      const documents =
        (docsRes.data as Array<{
          id: string;
          course_id: string;
          file_name: string;
        }> | null) ?? [];
      const flashcards =
        (cardsRes.data as Array<{
          id: string;
          course_id: string;
          document_id: string | null;
          state: 0 | 1 | 2 | 3;
          reps: number;
          lapses: number;
          due_at: string;
          last_review_at: string | null;
        }> | null) ?? [];
      const reviewLogs =
        (reviewsRes.data as Array<{
          course_id: string;
          rating: 1 | 2 | 3 | 4;
          reviewed_at: string;
        }> | null) ?? [];
      const quizAttempts =
        (attemptsRes.data as Array<{
          course_id: string;
          score: number;
          total_questions: number;
          completed_at: string;
        }> | null) ?? [];

      if (!sessionsRes.error && sessionsRes.data) {
        recentSessions = sessionsRes.data as StudySessionRecord[];
      }

      const streak = computeStudyStreak(
        [
          ...reviewLogs.map((r) => r.reviewed_at),
          ...quizAttempts.map((a) => a.completed_at),
        ],
        now
      );

      const brief = buildLearningDashboardBrief({
        courses,
        documents,
        flashcards,
        reviewLogs,
        quizAttempts,
        studyStreak: streak,
        now,
      });

      dueCount = brief.reviewQueue.dueNowCount;
      primaryCourseId = brief.priorityTopic?.courseId ?? courses[0]?.id ?? null;

      missions = [
        {
          id: "review-cards",
          label:
            dueCount > 0
              ? `Review ${Math.min(dueCount, 15)} due flashcards`
              : "Review 10 flashcards in Smart Spaced Review",
          href: "/study?mode=10min",
          completed: false,
        },
        {
          id: "learn-priority",
          label: brief.priorityTopic
            ? `Learn ${brief.priorityTopic.topicTitle}`
            : "Complete 1 guided Learn This Topic lesson",
          href: brief.priorityTopic?.learnHref ?? "/learn",
          completed: false,
        },
        {
          id: "mixed-questions",
          label: "Complete 5 interleaved practice questions",
          href: "/quizzes",
          completed: false,
        },
        {
          id: "fix-weak",
          label: "Fix weak concepts or mistakes with Socratic Tutor",
          href: primaryCourseId
            ? `/tutor?courseId=${encodeURIComponent(primaryCourseId)}`
            : "/tutor",
          completed: false,
        },
      ];

      defaultTargetMinutes = dueCount >= 20 ? 35 : 25;
    }
  }

  return (
    <FocusSessionHub
      initialMissions={missions}
      initialRecentSessions={recentSessions}
      primaryCourseId={primaryCourseId}
      defaultTargetMinutes={defaultTargetMinutes}
      dueCount={dueCount}
    />
  );
}
