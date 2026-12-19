import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractLecturePages } from "@/lib/pdf/extract";

export const maxDuration = 30;

export async function GET(
  request: Request,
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
  if (!z.string().uuid().safeParse(documentId).success) {
    return NextResponse.json({ error: "Invalid document ID." }, { status: 400 });
  }

  const url = new URL(request.url);
  const rawPage = Number(url.searchParams.get("page") ?? "1");
  const requestedPage = Number.isFinite(rawPage)
    ? Math.max(1, Math.min(1000, Math.floor(rawPage)))
    : 1;

  const { data: doc } = await supabase
    .from("documents")
    .select("id, file_name, storage_path, page_count")
    .eq("id", documentId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!doc) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const admin = createAdminClient();
  const { data: blob, error: dlErr } = await admin.storage
    .from("lecture-pdfs")
    .download(doc.storage_path);

  if (dlErr || !blob) {
    return NextResponse.json(
      { error: "Could not read this lecture file from storage." },
      { status: 500 }
    );
  }

  try {
    const extracted = await extractLecturePages(
      new Uint8Array(await blob.arrayBuffer())
    );
    const safePage = Math.min(requestedPage, extracted.pageCount);
    const pageData =
      extracted.pages.find((p) => p.pageNumber === safePage) ??
      extracted.pages[safePage - 1];

    const isSlide = /\.pptx?$/i.test(doc.file_name);
    return NextResponse.json({
      documentId: doc.id,
      fileName: doc.file_name,
      unitLabel: isSlide ? "Slide" : "Page",
      pageNumber: safePage,
      totalPages: extracted.pageCount,
      text:
        pageData?.text?.trim() ||
        "No selectable text was found on this page/slide (it may be an image or title slide).",
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not inspect this source page.",
      },
      { status: 400 }
    );
  }
}
