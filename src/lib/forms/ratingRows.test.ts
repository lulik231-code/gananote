// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { findDocxSlots, fillDocxBytes } from "./customDocx";
import { detectRatingRows, groupRatingRows, RATING_MARK } from "./ratingRows";
import type { TemplateField } from "./customForm";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
async function makeDocx(bodyXml: string) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", "<Types/>");
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${bodyXml}</w:body></w:document>`);
  return zip.generateAsync({ type: "uint8array" });
}
const p = (t: string) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const cell = (t: string) => `<w:tc>${t ? p(t) : "<w:p/>"}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.map(cell).join("")}</w:tr>`;

const ratingTable =
  "<w:tbl>" +
  row("קריטריון", "מצליח", "מתקשה", "מתקשה מאוד", "הערות") +
  row("מצליח לעבוד בקבוצות קטנות", "", "", "", "") +
  row("יכולת למידה של חומר חדש", "", "", "", "") +
  "</w:tbl>";

describe("rating tables in a Word form", () => {
  it("finds the rating rows, keeps the notes column out, and writes a mark in the chosen cell", async () => {
    const bytes = await makeDocx(p("שאלון") + ratingTable);
    const slots = await findDocxSlots(bytes);
    const ratings = detectRatingRows(slots);

    // 2 rows x 3 options are ratings; the 2 notes cells are not
    expect(slots.length).toBe(8);
    expect(ratings.size).toBe(6);
    const options = [...ratings.values()].map((r) => r.option);
    expect(options).not.toContain("הערות");
    expect(new Set([...ratings.values()].map((r) => r.row)).size).toBe(2);

    const fields: TemplateField[] = slots.map((s) => ({
      id: s.id, label: s.label, kind: "teacher", multiline: false, loc: s.loc, rating: ratings.get(s.id),
    }));
    const rows = groupRatingRows(fields);
    expect(rows.map((r) => r.criterion)).toEqual(["מצליח לעבוד בקבוצות קטנות", "יכולת למידה של חומר חדש"]);
    expect(rows[0].options.map((o) => o.name)).toEqual(["מצליח", "מתקשה", "מתקשה מאוד"]);

    // Choose "מתקשה" in the first row and "מצליח" in the second
    const values: Record<string, string> = {};
    values[rows[0].options[1].fieldId] = RATING_MARK;
    values[rows[1].options[0].fieldId] = RATING_MARK;
    const out = await fillDocxBytes(bytes, slots, values);
    const xml = await (await JSZip.loadAsync(out)).file("word/document.xml")!.async("string");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const trs = Array.from(doc.getElementsByTagNameNS(W, "tr"));
    const cellTexts = (tr: Element) =>
      Array.from(tr.getElementsByTagNameNS(W, "tc")).map((tc) =>
        Array.from(tc.getElementsByTagNameNS(W, "t")).map((t) => t.textContent).join(""),
      );
    expect(cellTexts(trs[1])).toEqual(["מצליח לעבוד בקבוצות קטנות", "", RATING_MARK, "", ""]);
    expect(cellTexts(trs[2])).toEqual(["יכולת למידה של חומר חדש", RATING_MARK, "", "", ""]);
  });

  it("does not treat a table with a single empty row as a rating table", async () => {
    const bytes = await makeDocx(
      "<w:tbl>" + row("פרט", "ערך א", "ערך ב") + row("תאריך", "", "") + "</w:tbl>",
    );
    expect(detectRatingRows(await findDocxSlots(bytes)).size).toBe(0);
  });

  it("does not treat long column headings as rating options", async () => {
    const long = "כותרת עמודה ארוכה מאוד שאינה אפשרות דירוג בכלל";
    const bytes = await makeDocx(
      "<w:tbl>" + row("נושא", long, long + " ב") + row("שורה ראשונה", "", "") + row("שורה שנייה", "", "") + "</w:tbl>",
    );
    expect(detectRatingRows(await findDocxSlots(bytes)).size).toBe(0);
  });
});
