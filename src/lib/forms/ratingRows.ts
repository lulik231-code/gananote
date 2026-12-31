import type { DocxSlot } from "./customDocx";
import type { TemplateField } from "./customForm";

// Rating tables in a teacher's Word form: each row holds a criterion in its first cell and one empty cell per
// option (for example: succeeds, struggles, struggles a lot). The teacher marks one option. A column for
// free-text notes is not an option and stays an ordinary writing place.

export type RatingMeta = { row: string; criterion: string; option: string };

const NOTES_COLUMN = /הערו?ת|הערה|פירוט|הסבר|הרחב|תגובה|דוגמ/;
const MAX_OPTION_LENGTH = 30;
const MIN_CRITERION_LENGTH = 3;

/** The rating cells of the form, keyed by slot id. A table needs at least two rating rows to count. */
export function detectRatingRows(slots: DocxSlot[]): Map<string, RatingMeta> {
  const byRow = new Map<string, DocxSlot[]>();
  for (const s of slots) {
    if (s.loc.t !== "cell") continue;
    const key = `${s.loc.tbl}:${s.loc.row}`;
    byRow.set(key, [...(byRow.get(key) || []), s]);
  }

  const candidates: { key: string; tbl: number; criterion: string; options: DocxSlot[] }[] = [];
  for (const [key, cells] of byRow) {
    const criterion = cells[0].rowLabel || "";
    if (criterion.length < MIN_CRITERION_LENGTH) continue;
    if (!cells.every((c) => (c.rowLabel || "") === criterion)) continue;
    const options = cells.filter((c) => {
      const col = c.colLabel || "";
      return col.length > 0 && col.length <= MAX_OPTION_LENGTH && !NOTES_COLUMN.test(col) && !c.multiline;
    });
    const names = new Set(options.map((c) => c.colLabel));
    if (options.length < 2 || names.size !== options.length) continue;
    candidates.push({ key, tbl: (cells[0].loc as { tbl: number }).tbl, criterion, options });
  }

  const rowsPerTable = new Map<number, number>();
  candidates.forEach((c) => rowsPerTable.set(c.tbl, (rowsPerTable.get(c.tbl) || 0) + 1));

  const result = new Map<string, RatingMeta>();
  for (const c of candidates) {
    if ((rowsPerTable.get(c.tbl) || 0) < 2) continue;
    const row = `r${c.key.replace(":", "x")}`;
    for (const o of c.options) result.set(o.id, { row, criterion: c.criterion, option: o.colLabel || "" });
  }
  return result;
}

export type RatingRow = {
  id: string;
  criterion: string;
  options: { name: string; fieldId: string }[];
};

/** The rating rows of a saved template, in the order they appear in the form. */
export function groupRatingRows(fields: TemplateField[]): RatingRow[] {
  const rows = new Map<string, RatingRow>();
  for (const f of fields) {
    if (!f.rating) continue;
    const row = rows.get(f.rating.row) || { id: f.rating.row, criterion: f.rating.criterion, options: [] };
    row.options.push({ name: f.rating.option, fieldId: f.id });
    rows.set(f.rating.row, row);
  }
  return [...rows.values()];
}

/** The mark written into the chosen cell. A plain letter is used because it prints in every font. */
export const RATING_MARK = "X";
