import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { Flashcard } from "@/types/database";
import {
  FlashcardManager,
  type FlashcardListItem,
} from "@/components/flashcards/flashcard-manager";

export const metadata: Metadata = {
  title: "Flashcards",
};

export default async function FlashcardsPage() {
  let courses: Array<{ id: string; title: string }> = [];
  let cards: FlashcardListItem[] = [];

  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const [coursesRes, docsRes, cardsRes] = await Promise.all([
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
          .order("created_at", { ascending: false }),
      ]);

      courses = (coursesRes.data as Array<{ id: string; title: string }> | null) ?? [];
      const courseMap = new Map(courses.map((c) => [c.id, c.title]));
      const docMap = new Map(
        ((docsRes.data as Array<{ id: string; file_name: string }> | null) ?? []).map(
          (d) => [d.id, d.file_name]
        )
      );

      cards = ((cardsRes.data as Flashcard[] | null) ?? []).map((card) => ({
        ...card,
        courseTitle: courseMap.get(card.course_id),
        documentName: card.document_id ? docMap.get(card.document_id) ?? null : null,
      }));
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="type-h1">Flashcards</h1>
          <p className="type-body mt-1 text-[#46507a]">
            Inspect, edit, and curate cards generated from your lecture PDFs.
          </p>
        </div>

        <Link href="/courses" className="btn-primary shrink-0">
          Upload &amp; generate from PDFs
        </Link>
      </header>

      <FlashcardManager
        initialCards={cards}
        courses={courses}
        heading="All flashcards"
      />
    </div>
  );
}
