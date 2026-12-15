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

export interface TutorCitation {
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
