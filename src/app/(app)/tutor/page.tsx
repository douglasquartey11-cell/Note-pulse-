import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit, isSupabaseConfigured } from "@/lib/env";
import type { TeachingMode } from "@/types/database";
import type { TutorConversationRecord } from "@/lib/tutor/modes";
import {
  StudyTutorHub,
  type TutorCourseOption,
  type TutorDocumentOption,
} from "@/components/tutor/study-tutor-hub";

export const metadata: Metadata = {
  title: "Ask NotePulse",
};

interface TutorPageProps {
  searchParams: Promise<{
    courseId?: string;
    documentId?: string;
    prompt?: string;
  }>;
}

export default async function TutorPage({ searchParams }: TutorPageProps) {
  const params = await searchParams;
  const dailyLimit = getDailyGenerationLimit();

  let courses: TutorCourseOption[] = [];
  let documents: TutorDocumentOption[] = [];
  let conversations: TutorConversationRecord[] = [];
  let preferredMode: TeachingMode = "professor";
  let usedToday = 0;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const todayUtc = new Date().toISOString().slice(0, 10);

      const [coursesRes, docsRes, convRes, quotaRes, profileRes] =
        await Promise.all([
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
            .from("ai_conversations")
            .select("id, course_id, document_id, title, teaching_mode, created_at, updated_at")
            .eq("user_id", user.id)
            .order("updated_at", { ascending: false })
            .limit(15),
          supabase
            .from("daily_usage")
            .select("generation_count")
            .eq("user_id", user.id)
            .eq("usage_date", todayUtc)
            .maybeSingle(),
          supabase
            .from("profiles")
            .select("preferred_teaching_mode")
            .eq("id", user.id)
            .maybeSingle(),
        ]);

      courses =
        (coursesRes.data as TutorCourseOption[] | null) ?? [];

      documents =
        (docsRes.data as TutorDocumentOption[] | null) ?? [];

      if (!convRes.error && convRes.data) {
        conversations = convRes.data as TutorConversationRecord[];
      }

      if (
        !profileRes.error &&
        profileRes.data &&
        typeof (profileRes.data as { preferred_teaching_mode?: string })
          .preferred_teaching_mode === "string"
      ) {
        const mode = (profileRes.data as { preferred_teaching_mode: string })
          .preferred_teaching_mode;
        if (
          mode === "professor" ||
          mode === "beginner" ||
          mode === "exam" ||
          mode === "buddy" ||
          mode === "socratic"
        ) {
          preferredMode = mode;
        }
      }

      usedToday = quotaRes.data?.generation_count ?? 0;
    }
  }

  return (
    <StudyTutorHub
      courses={courses}
      documents={documents}
      initialConversations={conversations}
      initialCourseId={params.courseId ?? null}
      initialDocumentId={params.documentId ?? null}
      initialPrompt={params.prompt ?? ""}
      initialTeachingMode={preferredMode}
      initialQuota={{
        used: usedToday,
        remaining: Math.max(0, dailyLimit - usedToday),
        limit: dailyLimit,
      }}
    />
  );
}
