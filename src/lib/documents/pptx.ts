import zlib from "node:zlib";
import { validatePdfPageCount } from "@/lib/pdf/validation";
import type { ExtractedPdfPage } from "@/lib/ai/schemas";

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

const MAX_SINGLE_XML_BYTES = 10 * 1024 * 1024; // 10 MB per XML entry
const MAX_TOTAL_DECOMPRESSED_BYTES = 60 * 1024 * 1024; // 60 MB total zip-bomb guard

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function readZipCentralDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 22) {
    throw new Error("File is too small to be a valid PPTX presentation.");
  }

  // Locate End of Central Directory record from the tail
  const minOffset = Math.max(0, bytes.byteLength - 65_557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("Invalid PPTX archive: missing ZIP directory.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (cdOffset + cdSize > bytes.byteLength) {
    throw new Error("Corrupted PPTX archive: directory out of bounds.");
  }

  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries && cursor + 46 <= bytes.byteLength; i++) {
    if (view.getUint32(cursor, true) !== CD_SIGNATURE) break;

    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > bytes.byteLength) break;

    const name = decoder.decode(bytes.subarray(cursor + 46, nameEnd));
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    cursor = nameEnd + extraLen + commentLen;
  }

  return entries;
}

export interface ExtractedSourceImage {
  id: string;
  pageNumber: number;
  mimeType: string;
  dataUrl: string;
  caption: string;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

const MAX_EXTRACTED_IMAGES = 8;
const MAX_SINGLE_IMAGE_BYTES = 350 * 1024; // 350 KB cap per embedded slide figure
const MIN_SINGLE_IMAGE_BYTES = 2_500; // Skip tiny decorative 1px/bullet icons

function readZipEntryBuffer(
  bytes: Uint8Array,
  entry: ZipEntry,
  maxBytes: number
): Buffer {
  if (entry.uncompressedSize > maxBytes) {
    throw new Error("ZIP entry exceeds safe size limit.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const off = entry.localHeaderOffset;
  if (off + 30 > bytes.byteLength || view.getUint32(off, true) !== LOCAL_SIGNATURE) {
    throw new Error("Corrupted PPTX archive: invalid local file header.");
  }

  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;

  if (dataEnd > bytes.byteLength) {
    throw new Error("Corrupted PPTX archive: entry payload truncated.");
  }

  const slice = bytes.subarray(dataStart, dataEnd);

  if (entry.compressionMethod === 0) {
    return Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength);
  }
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(slice, { maxOutputLength: maxBytes });
  }
  throw new Error(
    `Unsupported ZIP compression method (${entry.compressionMethod}) in PPTX.`
  );
}

function readZipEntryText(bytes: Uint8Array, entry: ZipEntry): string {
  return readZipEntryBuffer(bytes, entry, MAX_SINGLE_XML_BYTES).toString("utf8");
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    });
}

function extractTextFromSlideXml(xml: string): string {
  // Split by paragraph tags (<a:p ...>...</a:p>) so bullet points stay on separate lines
  const paragraphs: string[] = [];
  const pMatches = xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g);

  for (const pMatch of pMatches) {
    const inner = pMatch[1];
    const runs: string[] = [];
    for (const tMatch of inner.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)) {
      const decoded = decodeXmlEntities(tMatch[1]).trim();
      if (decoded) runs.push(decoded);
    }
    if (runs.length > 0) {
      paragraphs.push(runs.join(" "));
    }
  }

  // Fallback if text appears outside <a:p>
  if (paragraphs.length === 0) {
    for (const tMatch of xml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)) {
      const decoded = decodeXmlEntities(tMatch[1]).trim();
      if (decoded) paragraphs.push(decoded);
    }
  }

  return paragraphs.join("\n").trim();
}

export function inspectPptxBytes(bytes: Uint8Array): {
  valid: true;
  pageCount: number;
  fileSizeBytes: number;
} | {
  valid: false;
  error: string;
} {
  try {
    const entries = readZipCentralDirectory(bytes);
    const slideEntries = entries.filter((e) =>
      /^ppt\/slides\/slide\d+\.xml$/i.test(e.name)
    );

    if (slideEntries.length === 0) {
      return {
        valid: false,
        error:
          "This file does not contain any PowerPoint slides. Make sure it is a valid .pptx presentation.",
      };
    }

    const pageCheck = validatePdfPageCount(slideEntries.length);
    if (!pageCheck.valid) {
      return {
        valid: false,
        error: pageCheck.error!.replace("PDF", "presentation").replace(/pages/g, "slides"),
      };
    }

    return {
      valid: true,
      pageCount: slideEntries.length,
      fileSizeBytes: bytes.byteLength,
    };
  } catch (err) {
    return {
      valid: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not read this PPTX file. Make sure it is not corrupted or password-protected.",
    };
  }
}

export function extractPptxSlides(
  bytes: Uint8Array,
  options?: { maxSlides?: number; includeImages?: boolean }
): {
  pageCount: number;
  pages: ExtractedPdfPage[];
  totalCharacters: number;
  images: ExtractedSourceImage[];
} {
  const entries = readZipCentralDirectory(bytes);

  const slideEntries = entries
    .map((entry) => {
      const match = entry.name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return match ? { entry, slideNumber: Number.parseInt(match[1], 10) } : null;
    })
    .filter(
      (item): item is { entry: ZipEntry; slideNumber: number } => item !== null
    )
    .sort((a, b) => a.slideNumber - b.slideNumber);

  if (options?.maxSlides) {
    if (slideEntries.length < 1) {
      throw new Error("This presentation appears to have no slides.");
    }
    if (slideEntries.length > options.maxSlides) {
      throw new Error(
        `This presentation has ${slideEntries.length} slides (maximum ${options.maxSlides} for summarization).`
      );
    }
  } else {
    const pageCheck = validatePdfPageCount(slideEntries.length);
    if (!pageCheck.valid) {
      throw new Error(
        pageCheck.error!.replace("PDF", "presentation").replace(/pages/g, "slides")
      );
    }
  }

  const notesByNumber = new Map<number, ZipEntry>();
  for (const entry of entries) {
    const m = entry.name.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i);
    if (m) {
      notesByNumber.set(Number.parseInt(m[1], 10), entry);
    }
  }

  let totalDecompressed = 0;
  const pages: ExtractedPdfPage[] = [];

  for (let idx = 0; idx < slideEntries.length; idx++) {
    const { entry, slideNumber } = slideEntries[idx];
    totalDecompressed += entry.uncompressedSize;
    if (totalDecompressed > MAX_TOTAL_DECOMPRESSED_BYTES) {
      throw new Error("Presentation XML content exceeds safe decompression limit.");
    }

    const slideXml = readZipEntryText(bytes, entry);
    let combinedText = extractTextFromSlideXml(slideXml);

    const notesEntry = notesByNumber.get(slideNumber);
    if (notesEntry) {
      totalDecompressed += notesEntry.uncompressedSize;
      if (totalDecompressed <= MAX_TOTAL_DECOMPRESSED_BYTES) {
        const notesXml = readZipEntryText(bytes, notesEntry);
        const notesText = extractTextFromSlideXml(notesXml);
        if (notesText) {
          combinedText = combinedText
            ? `${combinedText}\nSpeaker notes: ${notesText}`
            : `Speaker notes: ${notesText}`;
        }
      }
    }

    pages.push({
      pageNumber: idx + 1,
      text: combinedText,
    });
  }

  const totalCharacters = pages.reduce((sum, p) => sum + p.text.length, 0);
  if (totalCharacters < 20) {
    throw new Error(
      "No readable text was found in this PPTX presentation. Image-only slides cannot be processed yet."
    );
  }

  const images: ExtractedSourceImage[] = [];
  if (options?.includeImages) {
    const entryByLower = new Map<string, ZipEntry>();
    for (const e of entries) {
      entryByLower.set(e.name.toLowerCase(), e);
    }

    const usedMediaPaths = new Set<string>();
    for (let idx = 0; idx < slideEntries.length && images.length < MAX_EXTRACTED_IMAGES; idx++) {
      const { slideNumber } = slideEntries[idx];
      const relsEntry = entryByLower.get(
        `ppt/slides/_rels/slide${slideNumber}.xml.rels`
      );
      if (!relsEntry) continue;

      let relsXml = "";
      try {
        relsXml = readZipEntryText(bytes, relsEntry);
      } catch {
        continue;
      }

      const slideTitle =
        pages[idx]?.text.split("\n")[0]?.trim().slice(0, 90) ||
        `Slide ${idx + 1}`;

      for (const match of relsXml.matchAll(/Target=["']([^"']*media\/[^"']+)["']/gi)) {
        if (images.length >= MAX_EXTRACTED_IMAGES) break;
        const rawTarget = match[1].replace(/^\.\.\//, "ppt/").replace(/^\/+/, "");
        const normalizedPath = rawTarget.toLowerCase().startsWith("ppt/")
          ? rawTarget.toLowerCase()
          : `ppt/${rawTarget.toLowerCase()}`;

        if (usedMediaPaths.has(normalizedPath)) continue;
        const mediaEntry = entryByLower.get(normalizedPath);
        if (!mediaEntry) continue;

        const ext = normalizedPath.split(".").pop() ?? "";
        const mimeType = IMAGE_MIME_BY_EXT[ext];
        if (!mimeType) continue;

        if (
          mediaEntry.uncompressedSize < MIN_SINGLE_IMAGE_BYTES ||
          mediaEntry.uncompressedSize > MAX_SINGLE_IMAGE_BYTES
        ) {
          continue;
        }

        try {
          const imgBuf = readZipEntryBuffer(
            bytes,
            mediaEntry,
            MAX_SINGLE_IMAGE_BYTES
          );
          usedMediaPaths.add(normalizedPath);
          images.push({
            id: `slide-${idx + 1}-fig-${images.length + 1}`,
            pageNumber: idx + 1,
            mimeType,
            dataUrl: `data:${mimeType};base64,${imgBuf.toString("base64")}`,
            caption: `${slideTitle} (Slide ${idx + 1})`,
          });
        } catch {
          // Skip unreadable or oversized media entries cleanly
        }
      }
    }
  }

  return {
    pageCount: pages.length,
    pages,
    totalCharacters,
    images,
  };
}
