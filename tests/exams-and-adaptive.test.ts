import { describe, expect, it } from "vitest";
import {
  buildAdaptiveQuizGuidance,
  computeDaysUntilExam,
  computeExamReadiness,
  gradeMockExam,
  type MockExamQuestion,
} from "@/lib/exams/readiness";
import { isProtectedPath } from "@/lib/auth/validation";

describe("Stage 3: Exam Readiness, Mock Exam Grading & Adaptive Quizzing", () => {
  it("computes days until exam accurately from UTC dates", () => {
    const now = new Date("2026-05-01T10:00:00Z");
    expect(computeDaysUntilExam("2026-05-09", now)).toBe(8);
    expect(computeDaysUntilExam("2026-05-01", now)).toBe(0);
    expect(computeDaysUntilExam(null, now)).toBeNull();
  });

  it("calculates Exam Readiness and classifies Strong / Needs Work / Critical topics", () => {
    const now = new Date("2026-05-01T10:00:00Z");
    const readiness = computeExamReadiness({
      courseId: "course-1",
      courseTitle: "Control Systems",
      examDate: "2026-05-08",
      availableDailyMinutes: 60,
      documents: [
        { id: "doc-1", file_name: "Circuit_Analysis.pdf", module_label: "Week 1" },
        { id: "doc-2", file_name: "Fourier_Series.pdf", module_label: "Week 2" },
        { id: "doc-3", file_name: "Laplace_Transform.pdf", module_label: "Week 3" },
      ],
      flashcards: [
        // doc-1: strong (2 mastered cards)
        { document_id: "doc-1", state: 2, reps: 4, lapses: 0, stability: 12, due_at: "2026-05-15T00:00:00Z" },
        { document_id: "doc-1", state: 2, reps: 3, lapses: 0, stability: 8, due_at: "2026-05-12T00:00:00Z" },
        // doc-2: needs work (1 mastered, 1 learning)
        { document_id: "doc-2", state: 2, reps: 2, lapses: 1, stability: 4, due_at: "2026-05-02T00:00:00Z" },
        { document_id: "doc-2", state: 1, reps: 1, lapses: 0, stability: 1, due_at: "2026-05-01T00:00:00Z" },
        // doc-3: no cards yet -> critical
      ],
      quizAttempts: [{ score: 16, total_questions: 20 }],
      mockExams: [{ score: 14, total_questions: 20 }],
      now,
    });

    expect(readiness.daysRemaining).toBe(7);
    expect(readiness.topicCoveragePct).toBe(67);
    expect(readiness.quizAccuracyPct).toBe(80);
    expect(readiness.mockExamAveragePct).toBe(70);
    expect(readiness.readinessPct).toBeGreaterThanOrEqual(60);
    expect(readiness.readinessPct).toBeLessThanOrEqual(85);
    expect(readiness.strongTopics.map((t) => t.name)).toContain("Week 1: Circuit_Analysis");
    expect(readiness.needsWorkTopics.map((t) => t.name)).toContain("Week 2: Fourier_Series");
    expect(readiness.criticalTopics.map((t) => t.name)).toContain("Week 3: Laplace_Transform");
    expect(readiness.recommendedDailyMinutes).toBeGreaterThanOrEqual(20);
  });

  it("grades MCQ, True/False, Short Answer, and Calculation questions accurately", () => {
    const questions: MockExamQuestion[] = [
      {
        id: "q1",
        position: 1,
        question_type: "mcq",
        topic: "Circuits",
        question: "What does Ohm's Law state?",
        options: ["V = IR", "P = IV", "F = ma", "E = mc^2"],
        correct_index: 0,
        correct_answer: "V = IR",
        explanation: "Voltage equals current times resistance.",
        source_page: 2,
      },
      {
        id: "q2",
        position: 2,
        question_type: "true_false",
        topic: "Circuits",
        question: "Kirchhoff's Current Law states current entering a node equals current leaving.",
        options: ["True", "False"],
        correct_index: 0,
        correct_answer: "True",
        explanation: "Charge conservation at a node.",
        source_page: 4,
      },
      {
        id: "q3",
        position: 3,
        question_type: "short_answer",
        topic: "Laplace",
        question: "Why do we use the Laplace transform in control systems?",
        correct_answer: "It converts linear differential equations into algebraic equations in the s-domain.",
        expected_keywords: ["differential", "algebraic", "s-domain"],
        explanation: "Algebraic manipulation simplifies transfer function analysis.",
        source_page: 9,
      },
      {
        id: "q4",
        position: 4,
        question_type: "calculation",
        topic: "Laplace",
        question: "Find the current for V = 12 V and R = 4 Ω.",
        correct_answer: "3 A",
        expected_keywords: ["3", "3 A"],
        explanation: "I = V / R = 12 / 4 = 3 A.",
        source_page: 3,
      },
    ];

    const result = gradeMockExam(questions, {
      q1: { selectedIndex: 0 }, // correct
      q2: { selectedIndex: 1 }, // wrong
      q3: { textAnswer: "Converts differential equations into algebraic form in s-domain." }, // correct
      q4: { textAnswer: "I = 12/4 = 3 A" }, // correct
    });

    expect(result.score).toBe(3);
    expect(result.totalQuestions).toBe(4);
    expect(result.accuracyPct).toBe(75);
    expect(result.strongTopics).toContain("Laplace");
    expect(result.weakTopics).toContain("Circuits");
    expect(result.recommendedRevision.length).toBeGreaterThan(0);
  });

  it("builds Adaptive Quiz guidance emphasizing weak pages and advancing strong pages", () => {
    const guidance = buildAdaptiveQuizGuidance([
      { source_page: 4, question: "Q1", is_correct: false },
      { source_page: 4, question: "Q2", is_correct: false },
      { source_page: 9, question: "Q3", is_correct: true },
      { source_page: 9, question: "Q4", is_correct: true },
      { source_page: 9, question: "Q5", is_correct: true },
    ]);

    expect(guidance).not.toBeNull();
    expect(guidance).toContain("pages 4");
    expect(guidance).toContain("pages 9");
    expect(guidance).toContain("ADAPTIVE DIFFICULTY GUIDANCE");
  });

  it("protects /exams route behind authentication", () => {
    expect(isProtectedPath("/exams")).toBe(true);
    expect(isProtectedPath("/exams/abc")).toBe(true);
  });
});
