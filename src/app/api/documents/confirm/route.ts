import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { confirmUploadRequestSchema } from "@/lib/pdf/validation";
import { inspectPdfBytes } from "@/lib/pdf/inspect";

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

  const parsed = confirmUploadRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid document ID." },
      { status: 400 }
    );
  }

  const { documentId } = parsed.data;

  const { data: doc, error: docError } = await supabase
    .from("documents")
    .select("*")
    .eq("id", documentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (docError || !doc) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const { data: blob, error: downloadError } = await supabase.storage
    .from("lecture-pdfs")
    .download(doc.storage_path);

  if (downloadError || !blob) {
    await supabase
      .from("documents")
      .delete()
      .eq("id", documentId)
      .eq("user_id", user.id);

    return NextResponse.json(
      { error: "Uploaded file was not found in storage. Please try again." },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const inspection = await inspectPdfBytes(bytes);

  if (!inspection.valid) {
    // Reject and remove invalid/oversized/over-page-limit uploads immediately
    await supabase.storage.from("lecture-pdfs").remove([doc.storage_path]);
    await supabase
      .from("documents")
      .delete()
      .eq("id", documentId)
      .eq("user_id", user.id);

    return NextResponse.json({ error: inspection.error }, { status: 400 });
  }

  const { data: updated, error: updateError } = await supabase
    .from("documents")
    .update({
      file_size_bytes: inspection.fileSizeBytes,
      page_count: inspection.pageCount,
      status: "uploaded",
      error_message: null,
    })
    .eq("id", documentId)
    .eq("user_id", user.id)
    .select("*")
    .single();

  if (updateError || !updated) {
    return NextResponse.json(
      { error: "Failed to finalize document metadata." },
      { status: 500 }
    );
  }

  return NextResponse.json({ document: updated });
}
