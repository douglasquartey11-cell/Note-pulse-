import { inngest } from "@/inngest/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractPdfPages } from "@/lib/pdf/extract";
import { generateFlashcardsFromPages } from "@/lib/ai/claude";

export interface FlashcardGenerationEventData {
  jobId: string;
  userId: string;
  courseId: string;
  documentId: string;
  targetCount?: number;
}

export const generateFlashcardsJob = inngest.createFunction(
  {
    id: "generate-flashcards-from-pdf",
    retries: 1,
    onFailure: async ({ event, error }) => {
      const data = event.data.event.data as FlashcardGenerationEventData;
      const admin = createAdminClient();
      const message =
        error instanceof Error
          ? error.message
          : "Flashcard generation failed unexpectedly.";

      await Promise.all([
        admin
          .from("generation_jobs")
          .update({
            status: "failed",
            stage_message: "Generation failed",
            error_message: message,
            completed_at: new Date().toISOString(),
          })
          .eq("id", data.jobId)
          .eq("user_id", data.userId),
        admin
          .from("documents")
          .update({
            status: "failed",
            error_message: message,
          })
          .eq("id", data.documentId)
          .eq("user_id", data.userId),
      ]);
    },
  },
  { event: "study/flashcards.generate" },
  async ({ event, step }) => {
    const { jobId, userId, courseId, documentId, targetCount } =
      event.data as FlashcardGenerationEventData;

    const extracted = await step.run("extract-pdf-pages", async () => {
      const admin = createAdminClient();

      await admin
        .from("generation_jobs")
        .update({
          status: "extracting",
          progress: 20,
          stage_message: "Extracting text from PDF pages...",
          started_at: new Date().toISOString(),
          error_message: null,
        })
        .eq("id", jobId)
        .eq("user_id", userId);

      const [{ data: doc, error: docError }, { data: course }] =
        await Promise.all([
          admin
            .from("documents")
            .select("id, file_name, storage_path, user_id, course_id")
            .eq("id", documentId)
            .eq("user_id", userId)
            .single(),
          admin
            .from("courses")
            .select("id, title")
            .eq("id", courseId)
            .eq("user_id", userId)
            .single(),
        ]);

      if (docError || !doc) {
        throw new Error("Lecture PDF record not found for this user.");
      }

      const { data: blob, error: downloadError } = await admin.storage
        .from("lecture-pdfs")
        .download(doc.storage_path);

      if (downloadError || !blob) {
        throw new Error("Could not download PDF from private storage.");
      }

      const bytes = new Uint8Array(await blob.arrayBuffer());
      const pdfData = await extractPdfPages(bytes);

      return {
        fileName: doc.file_name,
        courseTitle: course?.title ?? "Course",
        pageCount: pdfData.pageCount,
        pages: pdfData.pages,
      };
    });

    const generated = await step.run("generate-and-validate-cards", async () => {
      const admin = createAdminClient();

      await admin
        .from("generation_jobs")
        .update({
          status: "generating",
          progress: 55,
          stage_message: `Generating flashcards from ${extracted.pageCount} pages...`,
        })
        .eq("id", jobId)
        .eq("user_id", userId);

      return await generateFlashcardsFromPages({
        courseTitle: extracted.courseTitle,
        fileName: extracted.fileName,
        pageCount: extracted.pageCount,
        pages: extracted.pages,
        targetCount,
      });
    });

    const savedCount = await step.run("save-flashcards", async () => {
      const admin = createAdminClient();

      await admin
        .from("generation_jobs")
        .update({
          status: "validating",
          progress: 85,
          stage_message: `Saving ${generated.flashcards.length} validated flashcards...`,
          model_used: generated.modelUsed,
          attempts: generated.attempts,
        })
        .eq("id", jobId)
        .eq("user_id", userId);

      const nowIso = new Date().toISOString();
      const rows = generated.flashcards.map((card) => ({
        user_id: userId,
        course_id: courseId,
        document_id: documentId,
        front: card.front,
        back: card.back,
        source_page: card.source_page,
        source_excerpt: card.source_excerpt,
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

      const { error: insertError } = await admin.from("flashcards").insert(rows);
      if (insertError) {
        throw new Error(`Failed to save flashcards: ${insertError.message}`);
      }

      await Promise.all([
        admin
          .from("documents")
          .update({
            status: "ready",
            page_count: extracted.pageCount,
            error_message: null,
          })
          .eq("id", documentId)
          .eq("user_id", userId),
        admin
          .from("generation_jobs")
          .update({
            status: "completed",
            progress: 100,
            stage_message: `Created ${rows.length} flashcards`,
            result_count: rows.length,
            model_used: generated.modelUsed,
            attempts: generated.attempts,
            error_message: null,
            completed_at: new Date().toISOString(),
          })
          .eq("id", jobId)
          .eq("user_id", userId),
      ]);

      return rows.length;
    });

    return { jobId, savedCount, modelUsed: generated.modelUsed };
  }
);
