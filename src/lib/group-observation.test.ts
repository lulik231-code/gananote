import { describe, expect, it } from "vitest";
import { groupRowText } from "./group-observation";
import { MASK_LABEL } from "./mask-names";

const dani = { id: "1", first_name: "דני", last_name: "כהן" };
const noa = { id: "2", first_name: "נועה", last_name: null };
const group = [dani, noa];

describe("groupRowText", () => {
  it("keeps the placeholder for the child of the row and hides the others", () => {
    const t = groupRowText("דני ונועה בנו מגדל יחד", dani, group);
    expect(t).toContain("{{CHILD_NAME}}");
    expect(t).toContain(MASK_LABEL);
    expect(t).not.toContain("דני");
    expect(t).not.toContain("נועה");
  });

  it("gives each child a text that points at that child", () => {
    const forNoa = groupRowText("דני ונועה בנו מגדל יחד", noa, group);
    expect(forNoa).toContain("{{CHILD_NAME}}");
    expect(forNoa).not.toContain("נועה");
    expect(forNoa).toContain(MASK_LABEL);
  });
});
