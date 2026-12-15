import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const convertSchema = z.object({
  courseId: z.string().uuid("Select a valid course."),
  documentId: z.string().uuid().optional().nullable(),
  definitions: z
    .array(
      z.object({
        term: z.string().trim().min(1).max(200),
        definition: z.string().trim().min(2).max(1200),
        example: z.string().trim().max(500).optional(),
        source_page: z.coerce.number().int().min(1).max(1000).default(1),
      })
    )
    .min(1, "Select at least one definition to convert.")
    .max(35),
});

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

  const parsed = convertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid payload." },
      { status: 400 }
    );
  }

  const { courseId, documentId, definitions } = parsed.data;

  // Verify course ownership
  const { data: course } = await supabase
    .from("courses")
    .select("id")
    .eq("id", courseId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!course) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  const nowIso = new Date().toISOString();
  const rows = definitions.map((d) => ({
    user_id: user.id,
    course_id: courseId,
    document_id: documentId ?? null,
    front: `Define: ${d.term}`,
    back: d.example ? `${d.definition}\n\nExample: ${d.example}` : d.definition,
    source_page: d.source_page,
    source_excerpt: d.term.slice(0, 120),
    due_at: nowIso,
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    learning_steps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
  }));

  const { data: inserted, error } = await supabase
    .from("flashcards")
    .insert(rows)
    .select("id");

  if (error) {
    return NextResponse.json(
      { error: "Could not save flashcards right now. Please try again." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      createdCount: inserted?.length ?? rows.length,
    },
    { status: 201 }
  );
}
