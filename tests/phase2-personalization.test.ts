import { describe, expect, it } from "vitest";
import { interleaveQuestionsByTopic } from "@/lib/learning/interleave";
import { EXPLANATION_LEVELS, TUTOR_QUICK_ACTIONS } from "@/lib/tutor/modes";
import { isProtectedPath } from "@/lib/auth/validation";

describe("Phase 2: Socratic Tutor, 6 Explanation Levels, Interleaved Practice & Focus Sessions", () => {
  it("provides all 8 student-first Socratic tutor quick actions", () => {
    expect(TUTOR_QUICK_ACTIONS).toHaveLength(8);
    const labels = TUTOR_QUICK_ACTIONS.map((a) => a.label);
    expect(labels).toContain("Teach me this topic");
    expect(labels).toContain("Explain simply");
    expect(labels).toContain("Give me an analogy");
    expect(labels).toContain("Show me an example");
    expect(labels).toContain("Show the mathematics");
    expect(labels).toContain("Test me");
    expect(labels).toContain("Help me solve this");
    expect(labels).toContain("I don't understand");
  });

  it("provides all 6 Explanation Levels including Mathematical and Test Me", () => {
    expect(EXPLANATION_LEVELS.map((l) => l.value)).toEqual([
      "simple",
      "detailed",
      "analogy",
      "worked_example",
      "mathematical",
      "test_me",
    ]);
  });

  it("interleaves questions across topics so consecutive questions mix concepts", () => {
    const input = [
      { id: "1", topic: "Transfer Functions" },
      { id: "2", topic: "Transfer Functions" },
      { id: "3", topic: "Transfer Functions" },
      { id: "4", topic: "Stability" },
      { id: "5", topic: "Stability" },
      { id: "6", topic: "Root Locus" },
      { id: "7", topic: "Root Locus" },
    ];

    const mixed = interleaveQuestionsByTopic(input, 6);
    expect(mixed).toHaveLength(6);
    // First 3 should cover all 3 distinct topics before repeating
    expect(new Set(mixed.slice(0, 3).map((q) => q.topic)).size).toBe(3);
    // No adjacent items share the same topic
    for (let i = 1; i < mixed.length; i++) {
      expect(mixed[i].topic).not.toBe(mixed[i - 1].topic);
    }
  });

  it("protects /session behind authentication middleware", () => {
    expect(isProtectedPath("/session")).toBe(true);
  });
});
