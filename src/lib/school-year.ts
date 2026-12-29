// A school year runs from September to June. It counts as a previous year only once the next
// September has begun, so the current year and any year opened ahead of time stay editable together.

const HEBREW_VALUES: Record<string, number> = {
  א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9,
  י: 10, כ: 20, ך: 20, ל: 30, מ: 40, ם: 40, נ: 50, ן: 50, ס: 60, ע: 70,
  פ: 80, ף: 80, צ: 90, ץ: 90, ק: 100, ר: 200, ש: 300, ת: 400,
};

/** The calendar year in which the school year starts (September), or null when the name cannot be read. */
export function schoolYearStart(name: string): number | null {
  const text = String(name || "");

  // 2026-2027, 2026/27, 2026 - 2027
  const latin = text.match(/(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})/);
  if (latin) return Number(latin[1]);

  // Hebrew year such as תשפ"ז (5787), the school year that starts in September 2026
  for (const token of text.split(/[\s,.;:()]+/)) {
    const letters = token.replace(/["'\u05f3\u05f4\u201c\u201d]/g, "");
    if (!/^תש[א-ת]{1,2}$/.test(letters)) continue;
    let sum = 0;
    for (const ch of letters) sum += HEBREW_VALUES[ch] || 0;
    const hebrewYear = 5000 + sum;
    if (hebrewYear < 5700 || hebrewYear > 5900) continue;
    return hebrewYear - 3760 - 1;
  }
  return null;
}

/** True only after the September that follows the school year. An unreadable name is never locked. */
export function isPastSchoolYear(name: string, now: Date = new Date()): boolean {
  const start = schoolYearStart(name);
  if (start === null) return false;
  const nextSeptember = new Date(start + 1, 8, 1); // month index 8 = September
  return now >= nextSeptember;
}
