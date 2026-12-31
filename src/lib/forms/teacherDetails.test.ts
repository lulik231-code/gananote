import { describe, it, expect } from "vitest";
import { detailValues } from "./teacherDetails";
import type { TemplateField } from "./customForm";

const f = (id: string, label: string, row = 0, extra: Partial<TemplateField> = {}): TemplateField => ({
  id, label, kind: "teacher", multiline: false, loc: { t: "cell", tbl: 1, row, cell: id === "b" ? 2 : 1 }, ...extra,
});

describe("teacher details written into a form", () => {
  const details = { phone: "050-0000000", address: "רחוב הדוגמה 1", school: "גן הדס", email: "a@b.co" };
  it("matches labels, once per row, and leaves everything else", () => {
    const out = detailValues(
      [
        f("a", "מס' טלפון", 3),
        f("b", "מס' טלפון", 3),
        f("c", "כתובת המסגרת", 2),
        f("d", "שם המסגרת או מס' גן", 0),
        f("e", "מייל", 4),
        f("g", "שם הגננת", 5),
        f("h", "מצליח לעבוד בקבוצות קטנות", 6, { rating: { row: "r", criterion: "x", option: "y" } }),
        f("i", "טלפון", 7, { kind: "observation" }),
      ],
      details,
    );
    expect(out).toEqual({ a: "050-0000000", c: "רחוב הדוגמה 1", d: "גן הדס", e: "a@b.co" });
  });
  it("writes nothing for a detail that was not saved", () => {
    expect(detailValues([f("a", "מס' הילדים בגן")], details)).toEqual({});
  });
});
