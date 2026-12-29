import { describe, expect, it } from "vitest";
import { MASK_LABEL, maskNames, nameVariants } from "./mask-names";

const kids = [
  { first_name: "דני", last_name: "כהן" },
  { first_name: "נועה", last_name: null },
];

describe("maskNames", () => {
  const variants = nameVariants(kids);

  it("hides a first name and a full name", () => {
    const r = maskNames("דני כהן בנה מגדל, ונועה עזרה", variants);
    expect(r.masked).toBe(true);
    expect(r.text).not.toContain("דני");
    expect(r.text).not.toContain("נועה");
    expect(r.text).toContain(MASK_LABEL);
  });

  it("hides a name with a Hebrew prefix and keeps the prefix", () => {
    const r = maskNames("נתתי לדני כדור", variants);
    expect(r.text).toBe(`נתתי ל${MASK_LABEL} כדור`);
  });

  it("does not touch words that only contain a name", () => {
    const r = maskNames("הוא בנה דנימור גבוה", variants);
    expect(r.masked).toBe(false);
  });

  it("reports nothing hidden when there is no name", () => {
    expect(maskNames("הוא בנה מגדל גבוה", variants)).toEqual({ text: "הוא בנה מגדל גבוה", masked: false });
  });
});
