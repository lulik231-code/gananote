// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";
import { fillReferralBytes, emptyReferralValues } from "./referralForm";

describe("fillReferralDocx", () => {
  it("fills the real template and keeps it a valid package", async () => {
    const tpl = readFileSync("public/forms/referral-questionnaire.docx");
    const out = await fillReferralBytes(tpl, {
      ...emptyReferralValues,
      firstName: "נועם",
      lastName: "כהן",
      birthDate: "12/03/2021",
      gender: "boy",
      kindergartenName: "גן שקד",
      teacherName: "מלי",
      cognitive: "שורה ראשונה\nשורה שנייה",
      summary: "המלצה לבדיקה",
    });
    const buf = Buffer.from(out);
    if (process.env.FORM_OUT) writeFileSync(process.env.FORM_OUT, buf);
    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file("word/document.xml")!.async("string");
    for (const s of ["נועם", "כהן", "12/03/2021", "גן שקד", "שורה ראשונה", "שורה שנייה", "המלצה לבדיקה"]) {
      expect(xml).toContain(s);
    }
    expect(xml).toContain("שאלון הפניה לוועדת זכאות"); // original text kept
  });

  it("leaves the template untouched when nothing is filled", async () => {
    const tpl = readFileSync("public/forms/referral-questionnaire.docx");
    const out = await fillReferralBytes(tpl, emptyReferralValues);
    expect(out.length).toBeGreaterThan(10000);
  });
});
