import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import {
  getAiProvider,
  getAnthropicModel,
  getDailyGenerationLimit,
  getGeminiSummaryModel,
  isSupabaseConfigured,
} from "@/lib/env";
import type { DocumentSummaryRecord } from "@/types/database";
import {
  SummarizerHub,
  type SummarizerDocumentOption,
} from "@/components/summaries/summarizer-hub";

export const metadata: Metadata = {
  title: "Summarize",
};

export default async function SummarizePage() {
  const dailyLimit = getDailyGenerationLimit();
  const provider = getAiProvider();
  const activeModelLabel =
    provider === "gemini"
      ? `${getGeminiSummaryModel()} · High`
      : getAnthropicModel();

  let summaries: DocumentSummaryRecord[] = [];
  let documents: SummarizerDocumentOption[] = [];
  let usedToday = 0;
  let tableMissing = false;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const todayUtc = new Date().toISOString().slice(0, 10);

      const [coursesRes, docsRes, summariesRes, quotaRes] = await Promise.all([
        supabase
          .from("courses")
          .select("id, title")
          .eq("user_id", user.id)
          .order("title", { ascending: true }),
        supabase
          .from("documents")
          .select("id, course_id, file_name, page_count, status")
          .eq("user_id", user.id)
          .neq("status", "uploading")
          .order("created_at", { ascending: false }),
        supabase
          .from("document_summaries")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(30),
        supabase
          .from("daily_generation_usage")
          .select("count")
          .eq("user_id", user.id)
          .eq("usage_date", todayUtc)
          .maybeSingle(),
      ]);

      const courses =
        (coursesRes.data as Array<{ id: string; title: string }> | null) ?? [];
      const courseMap = new Map(courses.map((c) => [c.id, c.title]));

      documents = (
        (docsRes.data as Array<{
          id: string;
          course_id: string;
          file_name: string;
          page_count: number | null;
        }> | null) ?? []
      ).map((d) => ({
        id: d.id,
        course_id: d.course_id,
        courseTitle: courseMap.get(d.course_id) ?? "Course",
        file_name: d.file_name,
        page_count: d.page_count,
      }));

      if (summariesRes.error) {
        if (
          summariesRes.error.code === "42P01" ||
          summariesRes.error.message.includes("document_summaries")
        ) {
          tableMissing = true;
        }
      } else {
        summaries =
          (summariesRes.data as DocumentSummaryRecord[] | null) ?? [];
      }

      usedToday = quotaRes.data?.count ?? 0;
    }
  }

  return (
    <SummarizerHub
      initialSummaries={summaries}
      documents={documents}
      initialQuota={{
        used: usedToday,
        remaining: Math.max(0, dailyLimit - usedToday),
        limit: dailyLimit,
      }}
      activeModelLabel={activeModelLabel}
      tableMissing={tableMissing}
    />
  );
}
