import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid("Invalid summary ID.");

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ summaryId: string }> }
) {
  const { summaryId } = await context.params;
  if (!uuidSchema.safeParse(summaryId).success) {
    return NextResponse.json({ error: "Invalid summary ID." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { error } = await supabase
    .from("document_summaries")
    .delete()
    .eq("id", summaryId)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
