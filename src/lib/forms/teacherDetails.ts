import type { TemplateField } from "./customForm";

// The teacher's own recurring details (kindergarten phone, address and so on). They live only in this browser:
// they are never sent to the server or to the AI, and are written into the form on the device.

export const DETAIL_KEYS = ["school", "address", "phone", "email", "ageRange", "childCount", "psychologist"] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];
export type TeacherDetails = Partial<Record<DetailKey, string>>;

export const DETAIL_LABELS: Record<DetailKey, string> = {
  school: "שם המסגרת או מספר הגן",
  address: "כתובת הגן",
  phone: "טלפון",
  email: "מייל",
  ageRange: "טווח גילאים בגן",
  childCount: "מספר הילדים בגן",
  psychologist: "שם פסיכולוג המסגרת",
};

// Order matters: the address is checked before the name of the framework
const PATTERNS: [DetailKey, RegExp][] = [
  ["address", /כתובת/],
  ["phone", /טלפון|נייד|פלאפון|סלולר/],
  ["email", /מייל|דוא"ל|דואל|אימייל/],
  ["ageRange", /טווח\s*גיל/],
  ["childCount", /(מס'?|מספר|כמות)\s*הילדים/],
  ["psychologist", /פסיכולוג/],
  ["school", /שם\s*(ה)?(מסגרת|גן)|מס'?\s*גן|מספר\s*גן/],
];

const MAX_LEN = 120;
const storageKey = (userId: string) => `gananote.my-details.${userId}`;

export function loadDetails(userId: string): TeacherDetails {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(userId)) || "{}");
    const out: TeacherDetails = {};
    for (const k of DETAIL_KEYS) if (typeof raw[k] === "string" && raw[k].trim()) out[k] = raw[k].trim().slice(0, MAX_LEN);
    return out;
  } catch {
    return {};
  }
}

export function saveDetails(userId: string, details: TeacherDetails) {
  const clean: TeacherDetails = {};
  for (const k of DETAIL_KEYS) if (details[k]?.trim()) clean[k] = details[k]!.trim().slice(0, MAX_LEN);
  if (Object.keys(clean).length) localStorage.setItem(storageKey(userId), JSON.stringify(clean));
  else localStorage.removeItem(storageKey(userId));
}

export function clearDetails(userId: string) {
  localStorage.removeItem(storageKey(userId));
}

const detailFor = (label: string): DetailKey | null => {
  for (const [key, re] of PATTERNS) if (re.test(label)) return key;
  return null;
};

/** Values for the places in the form whose label matches a saved detail. A row with the same label twice gets it once. */
export function detailValues(fields: TemplateField[], details: TeacherDetails): Record<string, string> {
  const out: Record<string, string> = {};
  const rowDone = new Set<string>();
  for (const f of fields) {
    if (f.rating || f.kind === "observation") continue;
    const key = detailFor(f.label || "");
    const value = key && details[key];
    if (!key || !value) continue;
    const rowId = f.loc && "row" in f.loc ? `${f.loc.t}:${(f.loc as any).tbl}:${(f.loc as any).row}:${key}` : "";
    if (rowId) {
      if (rowDone.has(rowId)) continue;
      rowDone.add(rowId);
    }
    out[f.id] = value;
  }
  return out;
}
