import { describe, it, expect } from "vitest";
import { wrapLines, fitText } from "./customPages";

const measure = (s: string) => s.length * 10;

describe("text that fits a writing place", () => {
  it("wraps by words and keeps line breaks", () => {
    expect(wrapLines("אחת שתיים שלוש\nארבע", 100, measure)).toEqual(["אחת שתיים", "שלוש", "ארבע"]);
  });
  it("shrinks the font until the text fits, and says when it cannot", () => {
    const at = (s: string, size: number) => s.length * size * 0.5;
    const ok = fitText("משפט קצר", 300, 40, 2339, at);
    expect(ok.fits).toBe(true);
    expect(ok.lines).toHaveLength(1);
    const long = fitText("מילה ".repeat(400), 300, 40, 2339, at);
    expect(long.fits).toBe(false);
  });
});
