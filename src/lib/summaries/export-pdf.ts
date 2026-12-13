import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { DocumentSummaryRecord } from "@/types/database";

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN_X = 48;
const MARGIN_TOP = 52;
const MARGIN_BOTTOM = 54;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

// NotePulse Brand Palette (RGB 0..1)
const COL_MIDNIGHT = rgb(7 / 255, 1 / 255, 65 / 255); // #070141
const COL_COBALT = rgb(18 / 255, 89 / 255, 205 / 255); // #1259cd
const COL_AZURE = rgb(10 / 255, 109 / 255, 228 / 255); // #0a6de4
const COL_VIOLET = rgb(51 / 255, 0 / 255, 103 / 255); // #330067
const COL_INK = rgb(24 / 255, 30 / 255, 68 / 255);
const COL_MUTED = rgb(70 / 255, 80 / 255, 122 / 255); // #46507a
const COL_LIGHT_BG = rgb(244 / 255, 247 / 255, 253 / 255); // #f4f7fd
const COL_FORMULA_BG = rgb(235 / 255, 242 / 255, 254 / 255);
const COL_BORDER = rgb(212 / 255, 222 / 255, 245 / 255);
const COL_WHITE = rgb(1, 1, 1);

const UNICODE_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[\u2018\u2019\u201A\u2032]/g, "'"],
  [/[\u201C\u201D\u201E\u2033]/g, '"'],
  [/[\u2013\u2014\u2212]/g, "-"],
  [/\u2026/g, "..."],
  [/[\u2022\u25CF\u25AA]/g, "*"],
  [/\u00D7/g, "x"],
  [/\u00F7/g, "/"],
  [/\u00B7/g, "*"],
  [/\u00B1/g, "+/-"],
  [/\u221A/g, "sqrt"],
  [/\u2248/g, "~="],
  [/\u2260/g, "!="],
  [/\u2264/g, "<="],
  [/\u2265/g, ">="],
  [/\u2192/g, "->"],
  [/\u2190/g, "<-"],
  [/\u2194/g, "<->"],
  [/\u21D2/g, "=>"],
  [/\u221E/g, "inf"],
  [/\u2211/g, "Sum"],
  [/\u222B/g, "Integral"],
  [/\u2202/g, "d"],
  [/\u0394/g, "Delta"],
  [/\u03A9/g, "ohm"],
  [/\u03A3/g, "Sigma"],
  [/\u03A6/g, "Phi"],
  [/\u03B1/g, "alpha"],
  [/\u03B2/g, "beta"],
  [/\u03B3/g, "gamma"],
  [/\u03B4/g, "delta"],
  [/\u03B5/g, "epsilon"],
  [/\u03B8/g, "theta"],
  [/\u03BB/g, "lambda"],
  [/\u03BC|\u00B5/g, "u"],
  [/\u03C0/g, "pi"],
  [/\u03C1/g, "rho"],
  [/\u03C3/g, "sigma"],
  [/\u03C4/g, "tau"],
  [/\u03C6|\u03D5/g, "phi"],
  [/\u03C9/g, "omega"],
  [/\u00B0/g, " deg"],
  [/\u00B2/g, "^2"],
  [/\u00B3/g, "^3"],
  [/\u00B9/g, "^1"],
  [/\u2070/g, "^0"],
  [/\u2074/g, "^4"],
  [/\u2075/g, "^5"],
  [/\u2076/g, "^6"],
  [/\u2077/g, "^7"],
  [/\u2078/g, "^8"],
  [/\u2079/g, "^9"],
  [/\u207B/g, "^-"],
  [/\u2080/g, "_0"],
  [/\u2081/g, "_1"],
  [/\u2082/g, "_2"],
  [/\u2083/g, "_3"],
  [/\u2084/g, "_4"],
  [/\u2085/g, "_5"],
  [/\u2086/g, "_6"],
  [/\u2087/g, "_7"],
  [/\u2088/g, "_8"],
  [/\u2089/g, "_9"],
  [/\u00A0/g, " "],
];

/**
 * Normalizes Unicode engineering, math, Greek, and punctuation symbols into
 * clean WinAnsi-compatible text so pdf-lib StandardFonts never fail to encode.
 */
export function toPdfSafeText(input: string): string {
  let out = input.replace(/\r\n/g, "\n").replace(/\t/g, "  ");
  for (const [pattern, replacement] of UNICODE_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  // Keep printable ASCII + safe Latin-1 characters + newlines
  return out.replace(/[^\n\x20-\x7E\xA1-\xFF]/g, "");
}

function wrapText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const safe = toPdfSafeText(text);
  const paragraphs = safe.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }

    const words = trimmed.split(/\s+/);
    let current = "";

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Break extra-long tokens (URLs/formulas) cleanly so nothing overflows
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }

    if (current) lines.push(current);
  }

  return lines;
}

/**
 * Rasterizes an inline SVG string into a 2x PNG Uint8Array in the browser.
 * Returns null in non-DOM environments (e.g., Node unit tests) or on failure.
 */
async function rasterizeSvgToPngBytes(svgMarkup: string): Promise<Uint8Array | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  try {
    const viewBoxMatch = svgMarkup.match(/viewBox=["']([^"']+)["']/i);
    let width = 640;
    let height = 340;
    if (viewBoxMatch) {
      const parts = viewBoxMatch[1].trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        width = Math.min(Math.max(parts[2], 240), 1200);
        height = Math.min(Math.max(parts[3], 140), 900);
      }
    }

    // Ensure xmlns attribute exists so browser Image decodes the SVG reliably
    const normalizedSvg = /xmlns=/.test(svgMarkup)
      ? svgMarkup
      : svgMarkup.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');

    const svgBlob = new Blob([normalizedSvg], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("SVG image load failed"));
        el.src = url;
      });

      const scale = 2;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png")
      );
      if (!pngBlob) return null;
      return new Uint8Array(await pngBlob.arrayBuffer());
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

function decodeBase64DataUrl(
  dataUrl: string
): { mime: string; bytes: Uint8Array } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2];

  try {
    if (typeof atob === "function") {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return { mime, bytes };
    }
    return { mime, bytes: new Uint8Array(Buffer.from(base64, "base64")) };
  } catch {
    return null;
  }
}

export function buildSummaryPdfFileName(title: string): string {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56) || "summary";
  return `${slug}-summary.pdf`;
}

/**
 * Generates a formatted, multi-page A4 NotePulse study summary PDF
 * including overview, key takeaways, formulas/calculations, diagrams,
 * extracted slide figures, section breakdowns, key terms, and review questions.
 */
export async function buildSummaryPdfBytes(
  summary: DocumentSummaryRecord
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toPdfSafeText(summary.title));
  pdfDoc.setSubject(`Study summary of ${toPdfSafeText(summary.source_name)}`);
  pdfDoc.setCreator("NotePulse");
  pdfDoc.setProducer("NotePulse Study Platform");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  let y = PAGE_H;

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < MARGIN_BOTTOM) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      y = PAGE_H - MARGIN_TOP;
    }
  };

  const drawParagraph = (
    text: string,
    opts: {
      font?: PDFFont;
      size?: number;
      color?: ReturnType<typeof rgb>;
      x?: number;
      maxWidth?: number;
      lineGap?: number;
      spaceAfter?: number;
    } = {}
  ) => {
    const font = opts.font ?? fontRegular;
    const size = opts.size ?? 10.5;
    const color = opts.color ?? COL_INK;
    const x = opts.x ?? MARGIN_X;
    const maxWidth = opts.maxWidth ?? CONTENT_W;
    const lineHeight = size * (opts.lineGap ?? 1.45);
    const lines = wrapText(text, font, size, maxWidth);

    for (const line of lines) {
      ensureSpace(lineHeight);
      if (line.length > 0) {
        page.drawText(line, { x, y: y - size, size, font, color });
      }
      y -= lineHeight;
    }
    if (opts.spaceAfter) {
      y -= opts.spaceAfter;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(34);
    y -= 8;
    // Accent bar on left
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 16,
      width: 4,
      height: 16,
      color: COL_AZURE,
    });
    page.drawText(toPdfSafeText(title), {
      x: MARGIN_X + 12,
      y: y - 14,
      size: 13.5,
      font: fontBold,
      color: COL_MIDNIGHT,
    });
    y -= 22;
    page.drawLine({
      start: { x: MARGIN_X, y },
      end: { x: PAGE_W - MARGIN_X, y },
      thickness: 0.75,
      color: COL_BORDER,
    });
    y -= 10;
  };

  const unitWord = `${summary.page_count} ${summary.unit_label}${summary.page_count === 1 ? "" : "s"}`;
  const depthLabel =
    summary.depth === "executive"
      ? "Executive Brief"
      : summary.depth === "deep_dive"
        ? "Chapter-by-Chapter Deep Dive"
        : "Comprehensive Study Guide";

  // ── 1. Branded Header Banner on Page 1 ──────────────────────────────────────
  const titleLines = wrapText(summary.title, fontBold, 18.5, CONTENT_W);
  const bannerHeight = 76 + titleLines.length * 23;
  const bannerBottom = PAGE_H - bannerHeight;

  page.drawRectangle({
    x: 0,
    y: bannerBottom,
    width: PAGE_W,
    height: bannerHeight,
    color: COL_MIDNIGHT,
  });
  // Electric Azure bottom accent stripe
  page.drawRectangle({
    x: 0,
    y: bannerBottom,
    width: PAGE_W,
    height: 4,
    color: COL_AZURE,
  });

  // Brand tag & metadata row
  page.drawText("NOTEPULSE STUDY SUMMARY", {
    x: MARGIN_X,
    y: PAGE_H - 30,
    size: 8.5,
    font: fontBold,
    color: rgb(124 / 255, 192 / 255, 255 / 255),
  });
  const metaBadge = toPdfSafeText(
    `${summary.source_kind.toUpperCase()}  |  ${unitWord}  |  ${depthLabel}`
  );
  const badgeW = fontRegular.widthOfTextAtSize(metaBadge, 8.5);
  page.drawText(metaBadge, {
    x: Math.max(MARGIN_X + 145, PAGE_W - MARGIN_X - badgeW),
    y: PAGE_H - 30,
    size: 8.5,
    font: fontRegular,
    color: rgb(206 / 255, 222 / 255, 255 / 255),
  });

  // Title lines inside banner
  let titleY = PAGE_H - 54;
  for (const line of titleLines) {
    page.drawText(line, {
      x: MARGIN_X,
      y: titleY,
      size: 18.5,
      font: fontBold,
      color: COL_WHITE,
    });
    titleY -= 23;
  }

  // Source filename subtitle inside banner
  const sourceLine = toPdfSafeText(
    `Source: ${summary.source_name}  (${summary.model_used})`
  );
  page.drawText(sourceLine.slice(0, 96), {
    x: MARGIN_X,
    y: bannerBottom + 14,
    size: 9,
    font: fontRegular,
    color: rgb(186 / 255, 206 / 255, 245 / 255),
  });

  y = bannerBottom - 20;

  // ── 2. Overview ─────────────────────────────────────────────────────────────
  drawSectionHeading("Overview");
  drawParagraph(summary.overview, { size: 10.5, spaceAfter: 8 });

  // ── 3. Key Takeaways ────────────────────────────────────────────────────────
  if (summary.key_takeaways.length > 0) {
    drawSectionHeading("Key Takeaways");
    summary.key_takeaways.forEach((point, idx) => {
      const lines = wrapText(point, fontRegular, 10, CONTENT_W - 26);
      const blockH = lines.length * 14.5 + 8;
      ensureSpace(blockH);

      // Numbered Azure circle badge
      page.drawCircle({
        x: MARGIN_X + 8,
        y: y - 7,
        size: 7.5,
        color: COL_AZURE,
      });
      const numStr = String(idx + 1);
      const numW = fontBold.widthOfTextAtSize(numStr, 8);
      page.drawText(numStr, {
        x: MARGIN_X + 8 - numW / 2,
        y: y - 10,
        size: 8,
        font: fontBold,
        color: COL_WHITE,
      });

      drawParagraph(point, {
        x: MARGIN_X + 24,
        maxWidth: CONTENT_W - 24,
        size: 10,
        spaceAfter: 6,
      });
    });
  }

  // ── 4. Formulas & Worked Calculations ───────────────────────────────────────
  const calculations = summary.calculations ?? [];
  if (calculations.length > 0) {
    drawSectionHeading("Key Formulas & Worked Calculations");
    for (const calc of calculations) {
      const headerStr = calc.source_page
        ? `${calc.title} (${summary.unit_label} ${calc.source_page})`
        : calc.title;
      ensureSpace(72);

      drawParagraph(headerStr, {
        font: fontBold,
        size: 11,
        color: COL_MIDNIGHT,
        spaceAfter: 4,
      });

      // Shaded formula block
      const formulaLines = wrapText(calc.formula, fontMono, 10, CONTENT_W - 20);
      const formulaBoxH = formulaLines.length * 14 + 14;
      ensureSpace(formulaBoxH + 6);
      page.drawRectangle({
        x: MARGIN_X,
        y: y - formulaBoxH,
        width: CONTENT_W,
        height: formulaBoxH,
        color: COL_FORMULA_BG,
        borderColor: COL_BORDER,
        borderWidth: 0.75,
      });
      let fy = y - 17;
      for (const fl of formulaLines) {
        page.drawText(fl, {
          x: MARGIN_X + 10,
          y: fy,
          size: 10,
          font: fontMono,
          color: COL_COBALT,
        });
        fy -= 14;
      }
      y -= formulaBoxH + 6;

      if (calc.variables && calc.variables.length > 0) {
        const varLine = calc.variables
          .map(
            (v) =>
              `${v.symbol} = ${v.meaning}${v.unit ? ` (${v.unit})` : ""}`
          )
          .join("   |   ");
        drawParagraph(`Variables: ${varLine}`, {
          size: 9.2,
          color: COL_MUTED,
          spaceAfter: 4,
        });
      }

      if (calc.steps && calc.steps.length > 0) {
        calc.steps.forEach((step, idx) => {
          drawParagraph(`${idx + 1}. ${step}`, {
            x: MARGIN_X + 12,
            maxWidth: CONTENT_W - 12,
            size: 9.8,
            spaceAfter: 2.5,
          });
        });
      }

      drawParagraph(`Result: ${calc.result}`, {
        font: fontBold,
        size: 10,
        color: COL_VIOLET,
        spaceAfter: 10,
      });
    }
  }

  // ── 5. Visual Diagrams (rasterized SVG -> embedded PNG) ─────────────────────
  const diagrams = summary.diagrams ?? [];
  if (diagrams.length > 0) {
    drawSectionHeading("Visual Diagrams");
    for (const diagram of diagrams) {
      const heading = diagram.source_page
        ? `${diagram.title} (${summary.unit_label} ${diagram.source_page})`
        : diagram.title;

      const pngBytes = await rasterizeSvgToPngBytes(diagram.svg_markup);
      let embeddedImg: PDFImage | null = null;
      if (pngBytes) {
        try {
          embeddedImg = await pdfDoc.embedPng(pngBytes);
        } catch {
          embeddedImg = null;
        }
      }

      if (embeddedImg) {
        const maxImgW = CONTENT_W - 16;
        const maxImgH = 240;
        const scale = Math.min(
          maxImgW / embeddedImg.width,
          maxImgH / embeddedImg.height,
          1
        );
        const drawW = embeddedImg.width * scale;
        const drawH = embeddedImg.height * scale;

        ensureSpace(drawH + 56);
        drawParagraph(heading, {
          font: fontBold,
          size: 10.5,
          color: COL_MIDNIGHT,
          spaceAfter: 4,
        });

        page.drawRectangle({
          x: MARGIN_X,
          y: y - drawH - 12,
          width: CONTENT_W,
          height: drawH + 12,
          color: COL_WHITE,
          borderColor: COL_BORDER,
          borderWidth: 0.75,
        });
        page.drawImage(embeddedImg, {
          x: MARGIN_X + (CONTENT_W - drawW) / 2,
          y: y - drawH - 6,
          width: drawW,
          height: drawH,
        });
        y -= drawH + 18;
      } else {
        ensureSpace(36);
        drawParagraph(heading, {
          font: fontBold,
          size: 10.5,
          color: COL_MIDNIGHT,
          spaceAfter: 2,
        });
      }

      if (diagram.caption) {
        drawParagraph(diagram.caption, {
          size: 9.2,
          color: COL_MUTED,
          spaceAfter: 10,
        });
      }
    }
  }

  // ── 6. Extracted Figures from Slides ────────────────────────────────────────
  const sourceImages = summary.source_images ?? [];
  if (sourceImages.length > 0) {
    drawSectionHeading("Key Figures from Presentation");
    for (const imgItem of sourceImages) {
      const decoded = decodeBase64DataUrl(imgItem.dataUrl);
      if (!decoded) continue;

      let embedded: PDFImage | null = null;
      try {
        if (decoded.mime.includes("png")) {
          embedded = await pdfDoc.embedPng(decoded.bytes);
        } else if (decoded.mime.includes("jpeg") || decoded.mime.includes("jpg")) {
          embedded = await pdfDoc.embedJpg(decoded.bytes);
        }
      } catch {
        embedded = null;
      }
      if (!embedded) continue;

      const maxImgW = CONTENT_W - 16;
      const maxImgH = 230;
      const scale = Math.min(maxImgW / embedded.width, maxImgH / embedded.height, 1);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      ensureSpace(drawH + 40);
      page.drawRectangle({
        x: MARGIN_X,
        y: y - drawH - 10,
        width: CONTENT_W,
        height: drawH + 10,
        color: COL_LIGHT_BG,
        borderColor: COL_BORDER,
        borderWidth: 0.75,
      });
      page.drawImage(embedded, {
        x: MARGIN_X + (CONTENT_W - drawW) / 2,
        y: y - drawH - 5,
        width: drawW,
        height: drawH,
      });
      y -= drawH + 15;

      drawParagraph(
        `${imgItem.caption || "Slide figure"} (${summary.unit_label} ${imgItem.pageNumber})`,
        { size: 9, color: COL_MUTED, spaceAfter: 10 }
      );
    }
  }

  // ── 7. Section Breakdown ────────────────────────────────────────────────────
  if (summary.sections.length > 0) {
    drawSectionHeading("Section Breakdown");
    for (const sec of summary.sections) {
      ensureSpace(56);
      const heading = sec.page_range
        ? `${sec.heading}  (${sec.page_range})`
        : sec.heading;
      drawParagraph(heading, {
        font: fontBold,
        size: 11.5,
        color: COL_COBALT,
        spaceAfter: 3,
      });
      drawParagraph(sec.summary, { size: 10, spaceAfter: 4 });

      for (const kp of sec.key_points) {
        drawParagraph(`*  ${kp}`, {
          x: MARGIN_X + 12,
          maxWidth: CONTENT_W - 12,
          size: 9.8,
          spaceAfter: 2.5,
        });
      }
      y -= 6;
    }
  }

  // ── 8. Key Terms & Definitions ──────────────────────────────────────────────
  if (summary.key_terms.length > 0) {
    drawSectionHeading("Key Terms & Definitions");
    for (const item of summary.key_terms) {
      ensureSpace(36);
      const termTitle = item.source_page
        ? `${item.term} (${summary.unit_label} ${item.source_page})`
        : item.term;
      drawParagraph(termTitle, {
        font: fontBold,
        size: 10.2,
        color: COL_MIDNIGHT,
        spaceAfter: 1.5,
      });
      drawParagraph(item.definition, {
        x: MARGIN_X + 10,
        maxWidth: CONTENT_W - 10,
        size: 9.8,
        color: COL_INK,
        spaceAfter: 7,
      });
    }
  }

  // ── 9. Review Questions ─────────────────────────────────────────────────────
  if (summary.study_questions.length > 0) {
    drawSectionHeading("Review Questions");
    summary.study_questions.forEach((q, idx) => {
      ensureSpace(44);
      drawParagraph(`${idx + 1}. ${q.question}`, {
        font: fontBold,
        size: 10.2,
        color: COL_MIDNIGHT,
        spaceAfter: 2,
      });
      drawParagraph(`Answer hint: ${q.hint}`, {
        x: MARGIN_X + 14,
        maxWidth: CONTENT_W - 14,
        size: 9.5,
        color: COL_MUTED,
        spaceAfter: 8,
      });
    });
  }

  // ── 10. Page Footers on Every Page ──────────────────────────────────────────
  const totalPages = pages.length;
  const footerLeft = toPdfSafeText(
    `NotePulse  |  ${summary.source_name}`
  ).slice(0, 74);

  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 36 },
      end: { x: PAGE_W - MARGIN_X, y: 36 },
      thickness: 0.5,
      color: COL_BORDER,
    });
    p.drawText(footerLeft, {
      x: MARGIN_X,
      y: 22,
      size: 8.2,
      font: fontRegular,
      color: COL_MUTED,
    });
    const pageNum = `Page ${idx + 1} of ${totalPages}`;
    const numW = fontRegular.widthOfTextAtSize(pageNum, 8.2);
    p.drawText(pageNum, {
      x: PAGE_W - MARGIN_X - numW,
      y: 22,
      size: 8.2,
      font: fontRegular,
      color: COL_MUTED,
    });
  });

  return pdfDoc.save();
}

/**
 * Builds the PDF in-browser and triggers a direct `.pdf` file download.
 */
export async function downloadSummaryAsPdf(
  summary: DocumentSummaryRecord
): Promise<void> {
  const bytes = await buildSummaryPdfBytes(summary);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = buildSummaryPdfFileName(summary.title);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
