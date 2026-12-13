import zlib from "node:zlib";
import type { ExtractedPdfPage } from "@/lib/ai/schemas";

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

const MAX_SINGLE_ENTRY_BYTES = 5 * 1024 * 1024; // 5 MB per chapter/XML entry
const MAX_TOTAL_DECOMPRESSED_BYTES = 60 * 1024 * 1024; // 60 MB zip-bomb guard for full books
const MAX_BOOK_SECTIONS = 1000;

interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function readZipDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 22) {
    throw new Error("File is too small to be a valid EPUB book.");
  }

  const minOffset = Math.max(0, bytes.byteLength - 65_557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid EPUB archive: missing ZIP directory.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (cdOffset + cdSize > bytes.byteLength) {
    throw new Error("Corrupted EPUB archive: directory out of bounds.");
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

function readZipText(bytes: Uint8Array, entry: ZipEntry): string {
  if (entry.uncompressedSize > MAX_SINGLE_ENTRY_BYTES) {
    throw new Error("EPUB chapter entry exceeds safe size limit.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const off = entry.localHeaderOffset;
  if (off + 30 > bytes.byteLength || view.getUint32(off, true) !== LOCAL_SIGNATURE) {
    throw new Error("Corrupted EPUB archive: invalid local header.");
  }

  const nameLen = view.getUint16(off + 26, true);
  const extraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.byteLength) {
    throw new Error("Corrupted EPUB archive: chapter entry truncated.");
  }

  const slice = bytes.subarray(dataStart, dataEnd);
  let rawBuffer: Buffer;
  if (entry.compressionMethod === 0) {
    rawBuffer = Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength);
  } else if (entry.compressionMethod === 8) {
    rawBuffer = zlib.inflateRawSync(slice, {
      maxOutputLength: MAX_SINGLE_ENTRY_BYTES,
    });
  } else {
    throw new Error(
      `Unsupported ZIP compression method (${entry.compressionMethod}) in EPUB.`
    );
  }
  return rawBuffer.toString("utf8");
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

export function stripXhtmlToPlainText(xhtml: string): string {
  const withoutNoise = xhtml
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ");

  const withBreaks = withoutNoise
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr|section|article)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(withBreaks)
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function resolveRelativePath(baseDir: string, href: string): string {
  const cleanHref = decodeURIComponent(href.split("#")[0].split("?")[0]);
  const combined = baseDir ? `${baseDir}/${cleanHref}` : cleanHref;
  const segments = combined.split("/");
  const resolved: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") resolved.pop();
    else resolved.push(seg);
  }
  return resolved.join("/");
}

/**
 * Extracts ordered chapter/section text from an EPUB book archive.
 */
export function extractEpubChapters(bytes: Uint8Array): {
  pageCount: number;
  pages: ExtractedPdfPage[];
  totalCharacters: number;
  unitLabel: "chapter";
} {
  const entries = readZipDirectory(bytes);
  const byName = new Map<string, ZipEntry>();
  for (const e of entries) {
    byName.set(e.name, e);
    byName.set(e.name.toLowerCase(), e);
  }

  let totalDecompressed = 0;
  const readSafe = (entry: ZipEntry): string => {
    totalDecompressed += entry.uncompressedSize;
    if (totalDecompressed > MAX_TOTAL_DECOMPRESSED_BYTES) {
      throw new Error("EPUB content exceeds the maximum safe decompressed size.");
    }
    return readZipText(bytes, entry);
  };

  let orderedTargets: ZipEntry[] = [];

  // 1. Follow EPUB standard container.xml -> OPF manifest + spine order
  const containerEntry = byName.get("META-INF/container.xml") ?? byName.get("meta-inf/container.xml");
  if (containerEntry) {
    const containerXml = readSafe(containerEntry);
    const rootPathMatch = containerXml.match(/full-path=["']([^"']+)["']/i);
    if (rootPathMatch) {
      const opfPath = rootPathMatch[1];
      const opfEntry = byName.get(opfPath) ?? byName.get(opfPath.toLowerCase());
      if (opfEntry) {
        const opfXml = readSafe(opfEntry);
        const opfDir = opfPath.includes("/")
          ? opfPath.slice(0, opfPath.lastIndexOf("/"))
          : "";

        const manifest = new Map<string, string>();
        for (const match of opfXml.matchAll(/<item\b([^>]+)>/gi)) {
          const attrs = match[1];
          const idMatch = attrs.match(/\bid=["']([^"']+)["']/i);
          const hrefMatch = attrs.match(/\bhref=["']([^"']+)["']/i);
          if (idMatch && hrefMatch) {
            manifest.set(idMatch[1], resolveRelativePath(opfDir, hrefMatch[1]));
          }
        }

        const spineTargets: ZipEntry[] = [];
        for (const match of opfXml.matchAll(/<itemref\b([^>]+)>/gi)) {
          const idrefMatch = match[1].match(/\bidref=["']([^"']+)["']/i);
          if (!idrefMatch) continue;
          const targetPath = manifest.get(idrefMatch[1]);
          if (!targetPath) continue;
          const found = byName.get(targetPath) ?? byName.get(targetPath.toLowerCase());
          if (found) spineTargets.push(found);
        }

        if (spineTargets.length > 0) {
          orderedTargets = spineTargets;
        }
      }
    }
  }

  // Fallback if container/spine missing: gather all XHTML/HTML entries sorted alphabetically
  if (orderedTargets.length === 0) {
    orderedTargets = entries
      .filter((e) => /\.(xhtml|html|htm)$/i.test(e.name) && !e.name.startsWith("__MACOSX"))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  if (orderedTargets.length === 0) {
    throw new Error("No readable chapters were found in this EPUB book.");
  }

  const pages: ExtractedPdfPage[] = [];
  for (const entry of orderedTargets.slice(0, MAX_BOOK_SECTIONS)) {
    const raw = readSafe(entry);
    const cleaned = stripXhtmlToPlainText(raw);
    if (cleaned.length >= 25) {
      pages.push({
        pageNumber: pages.length + 1,
        text: cleaned,
      });
    }
  }

  const totalCharacters = pages.reduce((sum, p) => sum + p.text.length, 0);
  if (totalCharacters < 40) {
    throw new Error(
      "No readable text was found in this EPUB book (DRM-protected books cannot be extracted)."
    );
  }

  return {
    pageCount: pages.length,
    pages,
    totalCharacters,
    unitLabel: "chapter",
  };
}

/**
 * Splits a plain text / Markdown book or notes file into logical numbered sections (~3,000 chars each).
 */
export function extractPlainTextBook(bytes: Uint8Array): {
  pageCount: number;
  pages: ExtractedPdfPage[];
  totalCharacters: number;
  unitLabel: "section";
} {
  const raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trim();
  if (raw.length < 40) {
    throw new Error("Text file does not contain enough readable content to summarize.");
  }

  const paragraphs = raw.replace(/\r\n/g, "\n").split(/\n{2,}/);
  const pages: ExtractedPdfPage[] = [];
  let bucket = "";

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (bucket.length > 0 && bucket.length + trimmed.length > 3_200) {
      pages.push({ pageNumber: pages.length + 1, text: bucket });
      bucket = trimmed;
      if (pages.length >= MAX_BOOK_SECTIONS) break;
    } else {
      bucket = bucket ? `${bucket}\n\n${trimmed}` : trimmed;
    }
  }
  if (bucket && pages.length < MAX_BOOK_SECTIONS) {
    pages.push({ pageNumber: pages.length + 1, text: bucket });
  }

  const totalCharacters = pages.reduce((sum, p) => sum + p.text.length, 0);
  return {
    pageCount: pages.length,
    pages,
    totalCharacters,
    unitLabel: "section",
  };
}
