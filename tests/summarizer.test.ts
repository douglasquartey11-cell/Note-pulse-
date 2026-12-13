import { describe, expect, it } from "vitest";
import { createZipArchive } from "@/lib/flashcards/zip";
import {
  extractEpubChapters,
  extractPlainTextBook,
  stripXhtmlToPlainText,
} from "@/lib/documents/epub";
import { buildDocumentSummarySchema } from "@/lib/ai/schemas";
import { PDFDocument } from "pdf-lib";
import { formatSummaryAsMarkdown } from "@/lib/summaries/format";
import {
  buildSummaryPdfBytes,
  buildSummaryPdfFileName,
  toPdfSafeText,
} from "@/lib/summaries/export-pdf";
import { sanitizeSvgMarkup } from "@/lib/summaries/svg-sanitize";
import { extractPptxSlides } from "@/lib/documents/pptx";
import { getGeminiSummaryModel } from "@/lib/env";

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("book / EPUB / text extraction for summarizer", () => {
  it("strips XHTML tags, scripts, and decodes entities cleanly", () => {
    const html = `
      <html><head><title>Ch1</title><style>.x{color:red}</style></head>
      <body>
        <h1>Chapter 1: Digital Logic</h1>
        <p>A multiplexer selects 1 of 2&amp;sup;n inputs &mdash; or 2^n lines.</p>
        <script>alert('ignore me')</script>
      </body></html>
    `;
    const plain = stripXhtmlToPlainText(html);
    expect(plain).toContain("Chapter 1: Digital Logic");
    expect(plain).toContain("A multiplexer selects");
    expect(plain).not.toContain("alert");
    expect(plain).not.toContain("color:red");
  });

  it("extracts EPUB chapters in OPF spine reading order", () => {
    const containerXml = `<?xml version="1.0"?>
      <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
        <rootfiles>
          <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
        </rootfiles>
      </container>`;

    const opfXml = `<?xml version="1.0"?>
      <package version="3.0">
        <manifest>
          <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
          <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
        </manifest>
        <spine>
          <itemref idref="ch1"/>
          <itemref idref="ch2"/>
        </spine>
      </package>`;

    const ch1 = `<html><body><h1>Chapter One</h1><p>Foundations of thermodynamics and conservation of energy across closed systems.</p></body></html>`;
    const ch2 = `<html><body><h1>Chapter Two</h1><p>Entropy increases in isolated systems according to the second law of thermodynamics.</p></body></html>`;

    const epubBytes = createZipArchive([
      { name: "META-INF/container.xml", data: encodeUtf8(containerXml) },
      { name: "OEBPS/content.opf", data: encodeUtf8(opfXml) },
      { name: "OEBPS/text/ch2.xhtml", data: encodeUtf8(ch2) },
      { name: "OEBPS/text/ch1.xhtml", data: encodeUtf8(ch1) },
    ]);

    const result = extractEpubChapters(epubBytes);
    expect(result.unitLabel).toBe("chapter");
    expect(result.pageCount).toBe(2);
    expect(result.pages[0].text).toContain("Chapter One");
    expect(result.pages[1].text).toContain("Chapter Two");
  });

  it("splits long plain-text books into numbered sections", () => {
    const para = "A".repeat(2000);
    const bytes = encodeUtf8(`${para}\n\n${para}\n\n${para}`);
    const extracted = extractPlainTextBook(bytes);
    expect(extracted.unitLabel).toBe("section");
    expect(extracted.pageCount).toBe(3);
  });
});

describe("Gemini 4 Neon summary model & schema validation", () => {
  it("defaults the summary model to gemini-4-neon", () => {
    const prev = process.env.GEMINI_SUMMARY_MODEL;
    delete process.env.GEMINI_SUMMARY_MODEL;
    expect(getGeminiSummaryModel()).toBe("gemini-4-neon");
    if (prev !== undefined) process.env.GEMINI_SUMMARY_MODEL = prev;
  });

  it("validates structured summaries and formats Markdown exports", () => {
    const schema = buildDocumentSummarySchema(120);
    const valid = schema.safeParse({
      title: "Introduction to Combinational Logic",
      overview:
        "This textbook explains how Boolean algebra maps directly to combinational circuits including multiplexers, decoders, and adders.",
      key_takeaways: [
        "A 2^n-to-1 multiplexer routes one of 2^n inputs using n select lines (Page 14).",
        "De Morgan's laws allow converting AND/OR networks into NAND-only circuits (Page 22).",
        "Karnaugh maps systematically minimize sum-of-products expressions (Page 35).",
      ],
      sections: [
        {
          heading: "Multiplexers and Demultiplexers",
          page_range: "Pages 12-20",
          summary:
            "Covers data selectors and distributors used to share communication channels efficiently.",
          key_points: [
            "Select lines determine which data input reaches the output.",
            "Demultiplexers perform the inverse routing operation.",
          ],
        },
      ],
      key_terms: [
        {
          term: "Multiplexer (MUX)",
          definition: "A combinational circuit that forwards one selected input line to a single output.",
          source_page: 14,
        },
      ],
      study_questions: [
        {
          question: "How many select lines are required for a 16-to-1 multiplexer?",
          hint: "Compute log2(16) as shown on Page 14.",
        },
      ],
    });

    expect(valid.success).toBe(true);
    if (!valid.success) return;

    const md = formatSummaryAsMarkdown({
      id: "11111111-1111-4111-8111-111111111111",
      user_id: "22222222-2222-4222-8222-222222222222",
      course_id: null,
      document_id: null,
      source_name: "Digital-Design.pdf",
      source_kind: "pdf",
      unit_label: "page",
      page_count: 120,
      depth: "comprehensive",
      model_used: "gemini-4-neon",
      created_at: "2026-12-12T00:00:00Z",
      ...valid.data,
    });

    expect(md).toContain("# Introduction to Combinational Logic");
    expect(md).toContain("`gemini-4-neon`");
    expect(md).toContain("## Key Terms & Concepts");
    expect(md).toContain("Multiplexer (MUX)");
  });

  it("validates worked calculations and sanitizes static SVG diagrams safely", () => {
    const cleanSvg = sanitizeSvgMarkup(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 340"><rect width="640" height="340" fill="#f6f8fc"/><line x1="100" y1="170" x2="300" y2="170" stroke="#0a6de4" stroke-width="3"/><text x="310" y="175">Va</text></svg>'
    );
    expect(cleanSvg).not.toBeNull();
    expect(cleanSvg).toContain("<line");

    // Must strip scripts & inline event handlers, and reject disallowed tags
    const stripped = sanitizeSvgMarkup(
      '<svg viewBox="0 0 200 100" onload="alert(1)"><script>alert(1)</script><circle cx="50" cy="50" r="20" onclick="evil()"/></svg>'
    );
    expect(stripped).not.toBeNull();
    expect(stripped).not.toContain("<script");
    expect(stripped).not.toContain("onload");
    expect(stripped).not.toContain("onclick");

    const schema = buildDocumentSummarySchema(20);
    const parsed = schema.safeParse({
      title: "Three-Phase Circuits",
      overview:
        "Explains balanced three-phase Wye and Delta connections, phase-to-line voltage relationships, and active/reactive power calculations.",
      key_takeaways: [
        "In a balanced Y-system, V_L = √3 × V_P (Slide 4).",
        "In a balanced Δ-system, I_L = √3 × I_P (Slide 8).",
        "Total three-phase real power is P = √3 × V_L × I_L × cos(φ) (Slide 12).",
      ],
      sections: [
        {
          heading: "Wye (Star) Configuration",
          page_range: "Slides 3-7",
          summary:
            "Derives line voltage magnitude and 30-degree phase shift from phase phasors separated by 120 degrees.",
          key_points: ["Line current equals phase current: I_L = I_P."],
        },
      ],
      calculations: [
        {
          title: "Balanced Wye Line Voltage",
          formula: "V_L = √3 × V_P",
          variables: [
            { symbol: "V_P", meaning: "Phase voltage", unit: "V" },
            { symbol: "V_L", meaning: "Line-to-line voltage", unit: "V" },
          ],
          steps: [
            "Given V_P = 240 V rms.",
            "Multiply by √3 ≈ 1.732: V_L = 1.732 × 240 V.",
          ],
          result: "V_L = 415.7 V rms",
          source_page: 4,
        },
      ],
      diagrams: [
        {
          title: "Balanced Three-Phase Phasor Diagram",
          caption: "Three phase voltages separated by 120 degrees.",
          svg_markup: cleanSvg!,
          source_page: 4,
        },
      ],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const md = formatSummaryAsMarkdown({
      id: "11111111-1111-4111-8111-111111111111",
      user_id: "22222222-2222-4222-8222-222222222222",
      course_id: null,
      document_id: null,
      source_name: "THREE-PHASE CIRCUITS.pptx",
      source_kind: "pptx",
      unit_label: "slide",
      page_count: 20,
      depth: "comprehensive",
      model_used: "gemini-4-neon",
      created_at: "2026-12-12T00:00:00Z",
      ...parsed.data,
    });
    expect(md).toContain("## Formulas & Worked Calculations");
    expect(md).toContain("V_L = √3 × V_P");
    expect(md).toContain("V_L = 415.7 V rms");
  });

  it("extracts embedded slide figures from PPTX presentations when includeImages is enabled", () => {
    const slideXml = `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Three-Phase Wye Connection Schematic and Phasor Diagram</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    const relsXml = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`;
    const fakePng = new Uint8Array(4000);
    fakePng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);

    const pptxBytes = createZipArchive([
      { name: "ppt/slides/slide1.xml", data: encodeUtf8(slideXml) },
      { name: "ppt/slides/_rels/slide1.xml.rels", data: encodeUtf8(relsXml) },
      { name: "ppt/media/image1.png", data: fakePng },
    ]);

    const extracted = extractPptxSlides(pptxBytes, {
      maxSlides: 300,
      includeImages: true,
    });
    expect(extracted.images).toHaveLength(1);
    expect(extracted.images[0].pageNumber).toBe(1);
    expect(extracted.images[0].mimeType).toBe("image/png");
    expect(extracted.images[0].dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(extracted.images[0].caption).toContain("Slide 1");
  });

  it("normalizes math/Greek symbols and exports a valid multi-section summary PDF", async () => {
    expect(toPdfSafeText("P = √3 × V_L · I_L · cos(θ) ≥ 12 Ω → 415 V")).toBe(
      "P = sqrt3 x V_L * I_L * cos(theta) >= 12 ohm -> 415 V"
    );
    expect(buildSummaryPdfFileName("Three-Phase Circuits & Power")).toBe(
      "three-phase-circuits-power-summary.pdf"
    );

    const bytes = await buildSummaryPdfBytes({
      id: "11111111-1111-4111-8111-111111111111",
      user_id: "22222222-2222-4222-8222-222222222222",
      course_id: null,
      document_id: null,
      source_name: "THREE-PHASE CIRCUITS.pptx",
      source_kind: "pptx",
      unit_label: "slide",
      page_count: 20,
      depth: "comprehensive",
      title: "Three-Phase Balanced AC Circuits",
      overview:
        "Comprehensive guide covering Wye and Delta three-phase power relationships, impedance calculations, and phasor diagrams.",
      key_takeaways: [
        "Wye line voltage V_L = √3 × V_ph and I_L = I_ph (Slide 4).",
        "Delta line current I_L = √3 × I_ph and V_L = V_ph (Slide 7).",
      ],
      sections: [
        {
          heading: "Balanced Wye & Delta Loads",
          page_range: "Slides 1-10",
          summary: "Derives line vs phase relationships and active/reactive power.",
          key_points: [
            "Phase voltages are separated by 120°.",
            "Total active power P = √3 × V_L × I_L × cos(θ).",
          ],
        },
      ],
      key_terms: [
        {
          term: "Power Factor (cos θ)",
          definition: "Ratio of active power P to apparent power S.",
          source_page: 12,
        },
      ],
      study_questions: [
        {
          question: "How does line current relate to phase current in a balanced delta load?",
          hint: "Multiply phase current by √3 (Slide 7).",
        },
      ],
      calculations: [
        {
          title: "Delta Line Current & Active Power",
          formula: "I_L = √3 × (V_L / |Z_ph|),  P = √3 × V_L × I_L × cos(θ)",
          variables: [
            { symbol: "V_L", meaning: "Line-to-line voltage", unit: "V" },
            { symbol: "Z_ph", meaning: "Phase impedance", unit: "Ω" },
          ],
          steps: [
            "Compute |Z_ph| = √(12² + 16²) = 20 Ω.",
            "Compute I_ph = 400 / 20 = 20 A and I_L = √3 × 20 ≈ 34.64 A.",
          ],
          result: "I_L = 34.64 A, P = 14.4 kW",
          source_page: 15,
        },
      ],
      diagrams: [
        {
          title: "120° Phasor Diagram",
          caption: "Balanced ABC phase sequence separated by 120 degrees.",
          svg_markup:
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><line x1="200" y1="100" x2="320" y2="100" stroke="#0a6de4" stroke-width="3"/></svg>',
          source_page: 5,
        },
      ],
      model_used: "gemini-4-hydrogen",
      created_at: "2026-12-13T00:00:00Z",
    });

    // Verify valid PDF binary header & parseability with pdf-lib
    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe("%PDF-");
    const parsedPdf = await PDFDocument.load(bytes);
    expect(parsedPdf.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(parsedPdf.getTitle()).toBe("Three-Phase Balanced AC Circuits");
  });
});
