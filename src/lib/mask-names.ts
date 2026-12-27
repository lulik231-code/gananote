// Hides names of registered children in text that came from speech recognition.
// A Hebrew prefix letter (ל, ב, ו ...) may stand before a name, so "לדני" is caught as well as "דני".
const LETTERS = "א-תA-Za-z";
const HEB_PREFIXES = "ובכלמשה";
const REGEX_SPECIAL = ".*+?^${}()|[]\\";
const escapeRe = (s: string) => s.split("").map((ch) => (REGEX_SPECIAL.includes(ch) ? "\\" + ch : ch)).join("");
const nameRegex = (name: string) =>
  new RegExp(`(^|[^${LETTERS}])([${HEB_PREFIXES}]{0,2})(${escapeRe(name)})(?![${LETTERS}])`, "gi");

export const MASK_LABEL = "[שם הוסתר]";

export function nameVariants(kids: { first_name?: string | null; last_name?: string | null }[]): string[] {
  const set = new Set<string>();
  for (const k of kids.slice(0, 500)) {
    const first = String(k.first_name ?? "").trim().replace(/ +/g, " ");
    const last = String(k.last_name ?? "").trim().replace(/ +/g, " ");
    if (!first) continue;
    if (last) set.add(`${first} ${last}`);
    if (first.replace(/[.'-]/g, "").length >= 2) set.add(first);
    if (last && last.replace(/[.'-]/g, "").length >= 3) set.add(last);
  }
  return [...set].sort((a, b) => b.length - a.length);
}

/** Returns the text with names hidden, and whether anything was hidden. */
export function maskNames(text: string, variants: string[]): { text: string; masked: boolean } {
  let out = text;
  for (const v of variants) out = out.replace(nameRegex(v), (_m, pre, pfx) => `${pre}${pfx}${MASK_LABEL}`);
  return { text: out, masked: out !== text };
}
