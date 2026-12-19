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
import type { StudyArtifactRecord } from "@/lib/tutor/modes";
import type { SummarizerDocumentOption } from "@/components/summaries/summarizer-hub";
import {
  StudyStudioShell,
  type StudyStudioTab,
} from "@/components/summaries/study-studio-shell";

export const metadata: Metadata = {
  title: "Study Studio",
};

interface SummarizePageProps {
  searchParams: Promise<{ tab?: string }>;
}

export default async function SummarizePage({
  searchParams,
}: SummarizePageProps) {
  const params = await searchParams;
  const initialTab: StudyStudioTab =
    params.tab === "formulas"
      ? "formulas"
      : params.tab === "definitions"
        ? "definitions"
        : "summaries";

  const dailyLimit = getDailyGenerationLimit();
  const provider = getAiProvider();
  const activeModelLabel =
    provider === "gemini"
      ? `${getGeminiSummaryModel()} · High`
      : getAnthropicModel();

  let summaries: DocumentSummaryRecord[] = [];
  let artifacts: StudyArtifactRecord[] = [];
  let documents: SummarizerDocumentOption[] = [];
  let usedToday = 0;
  let summariesTableMissing = false;
  let artifactsTableMissing = false;

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const todayUtc = new Date().toISOString().slice(0, 10);

      const [coursesRes, docsRes, summariesRes, artifactsRes, quotaRes] =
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
            .neq("status", "uploading")
            .order("created_at", { ascending: false }),
          supabase
            .from("document_summaries")
            .select("*")
            .eq("user_id", user.id)
            .order("created_at", { ascending: false })
            .limit(30),
          supabase
            .from("study_artifacts")
            .select("*")
            .eq("user_id", user.id)
            .in("artifact_type", ["formula_sheet", "key_definitions"])
            .order("created_at", { ascending: false })
            .limit(30),
          supabase
            .from("daily_usage")
            .select("generation_count")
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
          summariesTableMissing = true;
        }
      } else {
        summaries =
          (summariesRes.data as DocumentSummaryRecord[] | null) ?? [];
      }

      if (artifactsRes.error) {
        if (
          artifactsRes.error.code === "42P01" ||
          artifactsRes.error.message.includes("study_artifacts")
        ) {
          artifactsTableMissing = true;
        }
      } else {
        artifacts =
          (artifactsRes.data as StudyArtifactRecord[] | null) ?? [];
      }

      usedToday = quotaRes.data?.generation_count ?? 0;
    }
  }

  return (
    <StudyStudioShell
      initialTab={initialTab}
      initialSummaries={summaries}
      initialArtifacts={artifacts}
      documents={documents}
      initialQuota={{
        used: usedToday,
        remaining: Math.max(0, dailyLimit - usedToday),
        limit: dailyLimit,
      }}
      activeModelLabel={activeModelLabel}
      summariesTableMissing={summariesTableMissing}
      artifactsTableMissing={artifactsTableMissing}
    />
  );
}
