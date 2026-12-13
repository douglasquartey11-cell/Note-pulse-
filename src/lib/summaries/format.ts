import type { DocumentSummaryRecord } from "@/types/database";

export function formatSummaryAsMarkdown(summary: DocumentSummaryRecord): string {
  const unitPlural = `${summary.unit_label}${summary.page_count === 1 ? "" : "s"}`;
  const lines: string[] = [
    `# ${summary.title}`,
    "",
    `> Source: **${summary.source_name}** (${summary.page_count} ${unitPlural}) · Model: \`${summary.model_used}\``,
    "",
    "## Overview",
    "",
    summary.overview,
    "",
  ];

  if (summary.key_takeaways.length > 0) {
    lines.push("## Key Takeaways", "");
    for (const takeaway of summary.key_takeaways) {
      lines.push(`- ${takeaway}`);
    }
    lines.push("");
  }

  if (summary.sections.length > 0) {
    lines.push("## Detailed Breakdown", "");
    for (const sec of summary.sections) {
      lines.push(`### ${sec.heading} (${sec.page_range})`, "", sec.summary, "");
      for (const pt of sec.key_points) {
        lines.push(`- ${pt}`);
      }
      lines.push("");
    }
  }

  if (summary.calculations && summary.calculations.length > 0) {
    lines.push("## Formulas & Worked Calculations", "");
    for (const calc of summary.calculations) {
      const cite = calc.source_page
        ? ` *(${summary.unit_label} ${calc.source_page})*`
        : "";
      lines.push(`### ${calc.title}${cite}`, "", `\`${calc.formula}\``, "");
      if (calc.variables && calc.variables.length > 0) {
        for (const v of calc.variables) {
          const unit = v.unit ? ` (${v.unit})` : "";
          lines.push(`- **${v.symbol}**: ${v.meaning}${unit}`);
        }
        lines.push("");
      }
      calc.steps.forEach((step, idx) => {
        lines.push(`${idx + 1}. ${step}`);
      });
      lines.push("", `**Result:** ${calc.result}`, "");
    }
  }

  if (summary.key_terms.length > 0) {
    lines.push("## Key Terms & Concepts", "");
    for (const item of summary.key_terms) {
      const cite = item.source_page ? ` *(${summary.unit_label} ${item.source_page})*` : "";
      lines.push(`- **${item.term}**${cite}: ${item.definition}`);
    }
    lines.push("");
  }

  if (summary.study_questions.length > 0) {
    lines.push("## Self-Check Study Questions", "");
    summary.study_questions.forEach((item, idx) => {
      lines.push(`${idx + 1}. **${item.question}**`);
      lines.push(`   - *Hint:* ${item.hint}`);
    });
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}
