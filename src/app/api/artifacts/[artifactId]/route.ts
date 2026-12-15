import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ artifactId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { artifactId } = await context.params;
  if (!z.string().uuid().safeParse(artifactId).success) {
    return NextResponse.json({ error: "Invalid artifact ID." }, { status: 400 });
  }

  const { error } = await supabase
    .from("study_artifacts")
    .delete()
    .eq("id", artifactId)
    .eq("user_id", user.id);

  if (error) {
    if (error.code === "42P01") {
      return NextResponse.json({ deleted: true });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true });
}
