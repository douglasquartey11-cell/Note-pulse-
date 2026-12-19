import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getDailyGenerationLimit } from "@/lib/env";
import type {
  Course,
  Flashcard,
  GenerationJob,
  StudyDocument,
} from "@/types/database";
import { CourseDetailHeader } from "@/components/courses/course-detail-header";
import {
  CourseWeekMastery,
  type CourseWeekItem,
} from "@/components/courses/course-week-mastery";
import { PdfUploader } from "@/components/documents/pdf-uploader";
import { DocumentList } from "@/components/documents/document-list";
import {
  FlashcardManager,
  type FlashcardListItem,
} from "@/components/flashcards/flashcard-manager";

export const metadata: Metadata = {
  title: "Course details",
};

const uuidSchema = z.string().uuid();

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId } = await params;

  if (!uuidSchema.safeParse(courseId).success) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    notFound();
  }

  const todayUtc = new Date().toISOString().slice(0, 10);
  const dailyLimit = getDailyGenerationLimit();

  const [courseRes, docsRes, jobsRes, cardsRes, usageRes, quizzesRes, mistakesRes] =
    await Promise.all([
      supabase
        .from("courses")
        .select("*")
        .eq("id", courseId)
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("documents")
        .select("*")
        .eq("course_id", courseId)
        .eq("user_id", user.id)
        .neq("status", "uploading")
        .order("created_at", { ascending: false }),
      supabase
        .from("generation_jobs")
        .select("*")
        .eq("course_id", courseId)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("flashcards")
        .select("*")
        .eq("course_id", courseId)
        .eq("user_id", user.id)
        .order("source_page", { ascending: true })
        .order("created_at", { ascending: false }),
      supabase
        .from("daily_usage")
        .select("generation_count")
        .eq("user_id", user.id)
        .eq("usage_date", todayUtc)
        .maybeSingle(),
      supabase
        .from("quizzes")
        .select("id, document_id")
        .eq("course_id", courseId)
        .eq("user_id", user.id),
      supabase
        .from("mistake_logs")
        .select("document_id, question, misconception, retry_passed")
        .eq("course_id", courseId)
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);

  const course = courseRes.data as Course | null;
  if (!course) {
    notFound();
  }

  const documents = (docsRes.data as StudyDocument[] | null) ?? [];
  const jobs = (jobsRes.data as GenerationJob[] | null) ?? [];
  const rawCards = (cardsRes.data as Flashcard[] | null) ?? [];

  const docNameMap = new Map<string, string>();
  for (const doc of documents) {
    docNameMap.set(doc.id, doc.file_name);
  }

  const cardCountByDoc: Record<string, number> = {};
  const cards: FlashcardListItem[] = rawCards.map((card) => {
    if (card.document_id) {
      cardCountByDoc[card.document_id] =
        (cardCountByDoc[card.document_id] ?? 0) + 1;
    }
    return {
      ...card,
      courseTitle: course.title,
      documentName: card.document_id ? docNameMap.get(card.document_id) ?? null : null,
    };
  });

  const used = usageRes.data?.generation_count ?? 0;

  // Group documents into Week / Module mastery rows
  const nowMs = Date.now();
  const quizzesList =
    (quizzesRes.data as Array<{ id: string; document_id: string | null }> | null) ??
    [];
  const mistakesList = !mistakesRes.error
    ? ((mistakesRes.data as Array<{
        document_id: string | null;
        question: string;
        misconception: string | null;
        retry_passed: boolean;
      }> | null) ?? [])
    : [];

  const docsByModule = new Map<string, StudyDocument[]>();
  for (const doc of documents) {
    const label = doc.module_label?.trim() || "Week 1";
    const list = docsByModule.get(label) ?? [];
    list.push(doc);
    docsByModule.set(label, list);
  }

  const weekEntries: CourseWeekItem[] = Array.from(docsByModule.entries())
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([label, docs]) => {
      const docIds = new Set(docs.map((d) => d.id));
      const weekCards = rawCards.filter(
        (c) => c.document_id && docIds.has(c.document_id)
      );
      const dueCardsCount = weekCards.filter(
        (c) => new Date(c.due_at).getTime() <= nowMs
      ).length;
      const mastered = weekCards.filter(
        (c) => c.state === 2 && c.reps >= 2 && c.lapses <= 2
      ).length;
      const learning = weekCards.filter(
        (c) => c.reps >= 1 && !(c.state === 2 && c.reps >= 2 && c.lapses <= 2)
      ).length;
      const lapses = weekCards.reduce((s, c) => s + c.lapses, 0);
      const masteryPct =
        weekCards.length === 0
          ? 0
          : Math.max(
              0,
              Math.min(
                100,
                Math.round(((mastered + learning * 0.45) / weekCards.length) * 100) -
                  Math.min(20, lapses * 4)
              )
            );
      const weekMistakes = mistakesList.filter(
        (m) => m.document_id && docIds.has(m.document_id) && !m.retry_passed
      );
      const quizCount = quizzesList.filter(
        (q) => q.document_id && docIds.has(q.document_id)
      ).length;

      return {
        label,
        masteryPct,
        isFocusWeek: false,
        documents: docs.map((d) => ({
          id: d.id,
          file_name: d.file_name,
          page_count: d.page_count,
        })),
        cardsCount: weekCards.length,
        dueCardsCount,
        quizCount,
        mistakesCount: weekMistakes.length,
        recentMistakes: weekMistakes.map((m) => ({
          question: m.question,
          misconception: m.misconception,
        })),
      };
    });

  if (weekEntries.length > 0) {
    let lowestIdx = 0;
    for (let i = 1; i < weekEntries.length; i++) {
      if (weekEntries[i].masteryPct < weekEntries[lowestIdx].masteryPct) {
        lowestIdx = i;
      }
    }
    if (weekEntries[lowestIdx].masteryPct < 75) {
      weekEntries[lowestIdx].isFocusWeek = true;
    }
  }

  return (
    <div className="space-y-5">
      <CourseDetailHeader
        course={course}
        cardCount={cards.length}
        documentCount={documents.length}
      />
      <CourseWeekMastery courseId={course.id} weeks={weekEntries} />
      <PdfUploader courseId={course.id} />
      <DocumentList
        courseId={course.id}
        documents={documents}
        initialJobs={jobs}
        initialQuota={{
          used,
          remaining: Math.max(dailyLimit - used, 0),
          limit: dailyLimit,
        }}
        cardCountByDoc={cardCountByDoc}
      />
      <FlashcardManager
        initialCards={cards}
        courseId={course.id}
        heading="Course flashcards"
      />
    </div>
  );
}
