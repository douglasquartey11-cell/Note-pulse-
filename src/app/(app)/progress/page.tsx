import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { computeStudyStreak } from "@/lib/dashboard/analytics";
import {
  computeExamReadiness,
  type CourseExamReadiness,
  type MockExamRecord,
} from "@/lib/exams/readiness";
import {
  buildStudyActivityHeatmap,
  computeOverallMasteryPct,
  computeWeeklyImprovementDelta,
  evaluateMilestoneAchievements,
  type MilestoneAchievement,
  type StudyHeatmapDay,
  type WeeklyImprovementDelta,
} from "@/lib/progress/analytics";
import { ProgressHub } from "@/components/progress/progress-hub";

export const metadata: Metadata = {
  title: "My Progress",
};

export default async function ProgressPage() {
  let displayName = "Student";
  let overallMasteryPct = 0;
  let masteredCards = 0;
  let totalCards = 0;
  let totalReviews = 0;
  let quizAccuracyPct: number | null = null;
  let studyHours = 0;
  let currentStreak = 0;
  let activeDaysCount = 0;
  let heatmapDays: StudyHeatmapDay[] = [];
  let courseReadiness: CourseExamReadiness[] = [];
  let achievements: MilestoneAchievement[] = [];
  let improvementDelta: WeeklyImprovementDelta = {
    thisWeekRecallPct: null,
    lastWeekRecallPct: null,
    recallDeltaPct: null,
    thisWeekQuizPct: null,
    lastWeekQuizPct: null,
    quizDeltaPct: null,
    headline: "Keep building your baseline.",
    subtext:
      "Complete spaced reviews and quizzes across two weeks to unlock week-over-week improvement trends.",
  };

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const now = new Date();
      const ninetyOneDaysAgoIso = new Date(
        now.getTime() - 92 * 86_400_000
      ).toISOString();

      const [
        profileRes,
        coursesRes,
        docsRes,
        cardsRes,
        recentReviewsRes,
        totalReviewsRes,
        attemptsRes,
        mockExamsRes,
        savedAchRes,
      ] = await Promise.all([
        supabase
          .from("profiles")
          .select("full_name, daily_study_minutes")
          .eq("id", user.id)
          .maybeSingle(),
        supabase
          .from("courses")
          .select("id, title, exam_date")
          .eq("user_id", user.id)
          .order("title", { ascending: true }),
        supabase
          .from("documents")
          .select("id, course_id, file_name, status")
          .eq("user_id", user.id)
          .in("status", ["uploaded", "ready", "processing"]),
        supabase
          .from("flashcards")
          .select("course_id, document_id, state, reps, lapses, stability, due_at")
          .eq("user_id", user.id),
        supabase
          .from("review_logs")
          .select("rating, reviewed_at")
          .eq("user_id", user.id)
          .gte("reviewed_at", ninetyOneDaysAgoIso)
          .limit(5000),
        supabase
          .from("review_logs")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id),
        supabase
          .from("quiz_attempts")
          .select("course_id, score, total_questions, completed_at")
          .eq("user_id", user.id)
          .order("completed_at", { ascending: false })
          .limit(200),
        supabase
          .from("mock_exams")
          .select("id, course_id, score, total_questions, elapsed_seconds, completed_at")
          .eq("user_id", user.id)
          .limit(50),
        supabase
          .from("user_achievements")
          .select("achievement_key, unlocked_at")
          .eq("user_id", user.id),
      ]);

      displayName =
        (profileRes.data as { full_name?: string | null } | null)?.full_name?.trim() ||
        user.email?.split("@")[0] ||
        "Student";

      const dailyStudyMinutes =
        !profileRes.error &&
        profileRes.data &&
        typeof (profileRes.data as { daily_study_minutes?: number })
          .daily_study_minutes === "number"
          ? (profileRes.data as { daily_study_minutes: number })
              .daily_study_minutes
          : 60;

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
      const cards =
        (cardsRes.data as Array<{
          course_id: string;
          document_id: string | null;
          state: number;
          reps: number;
          lapses: number;
          stability: number;
          due_at: string;
        }> | null) ?? [];
      const recentReviews =
        (recentReviewsRes.data as Array<{
          rating: 1 | 2 | 3 | 4;
          reviewed_at: string;
        }> | null) ?? [];
      const attempts =
        (attemptsRes.data as Array<{
          course_id: string;
          score: number;
          total_questions: number;
          completed_at: string;
        }> | null) ?? [];
      const mockExams = !mockExamsRes.error
        ? ((mockExamsRes.data as Array<
            Pick<
              MockExamRecord,
              | "id"
              | "course_id"
              | "score"
              | "total_questions"
              | "elapsed_seconds"
              | "completed_at"
            >
          > | null) ?? [])
        : [];

      totalCards = cards.length;
      masteredCards = cards.filter(
        (c) => c.state === 2 && c.reps >= 2 && c.lapses <= 2
      ).length;
      totalReviews = totalReviewsRes.count ?? recentReviews.length;

      const totalQuizQ = attempts.reduce((s, a) => s + a.total_questions, 0);
      const totalQuizCorrect = attempts.reduce((s, a) => s + a.score, 0);
      quizAccuracyPct =
        totalQuizQ > 0 ? Math.round((totalQuizCorrect / totalQuizQ) * 100) : null;

      const bestQuizAccuracyPct = attempts.reduce<number | null>((best, a) => {
        if (a.total_questions < 5) return best;
        const pct = Math.round((a.score / a.total_questions) * 100);
        return best === null ? pct : Math.max(best, pct);
      }, null);

      const allActivityTimestamps = [
        ...recentReviews.map((r) => r.reviewed_at),
        ...attempts.map((a) => a.completed_at),
        ...mockExams
          .map((m) => m.completed_at)
          .filter((d): d is string => Boolean(d)),
      ];
      currentStreak = computeStudyStreak(allActivityTimestamps, now);

      const heatmap = buildStudyActivityHeatmap({
        reviewLogs: recentReviews,
        quizAttempts: attempts,
        mockExams,
        days: 91,
        now,
      });
      heatmapDays = heatmap.days;
      activeDaysCount = heatmap.activeDaysCount;
      studyHours = Math.round((heatmap.totalEstimatedMinutes / 60) * 10) / 10;

      courseReadiness = courses.map((course) =>
        computeExamReadiness({
          courseId: course.id,
          courseTitle: course.title,
          examDate: course.exam_date,
          availableDailyMinutes: dailyStudyMinutes,
          documents: documents.filter((d) => d.course_id === course.id),
          flashcards: cards.filter((c) => c.course_id === course.id),
          quizAttempts: attempts.filter((a) => a.course_id === course.id),
          mockExams: mockExams.filter((m) => m.course_id === course.id),
          now,
        })
      );

      overallMasteryPct = computeOverallMasteryPct(courseReadiness);
      improvementDelta = computeWeeklyImprovementDelta({
        reviewLogs: recentReviews,
        quizAttempts: attempts,
        now,
      });

      const hasCompletedCourse = courses.some((course) => {
        const courseCards = cards.filter((c) => c.course_id === course.id);
        if (courseCards.length < 10) return false;
        return courseCards.every(
          (c) => c.state === 2 && c.reps >= 2 && c.lapses <= 2
        );
      });

      const unlockedTimestamps: Record<string, string> = {};
      if (!savedAchRes.error && savedAchRes.data) {
        for (const row of savedAchRes.data as Array<{
          achievement_key: string;
          unlocked_at: string;
        }>) {
          unlockedTimestamps[row.achievement_key] = row.unlocked_at;
        }
      }

      const bestCourseReadinessPct = courseReadiness.reduce(
        (best, r) => Math.max(best, r.readinessPct),
        0
      );
      const completedMockExams = mockExams.filter((m) =>
        Boolean(m.completed_at)
      ).length;

      achievements = evaluateMilestoneAchievements({
        totalReviews,
        masteredCards,
        currentStreak,
        completedMockExams,
        bestQuizAccuracyPct,
        bestCourseReadinessPct,
        hasCompletedCourse,
        unlockedTimestamps,
      });

      // Best-effort sync newly unlocked milestones into user_achievements if 0006 is applied
      if (!savedAchRes.error) {
        const newlyUnlocked = achievements.filter(
          (a) => a.unlocked && !unlockedTimestamps[a.key]
        );
        if (newlyUnlocked.length > 0) {
          try {
            await supabase.from("user_achievements").upsert(
              newlyUnlocked.map((a) => ({
                user_id: user.id,
                achievement_key: a.key,
              })),
              { onConflict: "user_id,achievement_key" }
            );
          } catch {
            // Non-blocking milestone persistence
          }
        }
      }
    }
  }

  return (
    <ProgressHub
      displayName={displayName}
      overallMasteryPct={overallMasteryPct}
      masteredCards={masteredCards}
      totalCards={totalCards}
      totalReviews={totalReviews}
      quizAccuracyPct={quizAccuracyPct}
      studyHours={studyHours}
      currentStreak={currentStreak}
      activeDaysCount={activeDaysCount}
      heatmapDays={heatmapDays}
      courseReadiness={courseReadiness}
      achievements={achievements}
      improvementDelta={improvementDelta}
    />
  );
}
