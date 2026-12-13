import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { generateFlashcardsJob } from "@/inngest/functions/generate-flashcards";
import { generateQuizJob } from "@/inngest/functions/generate-quiz";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [generateFlashcardsJob, generateQuizJob],
});
