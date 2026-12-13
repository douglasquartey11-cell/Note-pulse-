import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import {
  DEFAULT_WEEKLY_AVAILABILITY,
  type Course,
  type WeeklyAvailabilityMinutes,
} from "@/types/database";
import {
  normalizeAvailability,
  type ScheduleCardInput,
  type ScheduleCompletionKey,
  type ScheduleCourseInput,
} from "@/lib/schedule/builder";
import { WeeklyScheduleView } from "@/components/schedule/weekly-schedule-view";

export const metadata: Metadata = {
  title: "Weekly Revision Schedule",
};

export default async function SchedulePage() {
  const now = new Date();
  const startDateIso = now.toISOString().slice(0, 10);
  const endDateIso = new Date(now.getTime() + 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);

  let availability: WeeklyAvailabilityMinutes = DEFAULT_WEEKLY_AVAILABILITY;
  let dailyNewCardLimit = 20;
  let courses: ScheduleCourseInput[] = [];
  let cards: ScheduleCardInput[] = [];
  let completions: ScheduleCompletionKey[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const [profileRes, coursesRes, cardsRes, quizzesRes, completionsRes] =
        await Promise.all([
          supabase
            .from("profiles")
            .select("weekly_availability_minutes, daily_new_card_limit")
            .eq("id", user.id)
            .maybeSingle(),
          supabase
            .from("courses")
            .select("id, title, exam_date, color")
            .eq("user_id", user.id)
            .order("exam_date", { ascending: true, nullsFirst: false }),
          supabase
            .from("flashcards")
            .select("id, course_id, state, due_at")
            .eq("user_id", user.id),
          supabase
            .from("quizzes")
            .select("course_id")
            .eq("user_id", user.id),
          supabase
            .from("schedule_completions")
            .select("course_id, scheduled_date, block_type")
            .eq("user_id", user.id)
            .gte("scheduled_date", startDateIso)
            .lte("scheduled_date", endDateIso),
        ]);

      availability = normalizeAvailability(
        profileRes.data?.weekly_availability_minutes as
          | Partial<WeeklyAvailabilityMinutes>
          | null
          | undefined
      );
      dailyNewCardLimit = profileRes.data?.daily_new_card_limit ?? 20;

      const coursesWithQuiz = new Set(
        ((quizzesRes.data ?? []) as Array<{ course_id: string }>).map(
          (q) => q.course_id
        )
      );

      courses = (
        (coursesRes.data as Array<
          Pick<Course, "id" | "title" | "exam_date" | "color">
        > | null) ?? []
      ).map((c) => ({
        id: c.id,
        title: c.title,
        examDate: c.exam_date,
        color: c.color,
        hasQuiz: coursesWithQuiz.has(c.id),
      }));

      cards = (
        (cardsRes.data as Array<{
          id: string;
          course_id: string;
          state: 0 | 1 | 2 | 3;
          due_at: string;
        }> | null) ?? []
      ).map((c) => ({
        id: c.id,
        courseId: c.course_id,
        state: c.state,
        dueAt: c.due_at,
      }));

      completions = (
        (completionsRes.data as Array<{
          course_id: string;
          scheduled_date: string;
          block_type: "review_cards" | "new_cards" | "practice_quiz";
        }> | null) ?? []
      ).map((c) => ({
        courseId: c.course_id,
        scheduledDate: c.scheduled_date,
        blockType: c.block_type,
      }));
    }
  }

  return (
    <WeeklyScheduleView
      startDateIso={startDateIso}
      initialAvailability={availability}
      initialDailyNewCardLimit={dailyNewCardLimit}
      courses={courses}
      cards={cards}
      initialCompletions={completions}
    />
  );
}
