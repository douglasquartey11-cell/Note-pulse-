import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { Flashcard } from "@/types/database";
import {
  applyFsrsReview,
  reviewRequestSchema,
} from "@/lib/fsrs/scheduler";

const uuidSchema = z.string().uuid();

export async function POST(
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

  const parsed = reviewRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Rating must be 1 (Again), 2 (Hard), 3 (Good), or 4 (Easy)." },
      { status: 400 }
    );
  }

  const { data: existingCard, error: fetchError } = await supabase
    .from("flashcards")
    .select("*")
    .eq("id", cardId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (fetchError || !existingCard) {
    return NextResponse.json({ error: "Flashcard not found." }, { status: 404 });
  }

  const now = new Date();
  const applied = applyFsrsReview(
    existingCard as Flashcard,
    parsed.data.rating,
    now
  );

  const { data: updatedCard, error: updateError } = await supabase
    .from("flashcards")
    .update(applied.cardPatch)
    .eq("id", cardId)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updatedCard) {
    return NextResponse.json(
      { error: "Failed to save FSRS card schedule." },
      { status: 500 }
    );
  }

  const { error: logError } = await supabase.from("review_logs").insert({
    user_id: user.id,
    flashcard_id: cardId,
    course_id: existingCard.course_id,
    ...applied.reviewLog,
  });

  if (logError) {
    return NextResponse.json(
      { error: "Card updated, but failed to log review history." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    card: updatedCard,
    nextDueAt: applied.nextDueAt,
    intervalLabel: applied.intervalLabel,
    requeueInSession: applied.requeueInSession,
  });
}
