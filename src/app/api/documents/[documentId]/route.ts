import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ documentId: string }> }
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { documentId } = await context.params;
  if (!uuidSchema.safeParse(documentId).success) {
    return NextResponse.json({ error: "Invalid document ID." }, { status: 400 });
  }

  const { data: doc, error: docError } = await supabase
    .from("documents")
    .select("id, storage_path")
    .eq("id", documentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (docError || !doc) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  // Delete binary object from private Storage bucket
  const { error: storageError } = await supabase.storage
    .from("lecture-pdfs")
    .remove([doc.storage_path]);

  if (storageError) {
    return NextResponse.json(
      { error: "Failed to remove PDF file from storage." },
      { status: 500 }
    );
  }

  const { error: deleteError } = await supabase
    .from("documents")
    .delete()
    .eq("id", documentId)
    .eq("user_id", user.id);

  if (deleteError) {
    return NextResponse.json(
      { error: "Failed to delete document record." },
      { status: 500 }
    );
  }

  return NextResponse.json({ deleted: true });
}
