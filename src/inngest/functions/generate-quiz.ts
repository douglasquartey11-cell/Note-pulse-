import { inngest } from "@/inngest/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractPdfPages } from "@/lib/pdf/extract";
import { generateQuizFromPages } from "@/lib/ai/claude";
import { buildAdaptiveQuizGuidance } from "@/lib/exams/readiness";

export interface QuizGenerationEventData {
  jobId: string;
  userId: string;
  courseId: string;
  documentId: string;
  questionCount?: number;
}

export const generateQuizJob = inngest.createFunction(
  {
    id: "generate-quiz-from-pdf",
    retries: 1,
    onFailure: async ({ event, error }) => {
      const data = event.data.event.data as QuizGenerationEventData;
      const admin = createAdminClient();
      const message =
        error instanceof Error
          ? error.message
          : "Quiz generation failed unexpectedly.";

      await admin
        .from("generation_jobs")
        .update({
          status: "failed",
          stage_message: "Quiz generation failed",
          error_message: message,
          completed_at: new Date().toISOString(),
        })
        .eq("id", data.jobId)
        .eq("user_id", data.userId);
    },
  },
  { event: "study/quiz.generate" },
  async ({ event, step }) => {
    const { jobId, userId, courseId, documentId, questionCount } =
      event.data as QuizGenerationEventData;

    const extracted = await step.run("extract-pdf-pages", async () => {
      const admin = createAdminClient();

      await admin
        .from("generation_jobs")
        .update({
          status: "extracting",
          progress: 20,
          stage_message: "Extracting lecture notes for quiz...",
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

    const generated = await step.run("generate-and-validate-quiz", async () => {
      const admin = createAdminClient();

      await admin
        .from("generation_jobs")
        .update({
          status: "generating",
          progress: 55,
          stage_message: `Writing multiple-choice questions from ${extracted.pageCount} pages...`,
        })
        .eq("id", jobId)
        .eq("user_id", userId);

      // Load previously generated questions for this document so new quizzes never repeat earlier ones
      const { data: priorQuizzes } = await admin
        .from("quizzes")
        .select("id")
        .eq("user_id", userId)
        .eq("document_id", documentId)
        .order("created_at", { ascending: false })
        .limit(10);

      const priorQuizIds = (priorQuizzes ?? []).map((q) => q.id);
      let existingQuestions: Array<{
        question: string;
        correctAnswer?: string;
        sourcePage?: number;
      }> = [];

      if (priorQuizIds.length > 0) {
        const { data: priorQs } = await admin
          .from("quiz_questions")
          .select("question, options, correct_index, source_page")
          .eq("user_id", userId)
          .in("quiz_id", priorQuizIds)
          .limit(120);

        existingQuestions = (
          (priorQs as Array<{
            question: string;
            options: string[];
            correct_index: number;
            source_page: number;
          }> | null) ?? []
        ).map((row) => ({
          question: row.question,
          correctAnswer: Array.isArray(row.options)
            ? row.options[row.correct_index]
            : undefined,
          sourcePage: row.source_page,
        }));
      }

      // Adaptive Quizzing: analyze recent quiz attempt accuracy per page
      let adaptiveGuidance: string | null = null;
      if (priorQuizIds.length > 0) {
        const [{ data: priorAttempts }, { data: priorQMeta }] = await Promise.all([
          admin
            .from("quiz_attempts")
            .select("answers")
            .eq("user_id", userId)
            .in("quiz_id", priorQuizIds)
            .order("completed_at", { ascending: false })
            .limit(8),
          admin
            .from("quiz_questions")
            .select("id, question, source_page")
            .eq("user_id", userId)
            .in("quiz_id", priorQuizIds)
            .limit(150),
        ]);

        const metaMap = new Map(
          ((priorQMeta as Array<{ id: string; question: string; source_page: number }> | null) ?? []).map(
            (m) => [m.id, m]
          )
        );
        const stats: Array<{ source_page: number; question: string; is_correct: boolean }> = [];
        for (const att of (priorAttempts as Array<{ answers?: Array<{ question_id: string; is_correct: boolean }> }> | null) ?? []) {
          for (const ans of att.answers ?? []) {
            const meta = metaMap.get(ans.question_id);
            if (meta) {
              stats.push({
                source_page: meta.source_page,
                question: meta.question,
                is_correct: Boolean(ans.is_correct),
              });
            }
          }
        }
        adaptiveGuidance = buildAdaptiveQuizGuidance(stats);
      }

      return await generateQuizFromPages({
        courseTitle: extracted.courseTitle,
        fileName: extracted.fileName,
        pageCount: extracted.pageCount,
        pages: extracted.pages,
        questionCount,
        existingQuestions,
        adaptiveGuidance,
        onBatchProgress: async (completed, target) => {
          const pct = Math.min(85, 55 + Math.round((completed / target) * 30));
          await admin
            .from("generation_jobs")
            .update({
              progress: pct,
              stage_message: `Generated ${completed} of ${target} quiz questions...`,
            })
            .eq("id", jobId)
            .eq("user_id", userId);
        },
      });
    });

    const savedQuiz = await step.run("save-quiz", async () => {
      const admin = createAdminClient();

      await admin
        .from("generation_jobs")
        .update({
          status: "validating",
          progress: 85,
          stage_message: `Saving ${generated.quiz.questions.length} validated quiz questions...`,
          model_used: generated.modelUsed,
          attempts: generated.attempts,
        })
        .eq("id", jobId)
        .eq("user_id", userId);

      const { data: quizRow, error: quizError } = await admin
        .from("quizzes")
        .insert({
          user_id: userId,
          course_id: courseId,
          document_id: documentId,
          title: generated.quiz.title,
          question_count: generated.quiz.questions.length,
        })
        .select("id")
        .single();

      if (quizError || !quizRow) {
        throw new Error(`Failed to save quiz: ${quizError?.message ?? "unknown"}`);
      }

      const questionRows = generated.quiz.questions.map((q, index) => ({
        user_id: userId,
        quiz_id: quizRow.id,
        position: index,
        question: q.question,
        options: q.options,
        correct_index: q.correct_index,
        explanation: q.explanation,
        source_page: q.source_page,
      }));

      const { error: qError } = await admin
        .from("quiz_questions")
        .insert(questionRows);

      if (qError) {
        await admin.from("quizzes").delete().eq("id", quizRow.id);
        throw new Error(`Failed to save quiz questions: ${qError.message}`);
      }

      await admin
        .from("generation_jobs")
        .update({
          status: "completed",
          progress: 100,
          stage_message: `Created quiz with ${questionRows.length} questions`,
          result_count: questionRows.length,
          result_id: quizRow.id,
          model_used: generated.modelUsed,
          attempts: generated.attempts,
          error_message: null,
          completed_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", userId);

      return { quizId: quizRow.id, count: questionRows.length };
    });

    return { jobId, ...savedQuiz, modelUsed: generated.modelUsed };
  }
);
