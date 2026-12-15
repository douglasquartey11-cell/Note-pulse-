import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractLecturePages } from "@/lib/pdf/extract";
import {
  generateFlashcardsFromPages,
  generateQuizFromPages,
} from "@/lib/ai/claude";
import { buildAdaptiveQuizGuidance } from "@/lib/exams/readiness";

export interface FlashcardPipelineInput {
  jobId: string;
  userId: string;
  courseId: string;
  documentId: string;
  targetCount?: number;
}

export interface QuizPipelineInput {
  jobId: string;
  userId: string;
  courseId: string;
  documentId: string;
  questionCount?: number;
}

/**
 * Local-dev fallback runner when Inngest Dev Server is not running yet.
 * Executes the exact same server-only extract -> Claude -> Zod+retry -> save steps
 * while updating `generation_jobs` progress and error states live.
 */
export async function runFlashcardPipelineLocal(
  input: FlashcardPipelineInput
): Promise<void> {
  const { jobId, userId, courseId, documentId, targetCount } = input;
  const admin = createAdminClient();

  try {
    await admin
      .from("generation_jobs")
      .update({
        status: "extracting",
        progress: 20,
        stage_message: "Extracting text from lecture pages/slides...",
        started_at: new Date().toISOString(),
        error_message: null,
      })
      .eq("id", jobId)
      .eq("user_id", userId);

    const [{ data: doc, error: docError }, { data: course }] =
      await Promise.all([
        admin
          .from("documents")
          .select("id, file_name, storage_path")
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
      throw new Error("Lecture file record not found for this user.");
    }

    const { data: blob, error: downloadError } = await admin.storage
      .from("lecture-pdfs")
      .download(doc.storage_path);

    if (downloadError || !blob) {
      throw new Error("Could not download lecture file from private storage.");
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const extracted = await extractLecturePages(bytes);

    await admin
      .from("generation_jobs")
      .update({
        status: "generating",
        progress: 55,
        stage_message: `Generating flashcards from ${extracted.pageCount} pages/slides...`,
      })
      .eq("id", jobId)
      .eq("user_id", userId);

    const generated = await generateFlashcardsFromPages({
      courseTitle: course?.title ?? "Course",
      fileName: doc.file_name,
      pageCount: extracted.pageCount,
      pages: extracted.pages,
      targetCount,
    });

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
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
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
        .eq("id", jobId)
        .eq("user_id", userId),
      admin
        .from("documents")
        .update({
          status: "failed",
          error_message: message,
        })
        .eq("id", documentId)
        .eq("user_id", userId),
    ]);
  }
}

export async function runQuizPipelineLocal(
  input: QuizPipelineInput
): Promise<void> {
  const { jobId, userId, courseId, documentId, questionCount } = input;
  const admin = createAdminClient();

  try {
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
          .select("id, file_name, storage_path")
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
      throw new Error("Lecture file record not found for this user.");
    }

    const { data: blob, error: downloadError } = await admin.storage
      .from("lecture-pdfs")
      .download(doc.storage_path);

    if (downloadError || !blob) {
      throw new Error("Could not download lecture file from private storage.");
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const extracted = await extractLecturePages(bytes);

    await admin
      .from("generation_jobs")
      .update({
        status: "generating",
        progress: 55,
        stage_message: `Writing multiple-choice questions from ${extracted.pageCount} pages/slides...`,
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

    // Adaptive Quizzing: analyze recent quiz attempt answers on this document/course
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

    const generated = await generateQuizFromPages({
      courseTitle: course?.title ?? "Course",
      fileName: doc.file_name,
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
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Quiz generation failed unexpectedly.";

    await admin
      .from("generation_jobs")
      .update({
        status: "failed",
        stage_message: "Quiz generation failed",
        error_message: message,
        completed_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", userId);
  }
}
