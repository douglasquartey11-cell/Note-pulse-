import { describe, expect, it } from "vitest";
import {
  TEACHING_MODES,
  formatDefinitionsMarkdown,
  formatFormulaSheetMarkdown,
} from "@/lib/tutor/modes";
import { isProtectedPath } from "@/lib/auth/validation";

describe("Stage 2: AI Study Tutor & Study Artifacts helpers", () => {
  it("defines all 5 teaching modes with labels and descriptions", () => {
    const values = TEACHING_MODES.map((m) => m.value);
    expect(values).toEqual([
      "professor",
      "beginner",
      "exam",
      "buddy",
      "socratic",
    ]);
    for (const mode of TEACHING_MODES) {
      expect(mode.label.length).toBeGreaterThan(3);
      expect(mode.shortLabel.length).toBeGreaterThan(2);
      expect(mode.description.length).toBeGreaterThan(15);
    }
  });

  it("formats a formula sheet cleanly to Markdown with variables and units", () => {
    const md = formatFormulaSheetMarkdown(
      {
        title: "Control Systems Formula Sheet",
        formulas: [
          {
            name: "Natural Frequency",
            formula: "ωn = √(k / m)",
            meaning: "Undamped natural angular frequency of a second-order system.",
            variables: [
              { symbol: "k", meaning: "Spring stiffness", unit: "N/m" },
              { symbol: "m", meaning: "Mass", unit: "kg" },
            ],
            explanation: "Use to determine oscillation frequency before damping.",
            source_page: 12,
          },
        ],
      },
      "Week4_Control.pptx"
    );

    expect(md).toContain("# Control Systems Formula Sheet");
    expect(md).toContain("_Source: Week4_Control.pptx_");
    expect(md).toContain("## Natural Frequency (Page/Slide 12)");
    expect(md).toContain("`ωn = √(k / m)`");
    expect(md).toContain("- `k`: Spring stiffness _(N/m)_");
    expect(md).toContain("**When to use it:**");
  });

  it("handles empty formula sheets gracefully in Markdown export", () => {
    const md = formatFormulaSheetMarkdown({
      title: "History Notes",
      formulas: [],
    });
    expect(md).toContain("# History Notes");
    expect(md).toContain("No mathematical equations were found");
  });

  it("formats key definitions cleanly to Markdown", () => {
    const md = formatDefinitionsMarkdown(
      {
        title: "Circuit Analysis Definitions",
        definitions: [
          {
            term: "Kirchhoff's Voltage Law (KVL)",
            definition: "The algebraic sum of all voltages around any closed loop is zero.",
            example: "In a series RC circuit, Vs - VR - VC = 0.",
            source_page: 5,
          },
        ],
      },
      "Week2_Circuits.pdf"
    );

    expect(md).toContain("# Circuit Analysis Definitions");
    expect(md).toContain("## Kirchhoff's Voltage Law (KVL) (Page/Slide 5)");
    expect(md).toContain("**Example:** In a series RC circuit, Vs - VR - VC = 0.");
  });

  it("protects /tutor route behind authentication middleware", () => {
    expect(isProtectedPath("/tutor")).toBe(true);
    expect(isProtectedPath("/tutor/history")).toBe(true);
  });
});
