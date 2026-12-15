import { describe, expect, it } from "vitest";
import { buildQuizBatchSchema } from "@/lib/ai/schemas";
import {
  gradeQuizSubmission,
  submitQuizAttemptSchema,
} from "@/lib/quizzes/scoring";
import {
  isDuplicateQuizQuestion,
  partitionPagesForBatches,
} from "@/lib/quizzes/dedupe";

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

describe("quiz near-duplicate detection & batch page partitioning", () => {
  it("detects paraphrased duplicate questions and same-slide same-answer repeats while allowing distinct questions", () => {
    const existing = [
      {
        question:
          "When a step input is applied at t = 0.5 s, why does a dynamic system (such as an RC circuit) rise gradually instead of jumping instantaneously?",
        correctAnswer:
          "Because its internal state (stored charge) must build up over time.",
        sourcePage: 12,
      },
    ];

    // Paraphrased repeat of the same RC circuit concept -> flagged as duplicate
    expect(
      isDuplicateQuizQuestion(
        {
          question:
            "Why does an RC circuit dynamic system rise gradually instead of jumping instantaneously when a step input is applied?",
          correctAnswer: "Stored charge builds up over time.",
          sourcePage: 12,
        },
        existing
      )
    ).toBe(true);

    // Same slide & identical correct answer with different wording -> flagged as duplicate
    expect(
      isDuplicateQuizQuestion(
        {
          question:
            "What physical property prevents a capacitor voltage from changing instantaneously?",
          correctAnswer:
            "Because its internal state (stored charge) must build up over time.",
          sourcePage: 12,
        },
        existing
      )
    ).toBe(true);

    // Genuinely distinct question on a different concept/slide -> allowed
    expect(
      isDuplicateQuizQuestion(
        {
          question:
            "How is the time constant tau defined in terms of resistance R and capacitance C?",
          correctAnswer: "tau = R * C",
          sourcePage: 15,
        },
        existing
      )
    ).toBe(false);
  });

  it("partitions long decks into non-overlapping page slices per batch and keeps short decks intact", () => {
    const thirtySlides = Array.from({ length: 30 }, (_, i) => ({
      pageNumber: i + 1,
      text: `Slide ${i + 1}`,
    }));
    const slices = partitionPagesForBatches(thirtySlides, 3);
    expect(slices).toHaveLength(3);
    expect([slices[0].startPage, slices[0].endPage]).toEqual([1, 10]);
    expect([slices[1].startPage, slices[1].endPage]).toEqual([11, 20]);
    expect([slices[2].startPage, slices[2].endPage]).toEqual([21, 30]);

    const shortDeck = thirtySlides.slice(0, 4);
    const shortSlices = partitionPagesForBatches(shortDeck, 3);
    expect(shortSlices).toHaveLength(3);
    expect(shortSlices[0].pages).toHaveLength(4);
    expect(shortSlices[2].pages).toHaveLength(4);
  });
});
