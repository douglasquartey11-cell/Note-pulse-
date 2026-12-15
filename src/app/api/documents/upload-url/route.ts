import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getCanonicalContentType,
  getLectureExtension,
  MAX_PDF_BYTES,
  sanitizeLectureFileName,
  uploadUrlRequestSchema,
} from "@/lib/pdf/validation";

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

  const parsed = uploadUrlRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid upload request." },
      { status: 400 }
    );
  }

  const { courseId, fileSizeBytes, moduleLabel, documentKind } = parsed.data;
  const safeFileName = sanitizeLectureFileName(parsed.data.fileName);
  const ext = getLectureExtension(safeFileName) ?? ".pdf";
  const contentType = getCanonicalContentType(ext);

  // Verify user owns this course (also enforced by RLS)
  const { data: course, error: courseError } = await supabase
    .from("courses")
    .select("id")
    .eq("id", courseId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (courseError || !course) {
    return NextResponse.json({ error: "Course not found." }, { status: 404 });
  }

  const documentId = crypto.randomUUID();
  const storagePath = `${user.id}/${courseId}/${documentId}${ext}`;

  // Ensure the private storage bucket permits up to 100 MB when uploading larger decks
  if (fileSizeBytes > 20 * 1024 * 1024) {
    try {
      const admin = createAdminClient();
      await admin.storage.updateBucket("lecture-pdfs", {
        public: false,
        fileSizeLimit: MAX_PDF_BYTES,
        allowedMimeTypes: [
          "application/pdf",
          "application/vnd.ms-powerpoint",
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "application/epub+zip",
          "text/plain",
          "text/markdown",
          "application/octet-stream",
        ],
      });
    } catch {
      // Non-fatal: Free-tier Supabase projects cap Storage uploads at 50 MB globally
    }
  }

  // Create initial document record in `uploading` state
  const { error: insertError } = await supabase.from("documents").insert({
    id: documentId,
    user_id: user.id,
    course_id: courseId,
    file_name: safeFileName,
    storage_path: storagePath,
    file_size_bytes: fileSizeBytes,
    status: "uploading",
  });

  if (insertError) {
    const isCheckLimit =
      insertError.code === "23514" ||
      /file_size_bytes/i.test(insertError.message || "");
    return NextResponse.json(
      {
        error: isCheckLimit
          ? "Database size constraint is still set to 20 MB. Run supabase/migrations/0005_increase_upload_limits.sql in Supabase SQL Editor to enable up to 100 MB."
          : "Failed to initialize document upload.",
      },
      { status: isCheckLimit ? 400 : 500 }
    );
  }

  // Persist optional week/module organization if migration 0006 has been applied
  if (moduleLabel || documentKind) {
    await supabase
      .from("documents")
      .update({
        ...(moduleLabel ? { module_label: moduleLabel } : {}),
        ...(documentKind ? { document_kind: documentKind } : {}),
      })
      .eq("id", documentId)
      .eq("user_id", user.id);
  }

  // Create direct-to-Supabase-Storage signed upload URL scoped by user's RLS session
  const { data: signedData, error: signedError } = await supabase.storage
    .from("lecture-pdfs")
    .createSignedUploadUrl(storagePath);

  if (signedError || !signedData) {
    await supabase
      .from("documents")
      .delete()
      .eq("id", documentId)
      .eq("user_id", user.id);

    return NextResponse.json(
      {
        error:
          signedError?.message ||
          "Could not create signed upload URL. Ensure the lecture-pdfs bucket migration has been applied.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    documentId,
    storagePath: signedData.path,
    token: signedData.token,
    signedUrl: signedData.signedUrl,
    fileName: safeFileName,
    contentType,
  });
}
