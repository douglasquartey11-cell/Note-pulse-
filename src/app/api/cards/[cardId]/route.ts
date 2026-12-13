import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { updateCardSchema } from "@/lib/flashcards/validation";

const uuidSchema = z.string().uuid();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ cardId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { cardId } = await context.params;
  if (!uuidSchema.safeParse(cardId).success) {
    return NextResponse.json({ error: "Invalid card ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateCardSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid card fields." },
      { status: 400 }
    );
  }

  const { data: card, error } = await supabase
    .from("flashcards")
    .update({
      front: parsed.data.front,
      back: parsed.data.back,
      source_page: parsed.data.sourcePage,
      source_excerpt: parsed.data.sourceExcerpt,
    })
    .eq("id", cardId)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: "Failed to update flashcard." },
      { status: 500 }
    );
  }
  if (!card) {
    return NextResponse.json({ error: "Flashcard not found." }, { status: 404 });
  }

  return NextResponse.json({ card });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ cardId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { cardId } = await context.params;
  if (!uuidSchema.safeParse(cardId).success) {
    return NextResponse.json({ error: "Invalid card ID." }, { status: 400 });
  }

  const { error } = await supabase
    .from("flashcards")
    .delete()
    .eq("id", cardId)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json(
      { error: "Failed to delete flashcard." },
      { status: 500 }
    );
  }

  return NextResponse.json({ deleted: true });
}
