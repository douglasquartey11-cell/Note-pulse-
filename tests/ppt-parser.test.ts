import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { detectLectureFileKind } from "@/lib/pdf/validation";
import { extractPptxSlides, inspectPptxBytes } from "@/lib/documents/pptx";
import { extractPptSlides, inspectPptBytes } from "@/lib/documents/ppt";

/**
 * Helper: builds a minimal valid ZIP archive (.pptx) in memory using deflateRawSync.
 */
function buildZip(files: Array<{ name: string; content: string }>): Uint8Array {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const rawBuf = Buffer.from(file.content, "utf8");
    const compBuf = zlib.deflateRawSync(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localParts.push(local, compBuf);
    cdParts.push(cd);
    offset += local.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]));
}

/**
 * Helper: builds a minimal valid OLE2 Compound File (.ppt) containing a
 * `PowerPoint Document` stream with RT_Slide containers and UTF-16LE / Latin-1 text atoms.
 */
function buildLegacyPpt(slides: Array<{ title: string; body: string }>): Uint8Array {
  const slideBuffers: Buffer[] = slides.map((slide) => {
    const titleUtf16 = Buffer.from(slide.title, "utf16le");
    const titleAtom = Buffer.alloc(8 + titleUtf16.length);
    titleAtom.writeUInt16LE(0x0000, 0); // atom version 0
    titleAtom.writeUInt16LE(0x0fa0, 2); // RT_TextCharsAtom
    titleAtom.writeUInt32LE(titleUtf16.length, 4);
    titleUtf16.copy(titleAtom, 8);

    const bodyLatin1 = Buffer.from(slide.body, "latin1");
    const bodyAtom = Buffer.alloc(8 + bodyLatin1.length);
    bodyAtom.writeUInt16LE(0x0000, 0);
    bodyAtom.writeUInt16LE(0x0fa8, 2); // RT_TextBytesAtom
    bodyAtom.writeUInt32LE(bodyLatin1.length, 4);
    bodyLatin1.copy(bodyAtom, 8);

    const children = Buffer.concat([titleAtom, bodyAtom]);
    const container = Buffer.alloc(8 + children.length);
    container.writeUInt16LE(0x000f, 0); // container version 0xF
    container.writeUInt16LE(0x03ee, 2); // RT_Slide
    container.writeUInt32LE(children.length, 4);
    children.copy(container, 8);
    return container;
  });

  const pptStream = Buffer.concat(slideBuffers);
  // Pad stream to >= 4096 bytes so it uses regular FAT sectors cleanly
  const streamSize = Math.max(4096, pptStream.length);
  const streamSectorCount = Math.ceil(streamSize / 512);

  // Layout (512-byte sectors):
  // Header (512B), Sector 0 = FAT, Sector 1 = Directory, Sectors 2..(2+N-1) = PowerPoint Document
  const totalSectors = 2 + streamSectorCount;
  const file = Buffer.alloc((1 + totalSectors) * 512, 0);

  // OLE2 magic header
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(file, 0);
  file.writeUInt16LE(0x003e, 24); // minor version
  file.writeUInt16LE(0x0003, 26); // v3
  file.writeUInt16LE(0xfffe, 28); // little endian
  file.writeUInt16LE(9, 30); // sector shift = 512 bytes
  file.writeUInt16LE(6, 32); // mini sector shift = 64 bytes
  file.writeUInt32LE(1, 44); // 1 FAT sector
  file.writeUInt32LE(1, 48); // first directory sector = 1
  file.writeUInt32LE(4096, 56); // mini stream cutoff
  file.writeUInt32LE(0xfffffffe, 60); // no MiniFAT
  file.writeUInt32LE(0xfffffffe, 68); // no extra DIFAT
  file.writeUInt32LE(0, 72); // 0 DIFAT sectors
  // DIFAT[0] = sector 0, rest FREESECT
  file.writeUInt32LE(0, 76);
  for (let i = 1; i < 109; i++) {
    file.writeUInt32LE(0xffffffff, 76 + i * 4);
  }

  // Sector 0 (offset 512): FAT
  const fatOffset = 512;
  file.fill(0xff, fatOffset, fatOffset + 512);
  file.writeUInt32LE(0xfffffffd, fatOffset + 0 * 4); // FATSECT
  file.writeUInt32LE(0xfffffffe, fatOffset + 1 * 4); // Dir ENDOFCHAIN
  for (let i = 0; i < streamSectorCount; i++) {
    const sectorIdx = 2 + i;
    const next = i === streamSectorCount - 1 ? 0xfffffffe : sectorIdx + 1;
    file.writeUInt32LE(next, fatOffset + sectorIdx * 4);
  }

  // Sector 1 (offset 1024): Directory (Entry 0 = Root Entry, Entry 1 = PowerPoint Document)
  const dirOffset = 1024;
  const writeDirEntry = (
    slot: number,
    name: string,
    objectType: number,
    startSector: number,
    size: number
  ) => {
    const off = dirOffset + slot * 128;
    const nameUtf16 = Buffer.from(`${name}\0`, "utf16le");
    nameUtf16.copy(file, off);
    file.writeUInt16LE(nameUtf16.length, off + 64);
    file.writeUInt8(objectType, off + 66);
    file.writeUInt32LE(startSector, off + 116);
    file.writeUInt32LE(size, off + 120);
  };

  writeDirEntry(0, "Root Entry", 5, 0xfffffffe, 0);
  writeDirEntry(1, "PowerPoint Document", 2, 2, pptStream.length);

  // Sector 2+ (offset 1536): PowerPoint Document payload
  pptStream.copy(file, 1536);

  return new Uint8Array(file);
}

describe("PPTX and legacy PPT validation & text extraction", () => {
  it("detects PDF, PPTX, and legacy PPT signatures accurately", () => {
    expect(detectLectureFileKind(new TextEncoder().encode("%PDF-1.7"))).toBe("pdf");
    expect(detectLectureFileKind(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe("pptx");
    expect(
      detectLectureFileKind(
        new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
      )
    ).toBe("ppt");
    expect(detectLectureFileKind(new TextEncoder().encode("plain text"))).toBeNull();
  });

  it("inspects and extracts slides + speaker notes from .pptx archives", () => {
    const pptx = buildZip([
      {
        name: "ppt/slides/slide2.xml",
        content:
          "<p:sld><a:p><a:t>Enzyme Kinetics &amp; Km</a:t></a:p><a:p><a:t>Lower Km indicates higher substrate affinity.</a:t></a:p></p:sld>",
      },
      {
        name: "ppt/slides/slide1.xml",
        content:
          "<p:sld><a:p><a:t>Introduction to Biochemistry</a:t></a:p><a:p><a:t>Proteins fold into 3D structures.</a:t></a:p></p:sld>",
      },
      {
        name: "ppt/notesSlides/notesSlide1.xml",
        content: "<p:notes><a:p><a:t>Remember hydrogen bonding on exams.</a:t></a:p></p:notes>",
      },
    ]);

    const inspected = inspectPptxBytes(pptx);
    expect(inspected.valid).toBe(true);
    if (inspected.valid) {
      expect(inspected.pageCount).toBe(2);
    }

    const extracted = extractPptxSlides(pptx);
    expect(extracted.pageCount).toBe(2);
    expect(extracted.pages[0].pageNumber).toBe(1);
    expect(extracted.pages[0].text).toContain("Introduction to Biochemistry");
    expect(extracted.pages[0].text).toContain("Remember hydrogen bonding on exams.");
    expect(extracted.pages[1].pageNumber).toBe(2);
    expect(extracted.pages[1].text).toContain("Enzyme Kinetics & Km");
  });

  it("rejects PPTX decks exceeding 100 slides", () => {
    const files = Array.from({ length: 101 }, (_, i) => ({
      name: `ppt/slides/slide${i + 1}.xml`,
      content: `<p:sld><a:p><a:t>Slide ${i + 1} content</a:t></a:p></p:sld>`,
    }));
    const oversized = buildZip(files);
    const inspected = inspectPptxBytes(oversized);
    expect(inspected.valid).toBe(false);
    if (!inspected.valid) {
      expect(inspected.error).toContain("100 slides");
    }
  });

  it("inspects and extracts UTF-16LE and Latin-1 slide text from legacy binary .ppt files", () => {
    const ppt = buildLegacyPpt([
      {
        title: "Thermodynamics Overview",
        body: "First law: energy cannot be created or destroyed.",
      },
      {
        title: "Entropy & Spontaneity",
        body: "Gibbs free energy deltaG = deltaH - T*deltaS.",
      },
    ]);

    expect(detectLectureFileKind(ppt)).toBe("ppt");

    const inspected = inspectPptBytes(ppt);
    expect(inspected.valid).toBe(true);
    if (inspected.valid) {
      expect(inspected.pageCount).toBe(2);
    }

    const extracted = extractPptSlides(ppt);
    expect(extracted.pageCount).toBe(2);
    expect(extracted.pages[0].text).toContain("Thermodynamics Overview");
    expect(extracted.pages[0].text).toContain("energy cannot be created");
    expect(extracted.pages[1].text).toContain("Entropy & Spontaneity");
    expect(extracted.pages[1].text).toContain("Gibbs free energy");
  });
});
