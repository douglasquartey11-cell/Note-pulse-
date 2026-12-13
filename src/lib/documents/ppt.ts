import { validatePdfPageCount } from "@/lib/pdf/validation";
import type { ExtractedPdfPage } from "@/lib/ai/schemas";

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;

// MS-PPT Record Types
const RT_SLIDE = 0x03ee;
const RT_SLIDE_PERSIST_ATOM = 0x03f3;
const RT_TEXT_CHARS_ATOM = 0x0fa0;
const RT_TEXT_BYTES_ATOM = 0x0fa8;
const RT_SLIDE_LIST_WITH_TEXT = 0x0ff0;

interface OleDirectoryEntry {
  name: string;
  objectType: number;
  startSector: number;
  streamSize: number;
}

function readSectorChain(
  bytes: Uint8Array,
  fat: Uint32Array,
  startSector: number,
  sectorSize: number,
  maxBytes?: number
): Uint8Array {
  const chunks: Uint8Array[] = [];
  const visited = new Set<number>();
  let sector = startSector;
  let total = 0;

  while (
    sector !== ENDOFCHAIN &&
    sector !== FREESECT &&
    sector < fat.length &&
    !visited.has(sector)
  ) {
    visited.add(sector);
    const offset = (sector + 1) * sectorSize;
    if (offset >= bytes.byteLength) break;

    const end = Math.min(offset + sectorSize, bytes.byteLength);
    chunks.push(bytes.subarray(offset, end));
    total += end - offset;

    if (maxBytes !== undefined && total >= maxBytes) break;
    sector = fat[sector];
  }

  const outputSize =
    maxBytes !== undefined ? Math.min(total, maxBytes) : total;
  const out = new Uint8Array(outputSize);
  let pos = 0;
  for (const chunk of chunks) {
    const copyLen = Math.min(chunk.byteLength, outputSize - pos);
    if (copyLen <= 0) break;
    out.set(chunk.subarray(0, copyLen), pos);
    pos += copyLen;
  }
  return out;
}

function readMiniStreamChain(
  miniStream: Uint8Array,
  miniFat: Uint32Array,
  startSector: number,
  miniSectorSize: number,
  streamSize: number
): Uint8Array {
  const out = new Uint8Array(streamSize);
  const visited = new Set<number>();
  let sector = startSector;
  let pos = 0;

  while (
    sector !== ENDOFCHAIN &&
    sector !== FREESECT &&
    sector < miniFat.length &&
    pos < streamSize &&
    !visited.has(sector)
  ) {
    visited.add(sector);
    const offset = sector * miniSectorSize;
    if (offset >= miniStream.byteLength) break;
    const copyLen = Math.min(
      miniSectorSize,
      miniStream.byteLength - offset,
      streamSize - pos
    );
    out.set(miniStream.subarray(offset, offset + copyLen), pos);
    pos += copyLen;
    sector = miniFat[sector];
  }

  return out;
}

/**
 * Extracts the `PowerPoint Document` binary stream from a legacy OLE2 (.ppt) Compound File.
 */
function extractPowerPointDocumentStream(bytes: Uint8Array): Uint8Array {
  if (bytes.byteLength < 512) {
    throw new Error("File is too small to be a valid .ppt presentation.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorShift = view.getUint16(30, true);
  const miniSectorShift = view.getUint16(32, true);
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;

  if (sectorSize !== 512 && sectorSize !== 4096) {
    throw new Error("Unsupported OLE2 sector size in .ppt file.");
  }

  const firstDirSector = view.getUint32(48, true);
  const miniStreamCutoff = view.getUint32(56, true) || 4096;
  const firstMiniFatSector = view.getUint32(60, true);
  const firstDifatSector = view.getUint32(68, true);
  const numDifatSectors = view.getUint32(72, true);

  // 1. Collect FAT sector numbers from header DIFAT (109 entries at offset 76) + DIFAT chain
  const fatSectorIds: number[] = [];
  for (let i = 0; i < 109; i++) {
    const sid = view.getUint32(76 + i * 4, true);
    if (sid !== FREESECT && sid !== ENDOFCHAIN && sid !== DIFSECT && sid !== FATSECT) {
      fatSectorIds.push(sid);
    }
  }

  let difatSector = firstDifatSector;
  const visitedDifat = new Set<number>();
  let difatCount = 0;
  const entriesPerSector = sectorSize / 4;

  while (
    difatSector !== ENDOFCHAIN &&
    difatSector !== FREESECT &&
    difatCount < numDifatSectors &&
    !visitedDifat.has(difatSector)
  ) {
    visitedDifat.add(difatSector);
    difatCount += 1;
    const offset = (difatSector + 1) * sectorSize;
    if (offset + sectorSize > bytes.byteLength) break;

    for (let i = 0; i < entriesPerSector - 1; i++) {
      const sid = view.getUint32(offset + i * 4, true);
      if (sid !== FREESECT && sid !== ENDOFCHAIN) {
        fatSectorIds.push(sid);
      }
    }
    difatSector = view.getUint32(offset + (entriesPerSector - 1) * 4, true);
  }

  // 2. Assemble FAT
  const fat = new Uint32Array(fatSectorIds.length * entriesPerSector);
  for (let s = 0; s < fatSectorIds.length; s++) {
    const offset = (fatSectorIds[s] + 1) * sectorSize;
    if (offset + sectorSize > bytes.byteLength) continue;
    for (let i = 0; i < entriesPerSector; i++) {
      fat[s * entriesPerSector + i] = view.getUint32(offset + i * 4, true);
    }
  }

  // 3. Parse directory entries (128 bytes each)
  const dirBytes = readSectorChain(bytes, fat, firstDirSector, sectorSize);
  const dirView = new DataView(
    dirBytes.buffer,
    dirBytes.byteOffset,
    dirBytes.byteLength
  );
  const utf16 = new TextDecoder("utf-16le");
  const entries: OleDirectoryEntry[] = [];

  for (let off = 0; off + 128 <= dirBytes.byteLength; off += 128) {
    const nameByteLen = dirView.getUint16(off + 64, true);
    const objectType = dirView.getUint8(off + 66);
    if (objectType === 0 || nameByteLen < 2 || nameByteLen > 64) continue;

    const rawName = utf16
      .decode(dirBytes.subarray(off, off + nameByteLen - 2))
      .replace(/\0+$/, "");
    const startSector = dirView.getUint32(off + 116, true);
    const streamSize = dirView.getUint32(off + 120, true);

    entries.push({
      name: rawName,
      objectType,
      startSector,
      streamSize,
    });
  }

  const pptEntry = entries.find(
    (e) => e.name.toLowerCase() === "powerpoint document"
  );
  if (!pptEntry) {
    throw new Error(
      "This OLE2 file does not contain a PowerPoint Document stream. Make sure it is a valid .ppt presentation."
    );
  }

  if (pptEntry.streamSize === 0) {
    throw new Error("PowerPoint Document stream is empty.");
  }

  // Use MiniStream if smaller than cutoff
  if (
    pptEntry.streamSize < miniStreamCutoff &&
    firstMiniFatSector !== ENDOFCHAIN &&
    firstMiniFatSector !== FREESECT
  ) {
    const rootEntry = entries.find((e) => e.objectType === 5);
    if (rootEntry && rootEntry.streamSize > 0) {
      const miniStream = readSectorChain(
        bytes,
        fat,
        rootEntry.startSector,
        sectorSize,
        rootEntry.streamSize
      );
      const miniFatBytes = readSectorChain(
        bytes,
        fat,
        firstMiniFatSector,
        sectorSize
      );
      const miniFatView = new DataView(
        miniFatBytes.buffer,
        miniFatBytes.byteOffset,
        miniFatBytes.byteLength
      );
      const miniFat = new Uint32Array(Math.floor(miniFatBytes.byteLength / 4));
      for (let i = 0; i < miniFat.length; i++) {
        miniFat[i] = miniFatView.getUint32(i * 4, true);
      }
      return readMiniStreamChain(
        miniStream,
        miniFat,
        pptEntry.startSector,
        miniSectorSize,
        pptEntry.streamSize
      );
    }
  }

  return readSectorChain(
    bytes,
    fat,
    pptEntry.startSector,
    sectorSize,
    pptEntry.streamSize
  );
}

function cleanSlideText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function parsePptRecords(stream: Uint8Array): {
  slideCount: number;
  slideTexts: string[];
} {
  const view = new DataView(
    stream.buffer,
    stream.byteOffset,
    stream.byteLength
  );
  const utf16 = new TextDecoder("utf-16le");
  const latin1 = new TextDecoder("latin1");

  const outlineBuckets: string[][] = [];
  const slideContainerBuckets: string[][] = [];

  const walk = (
    start: number,
    end: number,
    context: "root" | "slide_list" | "slide",
    currentBucket: string[] | null,
    depth: number
  ) => {
    if (depth > 24) return;
    let cursor = start;

    while (cursor + 8 <= end) {
      const verInst = view.getUint16(cursor, true);
      const recVer = verInst & 0x0f;
      const recType = view.getUint16(cursor + 2, true);
      const recLen = view.getUint32(cursor + 4, true);

      const bodyStart = cursor + 8;
      const bodyEnd = bodyStart + recLen;
      if (bodyEnd > end || bodyEnd < bodyStart) break;

      if (recType === RT_SLIDE_LIST_WITH_TEXT && recVer === 0x0f) {
        // Walk children sequentially: each RT_SlidePersistAtom begins a new slide's text bucket
        let listBucket: string[] | null = null;
        let child = bodyStart;
        while (child + 8 <= bodyEnd) {
          const cVerInst = view.getUint16(child, true);
          const cVer = cVerInst & 0x0f;
          const cType = view.getUint16(child + 2, true);
          const cLen = view.getUint32(child + 4, true);
          const cStart = child + 8;
          const cEnd = cStart + cLen;
          if (cEnd > bodyEnd || cEnd < cStart) break;

          if (cType === RT_SLIDE_PERSIST_ATOM) {
            listBucket = [];
            outlineBuckets.push(listBucket);
          } else if (cType === RT_TEXT_CHARS_ATOM && listBucket) {
            const txt = cleanSlideText(utf16.decode(stream.subarray(cStart, cEnd)));
            if (txt) listBucket.push(txt);
          } else if (cType === RT_TEXT_BYTES_ATOM && listBucket) {
            const txt = cleanSlideText(latin1.decode(stream.subarray(cStart, cEnd)));
            if (txt) listBucket.push(txt);
          } else if (cVer === 0x0f && listBucket) {
            walk(cStart, cEnd, "slide_list", listBucket, depth + 1);
          }
          child = cEnd;
        }
      } else if (recType === RT_SLIDE && recVer === 0x0f) {
        const bucket: string[] = [];
        slideContainerBuckets.push(bucket);
        walk(bodyStart, bodyEnd, "slide", bucket, depth + 1);
      } else if (recType === RT_TEXT_CHARS_ATOM && currentBucket) {
        const txt = cleanSlideText(
          utf16.decode(stream.subarray(bodyStart, bodyEnd))
        );
        if (txt) currentBucket.push(txt);
      } else if (recType === RT_TEXT_BYTES_ATOM && currentBucket) {
        const txt = cleanSlideText(
          latin1.decode(stream.subarray(bodyStart, bodyEnd))
        );
        if (txt) currentBucket.push(txt);
      } else if (recVer === 0x0f) {
        walk(bodyStart, bodyEnd, context, currentBucket, depth + 1);
      }

      cursor = bodyEnd;
    }
  };

  walk(0, stream.byteLength, "root", null, 0);

  const slideCount = Math.max(
    slideContainerBuckets.length,
    outlineBuckets.length
  );

  const slideTexts: string[] = [];
  for (let i = 0; i < slideCount; i++) {
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const part of [
      ...(outlineBuckets[i] ?? []),
      ...(slideContainerBuckets[i] ?? []),
    ]) {
      const normalized = part.trim();
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        combined.push(normalized);
      }
    }
    slideTexts.push(combined.join("\n"));
  }

  return { slideCount, slideTexts };
}

export function inspectPptBytes(bytes: Uint8Array): {
  valid: true;
  pageCount: number;
  fileSizeBytes: number;
} | {
  valid: false;
  error: string;
} {
  try {
    const stream = extractPowerPointDocumentStream(bytes);
    const { slideCount } = parsePptRecords(stream);

    if (slideCount < 1) {
      return {
        valid: false,
        error:
          "No slides were detected in this .ppt file. Try re-saving it as .pptx or .pdf.",
      };
    }

    const pageCheck = validatePdfPageCount(slideCount);
    if (!pageCheck.valid) {
      return {
        valid: false,
        error: pageCheck.error!.replace("PDF", "presentation").replace(/pages/g, "slides"),
      };
    }

    return {
      valid: true,
      pageCount: slideCount,
      fileSizeBytes: bytes.byteLength,
    };
  } catch (err) {
    return {
      valid: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not read this .ppt file. Make sure it is not corrupted or password-protected.",
    };
  }
}

export function extractPptSlides(bytes: Uint8Array): {
  pageCount: number;
  pages: ExtractedPdfPage[];
  totalCharacters: number;
} {
  const stream = extractPowerPointDocumentStream(bytes);
  const { slideCount, slideTexts } = parsePptRecords(stream);

  const pageCheck = validatePdfPageCount(slideCount);
  if (!pageCheck.valid) {
    throw new Error(
      pageCheck.error!.replace("PDF", "presentation").replace(/pages/g, "slides")
    );
  }

  const pages: ExtractedPdfPage[] = slideTexts.map((text, idx) => ({
    pageNumber: idx + 1,
    text,
  }));

  const totalCharacters = pages.reduce((sum, p) => sum + p.text.length, 0);
  if (totalCharacters < 20) {
    throw new Error(
      "No readable text was found in this .ppt presentation. Image-only or encrypted slides cannot be processed."
    );
  }

  return {
    pageCount: slideCount,
    pages,
    totalCharacters,
  };
}
