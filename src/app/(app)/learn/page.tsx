import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit, isSupabaseConfigured } from "@/lib/env";
import {
  LearnTopicHub,
  type LearnCourseOption,
  type LearnDocumentOption,
} from "@/components/learn/learn-topic-hub";

export const metadata: Metadata = {
  title: "Learn This Topic",
};

interface LearnPageProps {
  searchParams: Promise<{
    courseId?: string;
    documentId?: string;
    topic?: string;
  }>;
}

export default async function LearnPage({ searchParams }: LearnPageProps) {
  const params = await searchParams;
  const dailyLimit = getDailyGenerationLimit();

  let courses: LearnCourseOption[] = [];
  let documents: LearnDocumentOption[] = [];
  let usedToday = 0;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const todayUtc = new Date().toISOString().slice(0, 10);
      const [coursesRes, docsRes, quotaRes] = await Promise.all([
        supabase
          .from("courses")
          .select("id, title")
          .eq("user_id", user.id)
          .order("title", { ascending: true }),
        supabase
          .from("documents")
          .select("id, course_id, file_name, page_count, status")
          .eq("user_id", user.id)
          .in("status", ["uploaded", "ready", "processing"])
          .order("created_at", { ascending: false }),
        supabase
          .from("daily_usage")
          .select("generation_count")
          .eq("user_id", user.id)
          .eq("usage_date", todayUtc)
          .maybeSingle(),
      ]);

      courses = (coursesRes.data as LearnCourseOption[] | null) ?? [];
      documents = (docsRes.data as LearnDocumentOption[] | null) ?? [];
      usedToday = quotaRes.data?.generation_count ?? 0;
    }
  }

  return (
    <LearnTopicHub
      courses={courses}
      documents={documents}
      initialCourseId={params.courseId ?? null}
      initialDocumentId={params.documentId ?? null}
      initialTopic={params.topic ?? ""}
      initialQuota={{
        used: usedToday,
        remaining: Math.max(0, dailyLimit - usedToday),
        limit: dailyLimit,
      }}
    />
  );
}
