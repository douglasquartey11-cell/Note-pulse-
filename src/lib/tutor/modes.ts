import type { TeachingMode } from "@/types/database";

export interface TeachingModeMeta {
  value: TeachingMode;
  label: string;
  shortLabel: string;
  description: string;
}

export const TEACHING_MODES: TeachingModeMeta[] = [
  {
    value: "professor",
    label: "Professor Mode",
    shortLabel: "Professor",
    description: "Rigorous academic depth with exact terminology and logical steps.",
  },
  {
    value: "beginner",
    label: "Beginner Mode",
    shortLabel: "Beginner",
    description: "Plain language, clear analogies, and zero unnecessary jargon.",
  },
  {
    value: "exam",
    label: "Exam Mode",
    shortLabel: "Exam",
    description: "High-yield definitions, formulas to memorize, and common exam traps.",
  },
  {
    value: "buddy",
    label: "Study Buddy",
    shortLabel: "Study Buddy",
    description: "Warm, encouraging, conversational walk-through of your notes.",
  },
  {
    value: "socratic",
    label: "Socratic Mode",
    shortLabel: "Socratic",
    description: "Hints and guiding questions so you reason out the answer yourself.",
  },
];

export type ExplanationLevel =
  | "simple"
  | "detailed"
  | "analogy"
  | "worked_example"
  | "mathematical"
  | "test_me";

export const EXPLANATION_LEVELS: Array<{
  value: ExplanationLevel;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "simple",
    label: "Simple Explanation",
    shortLabel: "Simple",
    description: "Clear plain-language intuition without heavy jargon.",
  },
  {
    value: "detailed",
    label: "Detailed Explanation",
    shortLabel: "Detailed",
    description: "Thorough academic breakdown with key mechanisms and edge cases.",
  },
  {
    value: "analogy",
    label: "Analogy",
    shortLabel: "Analogy",
    description: "Memorable everyday analogy that builds intuitive understanding.",
  },
  {
    value: "worked_example",
    label: "Worked Example",
    shortLabel: "Worked Example",
    description: "Step-by-step practical or numerical walkthrough.",
  },
  {
    value: "mathematical",
    label: "Mathematical Explanation",
    shortLabel: "Mathematical",
    description: "Equations, derivations, symbols, and units explained step-by-step.",
  },
  {
    value: "test_me",
    label: "Test Me",
    shortLabel: "Test Me",
    description: "Brief guidance plus a quick self-check question.",
  },
];

export const TUTOR_QUICK_ACTIONS: Array<{
  label: string;
  mode: TeachingMode;
  promptTemplate: string;
}> = [
  {
    label: "Teach me this topic",
    mode: "socratic",
    promptTemplate:
      "Teach me the core topic in these notes step by step, checking my understanding along the way.",
  },
  {
    label: "Explain simply",
    mode: "beginner",
    promptTemplate: "Explain the main concept in these notes simply with zero jargon.",
  },
  {
    label: "Give me an analogy",
    mode: "beginner",
    promptTemplate:
      "Give me a clear real-world analogy for the hardest concept in these notes.",
  },
  {
    label: "Show me an example",
    mode: "professor",
    promptTemplate:
      "Walk me through a concrete worked example grounded in these notes.",
  },
  {
    label: "Show the mathematics",
    mode: "professor",
    promptTemplate:
      "Show the key equations and mathematical reasoning from these notes step by step.",
  },
  {
    label: "Test me",
    mode: "socratic",
    promptTemplate:
      "Ask me one probing question from these notes to test my understanding — don't reveal the answer yet.",
  },
  {
    label: "Help me solve this",
    mode: "socratic",
    promptTemplate:
      "Guide me step by step with hints to solve a typical exam problem from these notes.",
  },
  {
    label: "I don't understand",
    mode: "socratic",
    promptTemplate:
      "I don't understand the core idea in this lecture. Start from the basics and guide me with a simple question.",
  },
];

export interface TutorCitation {
  document_id?: string | null;
  document_name: string;
  page_number: number;
  excerpt: string;
}

export interface TutorMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: TutorCitation[];
  teaching_mode?: TeachingMode | null;
  confidence?: "high" | "medium" | "low";
  confidence_note?: string;
  follow_up_prompts?: string[];
  created_at: string;
}

export interface TutorConversationRecord {
  id: string;
  course_id: string | null;
  document_id: string | null;
  title: string;
  teaching_mode: TeachingMode;
  created_at: string;
  updated_at: string;
}

export interface ExplainThisPayload {
  concept: string;
  why_it_matters: string;
  example: string;
  remember: string;
  source: string;
  check_question?: {
    question: string;
    options: string[];
    correct_index: number;
    explanation: string;
  } | null;
}

export interface FormulaVariable {
  symbol: string;
  meaning: string;
  unit?: string | null;
}

export interface FormulaItem {
  name: string;
  formula: string;
  meaning: string;
  variables: FormulaVariable[];
  explanation: string;
  source_page: number;
}

export interface FormulaSheetPayload {
  title: string;
  formulas: FormulaItem[];
}

export interface KeyDefinitionItem {
  term: string;
  definition: string;
  example: string;
  source_page: number;
}

export interface KeyDefinitionsPayload {
  title: string;
  definitions: KeyDefinitionItem[];
}

export interface StudyArtifactRecord {
  id: string;
  user_id: string;
  course_id: string | null;
  document_id: string | null;
  artifact_type: "formula_sheet" | "key_definitions" | "past_paper_analysis";
  title: string;
  payload: FormulaSheetPayload | KeyDefinitionsPayload | Record<string, unknown>;
  model_used: string | null;
  created_at: string;
}

export function formatFormulaSheetMarkdown(
  sheet: FormulaSheetPayload,
  sourceName?: string
): string {
  const lines: string[] = [
    `# ${sheet.title}`,
    sourceName ? `_Source: ${sourceName}_` : "",
    "",
  ];

  if (sheet.formulas.length === 0) {
    lines.push("No mathematical equations were found in this document.");
    return lines.filter((line, idx) => idx > 0 || line !== "").join("\n");
  }

  for (const item of sheet.formulas) {
    lines.push(`## ${item.name} (Page/Slide ${item.source_page})`);
    lines.push("");
    lines.push(`\`${item.formula}\``);
    lines.push("");
    lines.push(`**Meaning:** ${item.meaning}`);
    if (item.variables.length > 0) {
      lines.push("");
      lines.push("**Variables:**");
      for (const v of item.variables) {
        const unitPart = v.unit ? ` _(${v.unit})_` : "";
        lines.push(`- \`${v.symbol}\`: ${v.meaning}${unitPart}`);
      }
    }
    lines.push("");
    lines.push(`**When to use it:** ${item.explanation}`);
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}

export function formatDefinitionsMarkdown(
  sheet: KeyDefinitionsPayload,
  sourceName?: string
): string {
  const lines: string[] = [
    `# ${sheet.title}`,
    sourceName ? `_Source: ${sourceName}_` : "",
    "",
  ];

  for (const def of sheet.definitions) {
    lines.push(`## ${def.term} (Page/Slide ${def.source_page})`);
    lines.push("");
    lines.push(def.definition);
    lines.push("");
    lines.push(`**Example:** ${def.example}`);
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}
