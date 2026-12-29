import { describe, expect, it } from "vitest";
import { findChildMatch } from "./customForm";

describe("findChildMatch", () => {
  it("returns the matched name with the text around it", () => {
    const m = findChildMatch("שאלון לגננת. שם הילד: דני כהן, תאריך לידה", ["דני כהן", "דני"]);
    expect(m?.name).toBe("דני כהן");
    expect(m?.context).toContain("שם הילד");
  });

  it("matches a name after a Hebrew prefix letter", () => {
    expect(findChildMatch("נתנו לדני כדור", ["דני"])?.name).toBe("דני");
  });

  it("does not match a name inside a longer word", () => {
    expect(findChildMatch("דנימור גבוה", ["דני"])).toBeNull();
  });

  it("returns null when no name is found", () => {
    expect(findChildMatch("טופס ריק לגמרי", ["דני", "נועה"])).toBeNull();
  });
});
