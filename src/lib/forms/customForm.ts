import type { DocxLocator } from "./customDocx";
import type { Box } from "./customPages";

// What goes into each writing place of a teacher's own form.
export const FIELD_KINDS = {
  child_first_name: "שם פרטי של הילד/ה",
  child_last_name: "שם משפחה של הילד/ה",
  child_full_name: "שם מלא של הילד/ה",
  birth_date: "תאריך לידה",
  age: "גיל",
  gender: "מין",
  teacher_name: "שם הגננת",
  today: "התאריך של היום",
  observation: "טקסט מהתצפיות",
  teacher: "הגננת ממלאת",
} as const;

export type FieldKind = keyof typeof FIELD_KINDS;

export type TemplateField = {
  id: string;
  label: string;
  kind: FieldKind;
  hint?: string;
  multiline: boolean;
  loc?: DocxLocator; // Word forms
  // A cell of a rating table: one row of the table is one rating, and each option is a column
  rating?: { row: string; criterion: string; option: string };
  page?: number; // PDF and scanned forms
  box?: Box;
};

export type TemplateKind = "docx" | "pdf" | "image";

export type FormTemplate = {
  id: string;
  name: string;
  kind: TemplateKind;
  storage_path: string;
  fields: TemplateField[];
  page_count: number;
  created_at: string;
};

export type ChildForForm = {
  first_name?: string | null;
  last_name?: string | null;
  birth_date?: string | null;
  gender?: string | null;
};

const LETTERS = "א-תA-Za-z";
const PREFIXES = "ובכלמשה";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Names (full, first and last) of the teacher's children, as they could appear in a form. */
export function nameVariants(kids: ChildForForm[]): string[] {
  const set = new Set<string>();
  for (const k of kids) {
    const first = String(k.first_name ?? "").trim().replace(/ +/g, " ");
    const last = String(k.last_name ?? "").trim().replace(/ +/g, " ");
    if (first && last) set.add(`${first} ${last}`);
    if (first.replace(/[.'-]/g, "").length >= 2) set.add(first);
    if (last.replace(/[.'-]/g, "").length >= 3) set.add(last);
  }
  return [...set].sort((a, b) => b.length - a.length);
}

/** The first name of a child from the list that appears in the text, or "" when none does. */
export function findChildName(text: string, variants: string[]): string {
  for (const v of variants) {
    const re = new RegExp(`(^|[^${LETTERS}])[${PREFIXES}]{0,2}${escapeRe(v)}(?![${LETTERS}])`, "i");
    if (re.test(text)) return v;
  }
  return "";
}

/** Like findChildName, but also returns a short piece of the text around the match, so the teacher can see what was found. */
export function findChildMatch(text: string, variants: string[]): { name: string; context: string } | null {
  for (const v of variants) {
    const re = new RegExp(`(^|[^${LETTERS}])([${PREFIXES}]{0,2}${escapeRe(v)})(?![${LETTERS}])`, "i");
    const m = re.exec(text);
    if (!m) continue;
    const start = m.index + m[1].length;
    const from = Math.max(0, start - 25);
    const to = Math.min(text.length, start + m[2].length + 25);
    return { name: v, context: text.slice(from, to).replace(/\s+/g, " ").trim() };
  }
  return null;
}

const formatDate = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;

function ageOf(birth: string | null | undefined): string {
  if (!birth) return "";
  const b = new Date(birth);
  if (isNaN(b.getTime())) return "";
  const now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months < 0) return "";
  return `${Math.floor(months / 12)}:${months % 12}`;
}

/** Fields that come straight from the child's details, without the AI. */
export function simpleValue(kind: FieldKind, child: ChildForForm, teacherName: string): string | null {
  switch (kind) {
    case "child_first_name":
      return child.first_name || "";
    case "child_last_name":
      return child.last_name || "";
    case "child_full_name":
      return [child.first_name, child.last_name].filter(Boolean).join(" ");
    case "birth_date":
      return child.birth_date ? formatDate(new Date(child.birth_date)) : "";
    case "age":
      return ageOf(child.birth_date);
    case "gender":
      return child.gender === "boy" ? "זכר" : child.gender === "girl" ? "נקבה" : "";
    case "teacher_name":
      return teacherName;
    case "today":
      return formatDate(new Date());
    case "teacher":
      return "";
    default:
      return null;
  }
}

export const isFieldKind = (k: unknown): k is FieldKind => typeof k === "string" && k in FIELD_KINDS;
