import { describe, expect, it } from "vitest";
import {
  buildFlashcardImageFilename,
  wrapTextLines,
} from "@/lib/flashcards/export-image";
import { crc32, createZipArchive } from "@/lib/flashcards/zip";

describe("flashcard image export helpers", () => {
  it("wraps text by maxWidth and preserves explicit paragraphs", () => {
    const lines = wrapTextLines("Alpha beta gamma\n\nDelta epsilon zeta", {
      maxWidth: 10,
      measureText: (s) => s.length,
    });

    expect(lines).toEqual([
      "Alpha beta",
      "gamma",
      "",
      "Delta",
      "epsilon",
      "zeta",
    ]);
  });

  it("splits overlong single tokens cleanly without dropping characters", () => {
    const lines = wrapTextLines("supercalifragilistic", {
      maxWidth: 6,
      measureText: (s) => s.length,
    });

    expect(lines).toEqual(["superc", "alifra", "gilist", "ic"]);
    expect(lines.join("")).toBe("supercalifragilistic");
  });

  it("builds safe PNG filenames with page number and optional index", () => {
    expect(
      buildFlashcardImageFilename({
        front: "What is a 4-to-1 Multiplexer?",
        source_page: 7,
      })
    ).toBe("what-is-a-4-to-1-multiplexer-p7.png");

    expect(
      buildFlashcardImageFilename(
        { front: "!!!", source_page: 2 },
        0
      )
    ).toBe("01-flashcard-p2.png");
  });

  it("computes standard IEEE CRC-32 checksum", () => {
    const bytes = new TextEncoder().encode("123456789");
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it("packs multiple PNG entries into a valid STORE ZIP archive", () => {
    const fileA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x01, 0x02]);
    const fileB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x03, 0x04, 0x05]);

    const zip = createZipArchive([
      { name: "01-card-a-p1.png", data: fileA },
      { name: "02-card-b-p2.png", data: fileB },
    ]);

    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

    // Local file header signature at byte 0: PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);

    // End of Central Directory signature at the last 22 bytes: PK\x05\x06
    const eocdOffset = zip.byteLength - 22;
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    // Total entries in EOCD
    expect(view.getUint16(eocdOffset + 8, true)).toBe(2);
    expect(view.getUint16(eocdOffset + 10, true)).toBe(2);

    // Central directory starts at the offset recorded in EOCD
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    expect(view.getUint32(cdOffset, true)).toBe(0x02014b50);

    // Filenames are embedded cleanly in UTF-8
    const asciiText = new TextDecoder().decode(zip);
    expect(asciiText).toContain("01-card-a-p1.png");
    expect(asciiText).toContain("02-card-b-p2.png");
  });
});
