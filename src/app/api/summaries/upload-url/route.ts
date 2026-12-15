import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_SUMMARY_FILE_BYTES } from "@/lib/pdf/extract";

const ALLOWED_SUMMARY_EXTS = new Set([
  ".pdf",
  ".epub",
  ".ppt",
  ".pptx",
  ".txt",
  ".md",
]);

const summaryUploadSchema = z.object({
  fileName: z.string().trim().min(1, "File name is required.").max(255),
  fileSizeBytes: z
    .number()
    .int()
    .positive("File cannot be empty.")
    .max(
      MAX_SUMMARY_FILE_BYTES,
      "File exceeds the 100 MB limit for summarization."
    ),
});

function getSummaryExtension(fileName: string): string | null {
  const lower = fileName.trim().toLowerCase();
  for (const ext of ALLOWED_SUMMARY_EXTS) {
    if (lower.endsWith(ext)) return ext;
  }
  return null;
}

function getStorageContentType(ext: string): string {
  switch (ext) {
    case ".pdf":
      return "application/pdf";
    case ".ppt":
      return "application/vnd.ms-powerpoint";
    case ".pptx":
      return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    default:
      // Allowed by lecture-pdfs bucket RLS for .epub, .txt, .md without extra migration
      return "application/octet-stream";
  }
}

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

  const parsed = summaryUploadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid upload request." },
      { status: 400 }
    );
  }

  const ext = getSummaryExtension(parsed.data.fileName);
  if (!ext) {
    return NextResponse.json(
      {
        error:
          "Unsupported file format. Please upload a .pdf, .epub, .ppt, .pptx, .txt, or .md file.",
      },
      { status: 400 }
    );
  }

  // If uploading a >20 MB book, ensure the private bucket accepts up to 50 MB
  if (parsed.data.fileSizeBytes > 20 * 1024 * 1024) {
    try {
      const admin = createAdminClient();
      await admin.storage.updateBucket("lecture-pdfs", {
        public: false,
        fileSizeLimit: MAX_SUMMARY_FILE_BYTES,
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
      // Non-fatal: proceed and let signed upload report any bucket limit error
    }
  }

  const storagePath = `${user.id}/summaries/${crypto.randomUUID()}${ext}`;
  const contentType = getStorageContentType(ext);

  const { data: signedData, error: signedError } = await supabase.storage
    .from("lecture-pdfs")
    .createSignedUploadUrl(storagePath);

  if (signedError || !signedData) {
    return NextResponse.json(
      {
        error:
          signedError?.message ||
          "Could not initialize file upload. Please try again.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    storagePath: signedData.path,
    signedUrl: signedData.signedUrl,
    token: signedData.token,
    contentType,
  });
}
