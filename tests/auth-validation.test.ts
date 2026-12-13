import { describe, expect, it } from "vitest";
import {
  isAuthPath,
  isProtectedPath,
  sanitizeRedirectPath,
  signInSchema,
  signUpSchema,
} from "@/lib/auth/validation";
import {
  getAiProvider,
  getAnthropicModel,
  getDailyGenerationLimit,
  getGeminiModel,
} from "@/lib/env";

describe("auth validation", () => {
  it("accepts valid sign-up input including Unicode names", () => {
    const result = signUpSchema.safeParse({
      fullName: "Chloé Müller-佐藤",
      email: "student@university.edu",
      password: "strong-password-123",
    });
    expect(result.success).toBe(true);
  });

  it("rejects short passwords and invalid emails on sign-up", () => {
    const result = signUpSchema.safeParse({
      fullName: "Alex",
      email: "not-an-email",
      password: "short",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.map((i) => i.path[0]);
      expect(fields).toContain("email");
      expect(fields).toContain("password");
    }
  });

  it("validates sign-in input", () => {
    expect(
      signInSchema.safeParse({
        email: "user@example.com",
        password: "secret",
      }).success
    ).toBe(true);
    expect(
      signInSchema.safeParse({
        email: "user@example.com",
        password: "",
      }).success
    ).toBe(false);
  });
});

describe("route guards and redirect sanitization", () => {
  it("identifies protected and auth routes accurately", () => {
    expect(isProtectedPath("/dashboard")).toBe(true);
    expect(isProtectedPath("/courses/123")).toBe(true);
    expect(isProtectedPath("/flashcards")).toBe(true);
    expect(isProtectedPath("/study")).toBe(true);
    expect(isProtectedPath("/quizzes/abc")).toBe(true);
    expect(isProtectedPath("/schedule")).toBe(true);
    expect(isProtectedPath("/")).toBe(false);
    expect(isProtectedPath("/login")).toBe(false);
    expect(isProtectedPath("/api/inngest")).toBe(false);

    expect(isAuthPath("/login")).toBe(true);
    expect(isAuthPath("/signup")).toBe(true);
    expect(isAuthPath("/dashboard")).toBe(false);
  });

  it("blocks open redirects while preserving safe internal paths", () => {
    expect(sanitizeRedirectPath("/courses/42")).toBe("/courses/42");
    expect(sanitizeRedirectPath("/study?courseId=1")).toBe("/study?courseId=1");
    expect(sanitizeRedirectPath("//evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("https://evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath("/\\evil.com")).toBe("/dashboard");
    expect(sanitizeRedirectPath(null)).toBe("/dashboard");
  });
});

describe("environment defaults", () => {
  it("defaults ANTHROPIC_MODEL to claude-sonnet-5-5", () => {
    const prev = process.env.ANTHROPIC_MODEL;
    delete process.env.ANTHROPIC_MODEL;
    expect(getAnthropicModel()).toBe("claude-sonnet-5-5");
    process.env.ANTHROPIC_MODEL = "claude-opus-4-6";
    expect(getAnthropicModel()).toBe("claude-opus-4-6");
    if (prev === undefined) delete process.env.ANTHROPIC_MODEL;
    else process.env.ANTHROPIC_MODEL = prev;
  });

  it("defaults DAILY_GENERATION_LIMIT to 50", () => {
    const prev = process.env.DAILY_GENERATION_LIMIT;
    delete process.env.DAILY_GENERATION_LIMIT;
    expect(getDailyGenerationLimit()).toBe(50);
    process.env.DAILY_GENERATION_LIMIT = "25";
    expect(getDailyGenerationLimit()).toBe(25);
    if (prev === undefined) delete process.env.DAILY_GENERATION_LIMIT;
    else process.env.DAILY_GENERATION_LIMIT = prev;
  });

  it("defaults GEMINI_MODEL to gemini-4-hydrogen and auto-selects Gemini when GEMINI_API_KEY is set", () => {
    const prevProvider = process.env.AI_PROVIDER;
    const prevGeminiKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    const prevGeminiModel = process.env.GEMINI_MODEL;

    delete process.env.AI_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_MODEL;

    expect(getGeminiModel()).toBe("gemini-4-hydrogen");
    expect(getAiProvider()).toBe("anthropic");

    process.env.GEMINI_API_KEY = "AIza-test-key";
    expect(getAiProvider()).toBe("gemini");

    process.env.AI_PROVIDER = "anthropic";
    expect(getAiProvider()).toBe("anthropic");

    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    if (prevGoogleKey === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogleKey;
    if (prevGeminiModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevGeminiModel;
  });
});
