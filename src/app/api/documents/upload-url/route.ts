import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getCanonicalContentType,
  getLectureExtension,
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

  const { courseId, fileSizeBytes } = parsed.data;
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
    return NextResponse.json(
      { error: "Failed to initialize document upload." },
      { status: 500 }
    );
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
