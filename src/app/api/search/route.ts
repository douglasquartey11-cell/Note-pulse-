import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export interface GlobalSearchResultItem {
  id: string;
  type:
    | "course"
    | "lecture"
    | "flashcard"
    | "quiz"
    | "summary"
    | "formula"
    | "definition";
  title: string;
  subtitle: string;
  href: string;
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawQuery = (request.nextUrl.searchParams.get("q") ?? "").trim();
  if (rawQuery.length < 2) {
    return NextResponse.json({ results: [] });
  }

  // Escape ILIKE wildcards so user queries match literally and safely
  const safePattern = `%${rawQuery.replace(/[%_\\]/g, "\\$&").slice(0, 80)}%`;

  const [coursesRes, docsRes, cardsRes, quizzesRes, summariesRes, artifactsRes] =
    await Promise.all([
      supabase
        .from("courses")
        .select("id, title, description")
        .eq("user_id", user.id)
        .or(`title.ilike.${safePattern},description.ilike.${safePattern}`)
        .limit(5),
      supabase
        .from("documents")
        .select("id, course_id, file_name, page_count")
        .eq("user_id", user.id)
        .ilike("file_name", safePattern)
        .limit(6),
      supabase
        .from("flashcards")
        .select("id, course_id, front, back, source_page")
        .eq("user_id", user.id)
        .or(`front.ilike.${safePattern},back.ilike.${safePattern}`)
        .limit(8),
      supabase
        .from("quizzes")
        .select("id, title, question_count")
        .eq("user_id", user.id)
        .ilike("title", safePattern)
        .limit(5),
      supabase
        .from("document_summaries")
        .select("id, title, source_name")
        .eq("user_id", user.id)
        .or(`title.ilike.${safePattern},source_name.ilike.${safePattern},overview.ilike.${safePattern}`)
        .limit(5),
      supabase
        .from("study_artifacts")
        .select("id, title, artifact_type")
        .eq("user_id", user.id)
        .in("artifact_type", ["formula_sheet", "key_definitions"])
        .ilike("title", safePattern)
        .limit(5),
    ]);

  const results: GlobalSearchResultItem[] = [];

  for (const c of coursesRes.data ?? []) {
    results.push({
      id: `course-${c.id}`,
      type: "course",
      title: c.title,
      subtitle: c.description || "Course workspace",
      href: `/courses/${c.id}`,
    });
  }

  for (const d of docsRes.data ?? []) {
    results.push({
      id: `doc-${d.id}`,
      type: "lecture",
      title: d.file_name,
      subtitle: d.page_count ? `${d.page_count} pages/slides` : "Lecture file",
      href: `/courses/${d.course_id}`,
    });
  }

  for (const card of cardsRes.data ?? []) {
    results.push({
      id: `card-${card.id}`,
      type: "flashcard",
      title: card.front.slice(0, 90),
      subtitle: `Page ${card.source_page} · ${card.back.slice(0, 60)}`,
      href: `/flashcards?courseId=${card.course_id}`,
    });
  }

  for (const q of quizzesRes.data ?? []) {
    results.push({
      id: `quiz-${q.id}`,
      type: "quiz",
      title: q.title,
      subtitle: `${q.question_count} questions`,
      href: `/quizzes/${q.id}`,
    });
  }

  // Gracefully skip summaries if migration 0003 isn't present
  if (!summariesRes.error) {
    for (const s of summariesRes.data ?? []) {
      results.push({
        id: `summary-${s.id}`,
        type: "summary",
        title: s.title,
        subtitle: `Summary · ${s.source_name}`,
        href: `/summarize`,
      });
    }
  }

  // Gracefully skip study_artifacts if migration 0006 isn't present
  if (!artifactsRes.error) {
    for (const a of artifactsRes.data ?? []) {
      const isFormula = a.artifact_type === "formula_sheet";
      results.push({
        id: `artifact-${a.id}`,
        type: isFormula ? "formula" : "definition",
        title: a.title,
        subtitle: isFormula ? "Formula sheet" : "Key definitions",
        href: isFormula ? "/summarize?tab=formulas" : "/summarize?tab=definitions",
      });
    }
  }

  return NextResponse.json({ results });
}
