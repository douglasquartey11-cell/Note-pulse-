import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { toggleCompletionSchema } from "@/lib/schedule/builder";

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

  const parsed = toggleCompletionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid completion update." },
      { status: 400 }
    );
  }

  const { courseId, scheduledDate, blockType, completed } = parsed.data;

  if (completed) {
    const { error } = await supabase.from("schedule_completions").upsert(
      {
        user_id: user.id,
        course_id: courseId,
        scheduled_date: scheduledDate,
        block_type: blockType,
      },
      { onConflict: "user_id,course_id,scheduled_date,block_type" }
    );

    if (error) {
      return NextResponse.json(
        { error: "Could not mark study block complete." },
        { status: 500 }
      );
    }
  } else {
    const { error } = await supabase
      .from("schedule_completions")
      .delete()
      .eq("user_id", user.id)
      .eq("course_id", courseId)
      .eq("scheduled_date", scheduledDate)
      .eq("block_type", blockType);

    if (error) {
      return NextResponse.json(
        { error: "Could not uncheck study block." },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ ok: true, completed });
}
