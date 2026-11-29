import { describe, it, expect } from "vitest";
import { assessReadiness, assessDomain, DOMAINS } from "./readiness";

const mk = (category: string, sentiment: any, n = 1) =>
  Array.from({ length: n }, () => ({ category, sentiment }));

describe("assessReadiness", () => {
  it("reports insufficient information instead of a baseline score", () => {
    const r = assessReadiness([]);
    expect(r.overall).toBe("insufficient");
    expect(r.domains.every((d) => d.level === "insufficient" && d.ratio === null)).toBe(true);
  });

  it("needs at least three rated observations in a domain", () => {
    const r = assessDomain(mk("math", "positive", 2), DOMAINS[1]);
    expect(r.level).toBe("insufficient");
    expect(assessDomain(mk("math", "positive", 3), DOMAINS[1]).level).toBe("ready");
  });

  it("many positive observations do not hide a concern pattern", () => {
    const obs = [...mk("literacy", "positive", 3), ...mk("language", "concern", 3)];
    expect(assessReadiness(obs).domains[0].level).toBe("needs_attention");
  });

  it("does not count unrated observations", () => {
    const obs = [...mk("math", null, 10)];
    const r = assessReadiness(obs);
    expect(r.domains[1].level).toBe("insufficient");
    expect(r.unrated).toBe(10);
  });

  it("caps overall at on_track when a domain lacks information", () => {
    const obs = [...mk("literacy", "positive", 4), ...mk("math", "positive", 4)];
    const r = assessReadiness(obs);
    expect(r.overall).toBe("on_track");
    expect(r.missingDomains).toEqual(["בשלות רגשית"]);
  });

  it("is ready only when every domain is ready", () => {
    const obs = [...mk("literacy", "positive", 4), ...mk("math", "positive", 4), ...mk("social", "positive", 4)];
    expect(assessReadiness(obs).overall).toBe("ready");
  });

  it("uses the weakest domain for the overall level", () => {
    const obs = [...mk("literacy", "positive", 4), ...mk("math", "concern", 3), ...mk("emotional", "positive", 4)];
    expect(assessReadiness(obs).overall).toBe("needs_attention");
  });
});
