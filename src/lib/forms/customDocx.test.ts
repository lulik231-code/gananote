// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { findDocxSlots, fillDocxBytes, docxText } from "./customDocx";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

async function makeDocx(bodyXml: string) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", "<Types/>");
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${bodyXml}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: "uint8array" });
}
const p = (t: string, extra = "") => `<w:p>${extra}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const empty = (border = false) =>
  `<w:p>${border ? '<w:pPr><w:pBdr><w:bottom w:val="single"/></w:pBdr></w:pPr>' : ""}</w:p>`;
const cell = (inner: string) => `<w:tc>${inner}</w:tc>`;

describe("teacher's own Word forms", () => {
  it("finds blanks, empty cells, boxes and lines, and writes into them", async () => {
    const bytes = await makeDocx(
      p("שם הילד: ________ תאריך: ________") +
        `<w:tbl><w:tr>${cell(p("שם הגן"))}${cell(empty())}</w:tr></w:tbl>` +
        p("תיאור התפקוד החברתי") +
        empty(true) +
        empty(true) +
        `<w:tbl><w:tr>${cell(p("תחום מוטורי") + empty() + empty())}</w:tr></w:tbl>`,
    );
    const slots = await findDocxSlots(bytes);
    const labels = slots.map((s) => [s.loc.t, s.label]);
    expect(labels).toEqual([
      ["cell", "שם הגן"],
      ["cellTail", "תחום מוטורי"],
      ["blank", "שם הילד"],
      ["blank", "תאריך"],
      ["lines", "תיאור התפקוד החברתי"],
    ]);
    const values: Record<string, string> = {};
    slots.forEach((s, i) => (values[s.id] = `ערך${i}`));
    const out = await fillDocxBytes(bytes, slots, values);
    const text = await docxText(out);
    expect(text).toContain("שם הילד: ערך2 תאריך: ערך3");
    for (let i = 0; i < 5; i++) expect(text).toContain(`ערך${i}`);
    expect(text).not.toContain("___");
  });

  it("finds places to write in the real referral questionnaire and keeps it valid", async () => {
    const tpl = readFileSync("public/forms/referral-questionnaire.docx");
    const slots = await findDocxSlots(tpl);
    expect(slots.length).toBeGreaterThan(5);
    const values: Record<string, string> = {};
    slots.forEach((s) => (values[s.id] = "בדיקה\nשורה שנייה"));
    const out = await fillDocxBytes(tpl, slots, values);
    const zip = await JSZip.loadAsync(out);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("parsererror").length).toBe(0);
    console.log(slots.length, slots.slice(0, 40).map((s) => `${s.loc.t}:${s.label}`).join(" | "));
  });
});

describe("a value split over two empty cells", () => {
  it("is one place to write, while rows with more empty cells stay cell by cell", async () => {
    const bytes = await makeDocx(
      `<w:tbl><w:tr>${cell(p("שם הגננת"))}${cell(empty())}${cell(empty())}</w:tr>` +
        `<w:tr>${cell(p("מייל"))}${cell(empty())}${cell(empty())}</w:tr></w:tbl>` +
        `<w:tbl><w:tr>${cell(p("קריטריון"))}${cell(p("מצליח"))}${cell(p("מתקשה"))}${cell(p("מתקשה מאוד"))}</w:tr>` +
        `<w:tr>${cell(p("יושב לאורך זמן"))}${cell(empty())}${cell(empty())}${cell(empty())}</w:tr></w:tbl>`,
    );
    const slots = await findDocxSlots(bytes);
    const top = slots.filter((s) => s.loc.t === "cell" && s.loc.tbl === 0);
    expect(top.map((s) => s.label)).toEqual(["שם הגננת", "מייל"]);
    const rating = slots.filter((s) => s.loc.t === "cell" && s.loc.tbl === 1);
    expect(rating).toHaveLength(3);
  });
});
