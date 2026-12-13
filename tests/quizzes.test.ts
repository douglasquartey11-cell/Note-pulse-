import { describe, expect, it } from "vitest";
import { buildQuizBatchSchema } from "@/lib/ai/schemas";
import {
  gradeQuizSubmission,
  submitQuizAttemptSchema,
} from "@/lib/quizzes/scoring";

describe("quiz AI schema validation", () => {
  const sampleQuestion = (overrides = {}) => ({
    question: "Where does glycolysis occur within the cell?",
    options: ["Cytoplasm", "Mitochondrial matrix", "Nucleus", "Golgi apparatus"],
    correct_index: 0,
    explanation:
      "Lecture page 4 states glycolysis takes place in the cytoplasm.",
    source_page: 4,
    ...overrides,
  });

  it("accepts a valid quiz batch within the document page limit", () => {
    const schema = buildQuizBatchSchema(10);
    const parsed = schema.safeParse({
      title: "Cellular Respiration Checkpoint",
      questions: [
        sampleQuestion(),
        sampleQuestion({ source_page: 6 }),
        sampleQuestion({ source_page: 10 }),
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts a 30-question quiz batch within the document page limit", () => {
    const schema = buildQuizBatchSchema(30);
    const parsed = schema.safeParse({
      title: "Full Exam Review",
      questions: Array.from({ length: 30 }, (_, idx) =>
        sampleQuestion({
          question: `Question ${idx + 1}: Where does glycolysis occur?`,
          source_page: (idx % 30) + 1,
        })
      ),
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects duplicate options and out-of-bounds source pages", () => {
    const schema = buildQuizBatchSchema(8);

    const dupOpts = schema.safeParse({
      title: "Bad Quiz",
      questions: [
        sampleQuestion({ options: ["ATP", "atp", "NADH", "FAD"] }),
        sampleQuestion(),
        sampleQuestion(),
      ],
    });
    expect(dupOpts.success).toBe(false);

    const badPage = schema.safeParse({
      title: "Bad Page Quiz",
      questions: [
        sampleQuestion({ source_page: 9 }),
        sampleQuestion(),
        sampleQuestion(),
      ],
    });
    expect(badPage.success).toBe(false);
  });
});

describe("quiz grading and attempt validation", () => {
  it("grades submissions deterministically and computes percentages", () => {
    const questions = [
      { id: "11111111-1111-4111-8111-111111111111", correct_index: 0 as const },
      { id: "22222222-2222-4222-8222-222222222222", correct_index: 2 as const },
      { id: "33333333-3333-4333-8333-333333333333", correct_index: 3 as const },
      { id: "44444444-4444-4444-8444-444444444444", correct_index: 1 as const },
    ];

    const result = gradeQuizSubmission(questions, [
      { questionId: questions[0].id, selectedIndex: 0 },
      { questionId: questions[1].id, selectedIndex: 1 },
      { questionId: questions[2].id, selectedIndex: 3 },
      // question 4 omitted -> treated as incorrect (-1)
    ]);

    expect(result.score).toBe(2);
    expect(result.totalQuestions).toBe(4);
    expect(result.percentage).toBe(50);
    expect(result.gradedAnswers.map((a) => a.is_correct)).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("validates attempt submission payloads", () => {
    expect(
      submitQuizAttemptSchema.safeParse({
        answers: [
          {
            questionId: "11111111-1111-4111-8111-111111111111",
            selectedIndex: 2,
          },
        ],
      }).success
    ).toBe(true);

    expect(
      submitQuizAttemptSchema.safeParse({
        answers: [
          {
            questionId: "11111111-1111-4111-8111-111111111111",
            selectedIndex: 5,
          },
        ],
      }).success
    ).toBe(false);
  });
});
