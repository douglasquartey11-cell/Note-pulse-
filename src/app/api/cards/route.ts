import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createCardSchema } from "@/lib/flashcards/validation";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createCardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid flashcard data." },
      { status: 400 }
    );
  }

  const { data: card, error } = await supabase
    .from("flashcards")
    .insert({
      user_id: user.id,
      course_id: parsed.data.courseId,
      document_id: parsed.data.documentId ?? null,
      front: parsed.data.front,
      back: parsed.data.back,
      source_page: parsed.data.sourcePage,
      source_excerpt: parsed.data.sourceExcerpt,
      due_at: new Date().toISOString(),
    })
    .select("*")
    .single();

  if (error || !card) {
    return NextResponse.json(
      { error: error?.message ?? "Failed to create flashcard." },
      { status: 500 }
    );
  }

  return NextResponse.json({ card }, { status: 201 });
}
