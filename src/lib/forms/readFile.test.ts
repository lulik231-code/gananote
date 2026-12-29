import { describe, expect, it } from "vitest";
import { CORRUPT_FILE_MESSAGE, EMPTY_FILE_MESSAGE, NOT_DOCX_MESSAGE, friendlyUploadError, readFileBytes } from "./readFile";

const file = (parts: BlobPart[], name: string) => new File(parts, name);

describe("readFileBytes", () => {
  it("rejects an empty file with a clear message", async () => {
    await expect(readFileBytes(file([], "a.docx"), "docx")).rejects.toThrow(EMPTY_FILE_MESSAGE);
  });

  it("rejects a Word file that is not a zip", async () => {
    await expect(readFileBytes(file(["hello world"], "a.docx"), "docx")).rejects.toThrow(NOT_DOCX_MESSAGE);
  });

  it("accepts a file that starts like a zip", async () => {
    const bytes = await readFileBytes(file([new Uint8Array([0x50, 0x4b, 3, 4, 1, 2])], "a.docx"), "docx");
    expect(bytes.byteLength).toBe(6);
  });

  it("does not require the zip signature for a PDF", async () => {
    const bytes = await readFileBytes(file(["%PDF-1.4"], "a.pdf"), "pdf");
    expect(bytes.byteLength).toBeGreaterThan(0);
  });
});

describe("friendlyUploadError", () => {
  it("replaces technical zip errors", () => {
    expect(friendlyUploadError(new Error("End of data reached (data length = 0, asked index = 4). Corrupted zip"))).toBe(CORRUPT_FILE_MESSAGE);
  });

  it("keeps our own Hebrew messages", () => {
    expect(friendlyUploadError(new Error("לא מצאתי בטופס מקומות לכתיבה."))).toBe("לא מצאתי בטופס מקומות לכתיבה.");
  });

  it("hides other English errors", () => {
    expect(friendlyUploadError(new Error("TypeError: x is undefined"))).not.toContain("TypeError");
  });
});
