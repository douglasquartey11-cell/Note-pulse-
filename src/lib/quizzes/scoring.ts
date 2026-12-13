import { z } from "zod";

export const submitQuizAttemptSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid("Invalid question ID."),
        selectedIndex: z.number().int().min(0).max(3),
      })
    )
    .min(1, "Submit at least one answer."),
});

export interface GradeableQuestion {
  id: string;
  correct_index: 0 | 1 | 2 | 3;
}

export interface GradedAnswerRecord {
  question_id: string;
  selected_index: number;
  is_correct: boolean;
}

export interface QuizGradeResult {
  score: number;
  totalQuestions: number;
  percentage: number;
  gradedAnswers: GradedAnswerRecord[];
}

export function gradeQuizSubmission(
  questions: GradeableQuestion[],
  submitted: Array<{ questionId: string; selectedIndex: number }>
): QuizGradeResult {
  const submittedMap = new Map<string, number>();
  for (const item of submitted) {
    submittedMap.set(item.questionId, item.selectedIndex);
  }

  let score = 0;
  const gradedAnswers: GradedAnswerRecord[] = questions.map((q) => {
    const selected = submittedMap.get(q.id) ?? -1;
    const isCorrect = selected === q.correct_index;
    if (isCorrect) score += 1;
    return {
      question_id: q.id,
      selected_index: selected,
      is_correct: isCorrect,
    };
  });

  const totalQuestions = questions.length;
  const percentage =
    totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;

  return {
    score,
    totalQuestions,
    percentage,
    gradedAnswers,
  };
}
