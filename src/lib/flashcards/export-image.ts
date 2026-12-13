import { createZipArchive, type ZipEntryInput } from "@/lib/flashcards/zip";

export interface ExportableFlashcard {
  id: string;
  front: string;
  back: string;
  source_page: number;
  source_excerpt?: string | null;
  courseTitle?: string | null;
  documentName?: string | null;
}

export interface WrapTextOptions {
  maxWidth: number;
  measureText: (text: string) => number;
}

/**
 * Pure word-wrapping helper supporting multi-paragraph text and overlong tokens.
 */
export function wrapTextLines(
  text: string,
  { maxWidth, measureText }: WrapTextOptions
): string[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const paragraphs = normalized.split("\n");
  const lines: string[] = [];

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const paragraph = paragraphs[pIdx].trim();
    if (!paragraph) {
      if (lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
      continue;
    }

    const words = paragraph.split(/\s+/);
    let current = "";

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureText(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = "";
      }

      // If a single word exceeds maxWidth, split it cleanly by characters
      if (measureText(word) > maxWidth) {
        let chunk = "";
        for (const ch of word) {
          if (chunk && measureText(chunk + ch) > maxWidth) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }

    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

/**
 * Produces a filesystem-safe PNG filename for a flashcard.
 */
export function buildFlashcardImageFilename(
  card: Pick<ExportableFlashcard, "front" | "source_page">,
  index?: number
): string {
  const slug = card.front
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  const prefix =
    typeof index === "number" ? `${String(index + 1).padStart(2, "0")}-` : "";
  const body = slug || "flashcard";
  return `${prefix}${body}-p${card.source_page}.png`;
}

function isCurrentlyDarkTheme(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return false;
  }
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  const content = meta?.content?.trim();
  if (content === "dark") return true;
  if (content === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bgColor: string,
  textColor: string,
  font: string,
  borderColor?: string
): number {
  ctx.font = font;
  const textWidth = ctx.measureText(text).width;
  const padX = 16;
  const pillH = 34;
  const pillW = Math.ceil(textWidth + padX * 2);

  drawRoundedRect(ctx, x, y, pillW, pillH, pillH / 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.fillStyle = textColor;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + pillH / 2 + 0.5);

  return pillW;
}

/**
 * Renders a single flashcard to a crisp PNG Blob styled in NotePulse's
 * Electric Azure / Royal Cobalt / Cosmic Violet / Deep Midnight theme.
 */
export async function renderFlashcardToPngBlob(
  card: ExportableFlashcard,
  options?: {
    theme?: "light" | "dark";
    cardNumber?: number;
    totalCards?: number;
  }
): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Flashcard image export is only available in the browser.");
  }

  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if font loading fails
    }
  }

  const dark =
    options?.theme === "dark"
      ? true
      : options?.theme === "light"
        ? false
        : isCurrentlyDarkTheme();

  const width = 1200;
  const outerPad = 56;
  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = width - outerPad * 2;
  const headerH = 92;
  const contentPadX = 52;
  const contentWidth = cardW - contentPadX * 2;

  const headingFontFamily =
    '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const bodyFontFamily =
    '"Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const labelFont = `600 15px ${bodyFontFamily}`;
  const frontFont = `700 32px ${headingFontFamily}`;
  const frontLineH = 44;
  const backFont = `400 23px ${bodyFontFamily}`;
  const backLineH = 36;
  const excerptFont = `italic 400 18px ${bodyFontFamily}`;
  const excerptLineH = 28;
  const footerFont = `500 16px ${bodyFontFamily}`;

  // Measurement canvas
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  if (!mctx) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  mctx.font = frontFont;
  const frontLines = wrapTextLines(card.front, {
    maxWidth: contentWidth,
    measureText: (t) => mctx.measureText(t).width,
  });

  mctx.font = backFont;
  const backLines = wrapTextLines(card.back, {
    maxWidth: contentWidth,
    measureText: (t) => mctx.measureText(t).width,
  });

  let excerptLines: string[] = [];
  if (card.source_excerpt?.trim()) {
    mctx.font = excerptFont;
    excerptLines = wrapTextLines(`"${card.source_excerpt.trim()}"`, {
      maxWidth: contentWidth - 44,
      measureText: (t) => mctx.measureText(t).width,
    });
  }

  // Compute exact dynamic height so no text ever clips
  let bodyHeight = 40; // top padding below header
  bodyHeight += 24 + 10; // QUESTION label
  bodyHeight += Math.max(1, frontLines.length) * frontLineH;
  bodyHeight += 32; // spacing before divider
  bodyHeight += 1 + 32; // divider + spacing
  bodyHeight += 24 + 10; // ANSWER label
  bodyHeight += Math.max(1, backLines.length) * backLineH;

  if (excerptLines.length > 0) {
    bodyHeight += 28; // gap before excerpt box
    bodyHeight += excerptLines.length * excerptLineH + 30;
  }

  const footerH = 66;
  const cardH = Math.max(580, headerH + bodyHeight + 36 + footerH);
  const height = cardH + outerPad * 2;

  const scale = 2; // Crisp 2x retina export
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  ctx.scale(scale, scale);

  // 1. Atmospheric backdrop gradient (matching NotePulse's Electric Azure / Cosmic Violet palette)
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  if (dark) {
    bgGrad.addColorStop(0, "#050026");
    bgGrad.addColorStop(0.5, "#0d0647");
    bgGrad.addColorStop(1, "#330067");
  } else {
    bgGrad.addColorStop(0, "#eef3fc");
    bgGrad.addColorStop(0.55, "#f6f8fc");
    bgGrad.addColorStop(1, "#dce8ff");
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Soft ambient corner glows
  const glow1 = ctx.createRadialGradient(110, 90, 10, 110, 90, 420);
  glow1.addColorStop(0, dark ? "rgba(10, 109, 228, 0.34)" : "rgba(10, 109, 228, 0.2)");
  glow1.addColorStop(1, "rgba(10, 109, 228, 0)");
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(
    width - 120,
    height - 90,
    10,
    width - 120,
    height - 90,
    460
  );
  glow2.addColorStop(0, dark ? "rgba(51, 0, 103, 0.55)" : "rgba(51, 0, 103, 0.16)");
  glow2.addColorStop(1, "rgba(51, 0, 103, 0)");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // 2. Signature solid offset Electric Azure accent shadow + soft outer drop shadow
  ctx.save();
  drawRoundedRect(ctx, cardX + 10, cardY + 10, cardW, cardH, 24);
  ctx.fillStyle = dark ? "rgba(10, 109, 228, 0.72)" : "rgba(10, 109, 228, 0.85)";
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = dark ? "rgba(2, 0, 20, 0.7)" : "rgba(7, 1, 65, 0.16)";
  ctx.shadowBlur = 38;
  ctx.shadowOffsetY = 16;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.fillStyle = dark ? "#0d0647" : "#ffffff";
  ctx.fill();
  ctx.restore();

  // Clip interior to rounded card shape
  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.clip();

  // Card interior subtle gradient sheen
  const cardBgGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
  if (dark) {
    cardBgGrad.addColorStop(0, "#100854");
    cardBgGrad.addColorStop(1, "#080230");
  } else {
    cardBgGrad.addColorStop(0, "#ffffff");
    cardBgGrad.addColorStop(1, "#f6f8fc");
  }
  ctx.fillStyle = cardBgGrad;
  ctx.fillRect(cardX, cardY, cardW, cardH);

  // 3. Top Midnight → Royal Cobalt → Cosmic Violet Header Banner
  const headerGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + headerH);
  headerGrad.addColorStop(0, "#070141");
  headerGrad.addColorStop(0.55, "#1259cd");
  headerGrad.addColorStop(1, "#330067");
  ctx.fillStyle = headerGrad;
  ctx.fillRect(cardX, cardY, cardW, headerH);

  // Brand emblem (folded N ribbon + pulse cutout) + two-tone NotePulse title
  const logoX = cardX + contentPadX;
  const logoY = cardY + (headerH - 40) / 2;
  drawRoundedRect(ctx, logoX, logoY, 40, 40, 10);
  ctx.fillStyle = "rgba(7, 1, 65, 0.72)";
  ctx.fill();

  // Left vertical cyan-to-azure bar
  const lx = logoX + 9;
  const rx = logoX + 31;
  const ty = logoY + 8;
  const by = logoY + 32;
  const sw = 6.5;

  const leftGrad = ctx.createLinearGradient(lx, ty, lx, by);
  leftGrad.addColorStop(0, "#10d5ff");
  leftGrad.addColorStop(1, "#0a8ef5");
  ctx.fillStyle = leftGrad;
  ctx.beginPath();
  ctx.roundRect(lx, ty, sw, by - ty, 2.5);
  ctx.fill();

  // Right vertical violet-to-indigo bar
  const rightGrad = ctx.createLinearGradient(rx, ty, rx, by);
  rightGrad.addColorStop(0, "#9155ff");
  rightGrad.addColorStop(1, "#4e1ee8");
  ctx.fillStyle = rightGrad;
  ctx.beginPath();
  ctx.roundRect(rx - sw, ty, sw, by - ty, 2.5);
  ctx.fill();

  // Diagonal folded blue-indigo ribbon
  const diagGrad = ctx.createLinearGradient(lx, ty, rx, by);
  diagGrad.addColorStop(0, "#0a7df5");
  diagGrad.addColorStop(0.55, "#2b4ef2");
  diagGrad.addColorStop(1, "#5c2cf6");
  ctx.fillStyle = diagGrad;
  ctx.beginPath();
  ctx.moveTo(lx + 1, ty + 1);
  ctx.lineTo(lx + sw + 0.5, ty + 1);
  ctx.lineTo(rx - 1, by - 1);
  ctx.lineTo(rx - sw - 0.5, by - 1);
  ctx.closePath();
  ctx.fill();

  // Sharp pulse notch inside diagonal bar
  ctx.strokeStyle = "#070141";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const cx = logoX + 20;
  const cy = logoY + 20;
  ctx.beginPath();
  ctx.moveTo(cx - 4.5, cy + 0.5);
  ctx.lineTo(cx - 2, cy + 0.5);
  ctx.lineTo(cx - 0.5, cy - 3.5);
  ctx.lineTo(cx + 1.5, cy + 4);
  ctx.lineTo(cx + 3, cy + 0.5);
  ctx.lineTo(cx + 5, cy + 0.5);
  ctx.stroke();

  ctx.font = `700 22px ${headingFontFamily}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("Note", logoX + 52, cardY + headerH / 2 + 1);
  const noteWidth = ctx.measureText("Note").width;
  ctx.fillStyle = "#82b4ff";
  ctx.fillText("Pulse", logoX + 52 + noteWidth, cardY + headerH / 2 + 1);

  // Right-aligned pills in header: Course name + Page N
  const pillFont = `600 14px ${bodyFontFamily}`;
  const pageLabel = `Page ${card.source_page}`;
  ctx.font = pillFont;
  const pagePillW = Math.ceil(ctx.measureText(pageLabel).width + 32);
  let rightCursor = cardX + cardW - contentPadX - pagePillW;

  drawPill(
    ctx,
    pageLabel,
    rightCursor,
    cardY + (headerH - 34) / 2,
    "#0a6de4",
    "#ffffff",
    pillFont,
    "rgba(255, 255, 255, 0.35)"
  );

  if (card.courseTitle?.trim()) {
    const rawCourse = card.courseTitle.trim();
    const courseLabel =
      rawCourse.length > 34 ? `${rawCourse.slice(0, 31)}...` : rawCourse;
    ctx.font = pillFont;
    const coursePillW = Math.ceil(ctx.measureText(courseLabel).width + 32);
    rightCursor -= coursePillW + 12;
    drawPill(
      ctx,
      courseLabel,
      rightCursor,
      cardY + (headerH - 34) / 2,
      "rgba(255, 255, 255, 0.14)",
      "#e8f2ff",
      pillFont,
      "rgba(124, 192, 255, 0.35)"
    );
  }

  // 4. Question Section
  let cursorY = cardY + headerH + 40;
  const contentLeft = cardX + contentPadX;

  ctx.textBaseline = "top";
  ctx.font = labelFont;
  ctx.fillStyle = dark ? "#7cc0ff" : "#0a6de4";
  ctx.fillText("QUESTION", contentLeft, cursorY);
  cursorY += 34;

  ctx.font = frontFont;
  ctx.fillStyle = dark ? "#f8faff" : "#070141";
  for (const line of frontLines) {
    ctx.fillText(line, contentLeft, cursorY);
    cursorY += frontLineH;
  }

  // Divider
  cursorY += 32;
  ctx.fillStyle = dark ? "rgba(124, 192, 255, 0.2)" : "#d8e0f5";
  ctx.fillRect(contentLeft, cursorY, contentWidth, 1.5);
  cursorY += 33;

  // 5. Answer Section
  ctx.font = labelFont;
  ctx.fillStyle = dark ? "#a7bbf0" : "#1259cd";
  ctx.fillText("ANSWER", contentLeft, cursorY);
  cursorY += 34;

  ctx.font = backFont;
  ctx.fillStyle = dark ? "#dce6ff" : "#1e2454";
  for (const line of backLines) {
    ctx.fillText(line, contentLeft, cursorY);
    cursorY += backLineH;
  }

  // 6. Optional Source Excerpt Callout
  if (excerptLines.length > 0) {
    cursorY += 28;
    const boxH = excerptLines.length * excerptLineH + 30;
    drawRoundedRect(ctx, contentLeft, cursorY, contentWidth, boxH, 12);
    ctx.fillStyle = dark ? "rgba(21, 11, 94, 0.72)" : "#edf1fb";
    ctx.fill();

    // Left Electric Azure accent bar
    drawRoundedRect(ctx, contentLeft, cursorY, 5, boxH, 3);
    ctx.fillStyle = "#0a6de4";
    ctx.fill();

    ctx.font = excerptFont;
    ctx.fillStyle = dark ? "#b6c4ea" : "#46507a";
    let exY = cursorY + 15;
    for (const line of excerptLines) {
      ctx.fillText(line, contentLeft + 24, exY);
      exY += excerptLineH;
    }
  }

  // 7. Footer bar
  const footerY = cardY + cardH - footerH;
  ctx.fillStyle = dark ? "rgba(7, 1, 52, 0.75)" : "#edf1fb";
  ctx.fillRect(cardX, footerY, cardW, footerH);

  ctx.fillStyle = dark ? "rgba(124, 192, 255, 0.16)" : "#d8e0f5";
  ctx.fillRect(cardX, footerY, cardW, 1);

  ctx.font = footerFont;
  ctx.fillStyle = dark ? "#b6c4ea" : "#46507a";
  ctx.textBaseline = "middle";
  const sourceText = card.documentName
    ? `Source: ${card.documentName} · Page ${card.source_page}`
    : `Lecture notes · Page ${card.source_page}`;
  const trimmedSource =
    sourceText.length > 74 ? `${sourceText.slice(0, 71)}...` : sourceText;
  ctx.fillText(trimmedSource, contentLeft, footerY + footerH / 2);

  if (options?.cardNumber && options?.totalCards) {
    const counterText = `Card ${options.cardNumber} of ${options.totalCards}`;
    const counterW = ctx.measureText(counterText).width;
    ctx.fillStyle = dark ? "#7cc0ff" : "#1259cd";
    ctx.fillText(
      counterText,
      cardX + cardW - contentPadX - counterW,
      footerY + footerH / 2
    );
  }

  ctx.restore();

  // Crisp outer glass border
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24);
  ctx.strokeStyle = dark
    ? "rgba(124, 192, 255, 0.28)"
    : "rgba(18, 89, 205, 0.22)";
  ctx.lineWidth = 2;
  ctx.stroke();

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not encode flashcard PNG."));
          return;
        }
        resolve(blob);
      },
      "image/png",
      1
    );
  });
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Delay revocation slightly so Safari/Firefox finishes starting the download
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Exports a single flashcard directly as a downloadable PNG image.
 */
export async function downloadFlashcardAsPng(
  card: ExportableFlashcard,
  index?: number
): Promise<void> {
  const blob = await renderFlashcardToPngBlob(card);
  const filename = buildFlashcardImageFilename(card, index);
  triggerBlobDownload(blob, filename);
}

/**
 * Exports a list of flashcards:
 * - If 1 card: downloads a single PNG image directly.
 * - If 2+ cards: renders all cards as PNGs and downloads them in a single ZIP archive.
 */
export async function downloadFlashcardsAsImages(
  cards: ExportableFlashcard[],
  deckName = "notepulse-flashcards",
  onProgress?: (completed: number, total: number) => void
): Promise<void> {
  if (cards.length === 0) return;

  if (cards.length === 1) {
    onProgress?.(0, 1);
    await downloadFlashcardAsPng(cards[0], 0);
    onProgress?.(1, 1);
    return;
  }

  const entries: ZipEntryInput[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < cards.length; i++) {
    const blob = await renderFlashcardToPngBlob(cards[i], {
      cardNumber: i + 1,
      totalCards: cards.length,
    });
    const buffer = await blob.arrayBuffer();
    let filename = buildFlashcardImageFilename(cards[i], i);
    while (usedNames.has(filename)) {
      filename = filename.replace(/\.png$/, `-${i + 1}.png`);
    }
    usedNames.add(filename);
    entries.push({
      name: filename,
      data: new Uint8Array(buffer),
    });
    onProgress?.(i + 1, cards.length);
  }

  const archiveBytes = createZipArchive(entries);
  const safeDeckSlug =
    deckName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "notepulse-flashcards";

  // Copy into a plain ArrayBuffer-backed Uint8Array so TypeScript BlobPart is always satisfied
  const zipCopy = new Uint8Array(archiveBytes.byteLength);
  zipCopy.set(archiveBytes);
  const zipBlob = new Blob([zipCopy], { type: "application/zip" });
  triggerBlobDownload(zipBlob, `${safeDeckSlug}-images.zip`);
}
