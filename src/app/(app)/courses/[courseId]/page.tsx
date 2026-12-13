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

  const [courseRes, docsRes, jobsRes, cardsRes, usageRes] = await Promise.all([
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

  return (
    <div className="space-y-5">
      <CourseDetailHeader
        course={course}
        cardCount={cards.length}
        documentCount={documents.length}
      />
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
