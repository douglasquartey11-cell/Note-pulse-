import type { Metadata } from "next";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { Flashcard } from "@/types/database";
import { sortStudyQueue } from "@/lib/fsrs/scheduler";
import {
  StudySession,
  type StudyCardItem,
} from "@/components/study/study-session";

export const metadata: Metadata = {
  title: "Smart Spaced Review",
};

const uuidSchema = z.string().uuid();

export default async function StudyPage({
  searchParams,
}: {
  searchParams: Promise<{ courseId?: string; mode?: string }>;
}) {
  const params = await searchParams;
  const activeCourseId =
    params.courseId && uuidSchema.safeParse(params.courseId).success
      ? params.courseId
      : null;
  const activeMode: "all" | "10min" | "weak" =
    params.mode === "10min"
      ? "10min"
      : params.mode === "weak"
        ? "weak"
        : "all";

  let courses: Array<{ id: string; title: string; dueCount: number }> = [];
  let queue: StudyCardItem[] = [];
  let totalCardCount = 0;
  let dueNowCount = 0;
  let dueTodayCount = 0;
  let upcomingCount = 0;
  let nextUpcomingDueAt: string | null = null;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const now = new Date();
      const nowIso = now.toISOString();
      const endOfTodayIso = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate(),
          23,
          59,
          59,
          999
        )
      ).toISOString();

      const [
        coursesRes,
        docsRes,
        dueRes,
        dueTodayRes,
        totalCountRes,
        nextDueRes,
      ] = await Promise.all([
        supabase
          .from("courses")
          .select("id, title")
          .eq("user_id", user.id)
          .order("title", { ascending: true }),
        supabase
          .from("documents")
          .select("id, file_name")
          .eq("user_id", user.id),
        supabase
          .from("flashcards")
          .select("*")
          .eq("user_id", user.id)
          .lte("due_at", nowIso),
        supabase
          .from("flashcards")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id)
          .lte("due_at", endOfTodayIso),
        supabase
          .from("flashcards")
          .select("id", { count: "exact", head: true })
          .eq("user_id", user.id),
        (() => {
          let q = supabase
            .from("flashcards")
            .select("due_at")
            .eq("user_id", user.id)
            .gt("due_at", nowIso)
            .order("due_at", { ascending: true })
            .limit(1);
          if (activeCourseId) q = q.eq("course_id", activeCourseId);
          return q.maybeSingle();
        })(),
      ]);

      const rawCourses =
        (coursesRes.data as Array<{ id: string; title: string }> | null) ?? [];
      const docMap = new Map(
        (
          (docsRes.data as Array<{ id: string; file_name: string }> | null) ??
          []
        ).map((d) => [d.id, d.file_name])
      );
      const courseMap = new Map(rawCourses.map((c) => [c.id, c.title]));
      const allDueCards = (dueRes.data as Flashcard[] | null) ?? [];

      const dueCountByCourse = new Map<string, number>();
      for (const card of allDueCards) {
        dueCountByCourse.set(
          card.course_id,
          (dueCountByCourse.get(card.course_id) ?? 0) + 1
        );
      }

      courses = rawCourses.map((c) => ({
        id: c.id,
        title: c.title,
        dueCount: dueCountByCourse.get(c.id) ?? 0,
      }));

      const filteredDue = activeCourseId
        ? allDueCards.filter((c) => c.course_id === activeCourseId)
        : allDueCards;

      // Apply Smart Review modes: Weak focuses on lapsed/hard/new cards; 10min caps at 15 cards
      let sorted = sortStudyQueue(filteredDue);
      if (activeMode === "weak") {
        const weakOnly = sorted.filter(
          (c) => c.lapses > 0 || c.state === 3 || c.difficulty >= 6 || c.state === 1
        );
        if (weakOnly.length > 0) {
          sorted = weakOnly;
        }
      } else if (activeMode === "10min") {
        sorted = sorted.slice(0, 15);
      }

      queue = sorted.map((card) => ({
        ...card,
        courseTitle: courseMap.get(card.course_id) ?? "Course",
        documentName: card.document_id
          ? docMap.get(card.document_id) ?? null
          : null,
      }));

      totalCardCount = totalCountRes.count ?? 0;
      dueNowCount = allDueCards.length;
      dueTodayCount = dueTodayRes.count ?? dueNowCount;
      upcomingCount = Math.max(0, totalCardCount - dueTodayCount);
      nextUpcomingDueAt = nextDueRes.data?.due_at ?? null;
    }
  }

  return (
    <StudySession
      initialQueue={queue}
      courses={courses}
      activeCourseId={activeCourseId}
      activeMode={activeMode}
      queueSummary={{
        dueNow: dueNowCount,
        dueToday: dueTodayCount,
        upcoming: upcomingCount,
      }}
      totalCardCount={totalCardCount}
      nextUpcomingDueAt={nextUpcomingDueAt}
    />
  );
}
