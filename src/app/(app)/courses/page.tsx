import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { Course } from "@/types/database";
import {
  CoursesGrid,
  type CourseWithCounts,
} from "@/components/courses/courses-grid";

export const metadata: Metadata = {
  title: "Courses",
};

export default async function CoursesPage() {
  let coursesWithCounts: CourseWithCounts[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const [coursesRes, docsRes, cardsRes] = await Promise.all([
        supabase
          .from("courses")
          .select("*")
          .eq("user_id", user.id)
          .order("exam_date", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: false }),
        supabase
          .from("documents")
          .select("course_id")
          .eq("user_id", user.id)
          .neq("status", "uploading"),
        supabase
          .from("flashcards")
          .select("course_id")
          .eq("user_id", user.id),
      ]);

      const docCountByCourse = new Map<string, number>();
      for (const row of docsRes.data ?? []) {
        docCountByCourse.set(
          row.course_id,
          (docCountByCourse.get(row.course_id) ?? 0) + 1
        );
      }

      const cardCountByCourse = new Map<string, number>();
      for (const row of cardsRes.data ?? []) {
        cardCountByCourse.set(
          row.course_id,
          (cardCountByCourse.get(row.course_id) ?? 0) + 1
        );
      }

      coursesWithCounts = ((coursesRes.data as Course[] | null) ?? []).map(
        (course) => ({
          ...course,
          documentCount: docCountByCourse.get(course.id) ?? 0,
          cardCount: cardCountByCourse.get(course.id) ?? 0,
        })
      );
    }
  }

  return <CoursesGrid courses={coursesWithCounts} />;
}
