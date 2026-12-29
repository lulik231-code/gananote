import { describe, expect, it } from "vitest";
import { isPastSchoolYear, schoolYearStart } from "./school-year";

describe("schoolYearStart", () => {
  it("reads Hebrew year names", () => {
    expect(schoolYearStart('תשפ"ז')).toBe(2026);
    expect(schoolYearStart("תשפ״ו")).toBe(2025);
    expect(schoolYearStart("תשפח")).toBe(2027);
    expect(schoolYearStart('שנת תשפ"ז - גן א')).toBe(2026);
  });

  it("reads year ranges", () => {
    expect(schoolYearStart("2026-2027")).toBe(2026);
    expect(schoolYearStart("2026/27")).toBe(2026);
  });

  it("returns null for names it cannot read", () => {
    expect(schoolYearStart("השנה הבאה")).toBeNull();
    expect(schoolYearStart("")).toBeNull();
  });
});

describe("isPastSchoolYear", () => {
  const dec2026 = new Date(2026, 11, 29);

  it("keeps the current year and the next one open together", () => {
    expect(isPastSchoolYear('תשפ"ז', dec2026)).toBe(false);
    expect(isPastSchoolYear('תשפ"ח', dec2026)).toBe(false);
  });

  it("locks only a year whose September-to-June period is over and the next September began", () => {
    expect(isPastSchoolYear('תשפ"ו', dec2026)).toBe(true);
    expect(isPastSchoolYear('תשפ"ז', new Date(2027, 7, 31))).toBe(false); // summer after the year: still open
    expect(isPastSchoolYear('תשפ"ז', new Date(2027, 8, 1))).toBe(true);
  });

  it("never locks a year whose name is unreadable", () => {
    expect(isPastSchoolYear("השנה הבאה", dec2026)).toBe(false);
  });
});
