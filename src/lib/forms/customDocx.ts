import JSZip from "jszip";

// Teacher's own Word forms: find every place to write (an empty table cell, a box with room under its
// label, a run of underscores or dots, or a row of empty underlined lines), then write values back in
// the same places so the downloaded file keeps the original layout.

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const MAX_SLOTS = 400;
const BLANK_RUN = /_{3,}|\.{6,}|…{2,}/g;

export type DocxLocator =
  | { t: "cell"; tbl: number; row: number; cell: number }
  | { t: "cellTail"; tbl: number; row: number; cell: number }
  | { t: "blank"; p: number; start: number; end: number }
  | { t: "lines"; p: number[] };

export type DocxSlot = {
  id: string;
  label: string;
  context: string;
  multiline: boolean;
  loc: DocxLocator;
  // For an empty table cell: the text of the row (the nearest cell before it) and of the column heading
  rowLabel?: string;
  colLabel?: string;
};

type El = Element;

const kids = (el: El, name: string): El[] =>
  Array.from(el.children).filter((c) => c.localName === name && c.namespaceURI === W);
const all = (el: El | Document, name: string): El[] => Array.from(el.getElementsByTagNameNS(W, name));
const textOf = (el: El) => all(el, "t").map((t) => t.textContent || "").join("").replace(/\s+/g, " ").trim();
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const cleanLabel = (s: string) => clip(s.replace(BLANK_RUN, " ").replace(/[:\s]+$/g, "").replace(/\s+/g, " ").trim(), 200);

// Content that looks empty but is a checkbox, a field code or a picture is not a place to write.
const hasSpecial = (el: El) =>
  all(el, "fldChar").length + all(el, "fldSimple").length + all(el, "sym").length + all(el, "drawing").length +
    all(el, "pict").length + all(el, "checkBox").length >
  0;

async function loadDoc(bytes: ArrayBuffer | Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("זה לא נראה כמו קובץ וורד תקין.");
  const doc = new DOMParser().parseFromString(await file.async("string"), "application/xml");
  const body = doc.getElementsByTagNameNS(W, "body")[0] as El | undefined;
  if (!body) throw new Error("זה לא נראה כמו קובץ וורד תקין.");
  return { zip, doc, body };
}

/** All the text of the document, for checking that no child's name is already written in it. */
export async function docxText(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const { body } = await loadDoc(bytes);
  return all(body, "p").map(textOf).filter(Boolean).join("\n");
}

function previousText(body: El, el: El, paragraphs: El[]): string {
  // The nearest paragraph with text before this element, outside of it.
  const idx = paragraphs.findIndex((p) => el.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING);
  const before = idx === -1 ? paragraphs : paragraphs.slice(0, idx);
  for (let i = before.length - 1; i >= 0; i--) {
    if (el.contains(before[i])) continue;
    const t = textOf(before[i]);
    if (t) return t;
  }
  return "";
}

const isEmptyPara = (p: El) => textOf(p) === "" && !hasSpecial(p);
const hasBottomBorder = (p: El) => {
  const pPr = kids(p, "pPr")[0];
  const bdr = pPr && kids(pPr, "pBdr")[0];
  return !!bdr && kids(bdr, "bottom").length > 0;
};

export async function findDocxSlots(bytes: ArrayBuffer | Uint8Array): Promise<DocxSlot[]> {
  const { body } = await loadDoc(bytes);
  const paragraphs = all(body, "p");
  const tables = all(body, "tbl");
  const slots: DocxSlot[] = [];
  const add = (s: Omit<DocxSlot, "id">) => {
    if (slots.length < MAX_SLOTS) slots.push({ ...s, id: `s${slots.length}` });
  };
  const inCell = new Set<El>();

  tables.forEach((tbl, ti) => {
    const rows = kids(tbl, "tr");
    const before = previousText(body, tbl, paragraphs);
    rows.forEach((tr, ri) => {
      const cells = kids(tr, "tc");
      // A value split over two empty cells after one label ("label | | ") is one place to write, not two.
      // Rows with more empty cells are kept cell by cell, because they are usually rating options.
      const isPlainEmpty = (c: El) => textOf(c) === "" && !hasSpecial(c) && all(c, "tbl").length === 0;
      const emptyInRow = cells.filter(isPlainEmpty).length;
      cells.forEach((tc, ci) => {
        all(tc, "p").forEach((p) => inCell.add(p));
        if (all(tc, "tbl").length) return; // a cell holding a table is handled through the inner table
        const paras = kids(tc, "p");
        const rowText = cells.map(textOf).filter(Boolean).join(" | ");
        if (textOf(tc) === "") {
          if (hasSpecial(tc)) return;
          // The label is the cell before it in the row, and the column heading when there is one
          let rowLabel = "";
          for (let k = ci - 1; k >= 0 && !rowLabel; k--) rowLabel = textOf(cells[k]);
          const head = ri > 0 ? kids(rows[0], "tc")[ci] : undefined;
          const colLabel = head ? textOf(head) : "";
          let label = [rowLabel, colLabel].filter(Boolean).filter((v, k, a) => a.indexOf(v) === k).join(" / ");
          for (let k = ci + 1; k < cells.length && !label; k++) label = textOf(cells[k]);
          if (!label) label = before;
          const prev = ci > 0 ? cells[ci - 1] : undefined;
          if (emptyInRow === 2 && !colLabel && prev && isPlainEmpty(prev)) return;
          add({
            label: cleanLabel(label),
            context: clip([before, rowText].filter(Boolean).join(" / "), 300),
            multiline: paras.length >= 2 || cells.length === 1,
            loc: { t: "cell", tbl: ti, row: ri, cell: ci },
            rowLabel: cleanLabel(rowLabel),
            colLabel: cleanLabel(colLabel),
          });
          return;
        }
        // A box with its label at the top and empty lines under it
        let tail = 0;
        for (let k = paras.length - 1; k >= 0 && isEmptyPara(paras[k]); k--) tail++;
        if (tail >= 2 && tail < paras.length) {
          add({
            label: cleanLabel(textOf(tc)),
            context: clip(before, 300),
            multiline: true,
            loc: { t: "cellTail", tbl: ti, row: ri, cell: ci },
          });
        }
      });
    });
  });

  let lineGroup: number[] = [];
  const flushLines = () => {
    if (lineGroup.length) {
      const first = paragraphs[lineGroup[0]];
      add({
        label: cleanLabel(previousText(body, first, paragraphs)),
        context: "",
        multiline: lineGroup.length > 1,
        loc: { t: "lines", p: lineGroup },
      });
    }
    lineGroup = [];
  };

  paragraphs.forEach((p, pi) => {
    if (inCell.has(p)) {
      // Underscore blanks inside cells that also hold a label are still places to write
    } else if (isEmptyPara(p) && hasBottomBorder(p)) {
      lineGroup.push(pi);
      return;
    }
    flushLines();
    const full = all(p, "t").map((t) => t.textContent || "").join("");
    let prevEnd = 0;
    for (const m of full.matchAll(BLANK_RUN)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      let label = cleanLabel(full.slice(prevEnd, start));
      if (!label) label = cleanLabel(full.slice(end).split(BLANK_RUN)[0] || "");
      if (!label) label = cleanLabel(previousText(body, p, paragraphs));
      add({ label, context: clip(cleanLabel(full), 300), multiline: false, loc: { t: "blank", p: pi, start, end } });
      prevEnd = end;
    }
  });
  flushLines();
  return slots;
}

// ---- writing values back ----

function paragraphRPr(p: El): El | null {
  for (const r of kids(p, "r")) {
    const rp = kids(r, "rPr")[0];
    if (rp) return rp;
  }
  const pPr = kids(p, "pPr")[0];
  return (pPr && kids(pPr, "rPr")[0]) || null;
}

function makeRun(doc: Document, text: string, rPrSource: El | null): El {
  const r = doc.createElementNS(W, "w:r");
  const rPr = rPrSource ? (rPrSource.cloneNode(true) as El) : doc.createElementNS(W, "w:rPr");
  if (!kids(rPr, "rtl").length) rPr.appendChild(doc.createElementNS(W, "w:rtl"));
  r.appendChild(rPr);
  const t = doc.createElementNS(W, "w:t");
  t.setAttribute("xml:space", "preserve");
  t.textContent = text;
  r.appendChild(t);
  return r;
}

/** Writes text into an empty paragraph; each line of the text becomes its own paragraph. */
function writeParagraph(doc: Document, p: El, text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return;
  const rPr = paragraphRPr(p);
  let current = p;
  lines.forEach((line, i) => {
    if (i > 0) {
      const clone = doc.createElementNS(W, "w:p");
      const pPr = kids(p, "pPr")[0];
      if (pPr) clone.appendChild(pPr.cloneNode(true));
      current.parentNode!.insertBefore(clone, current.nextSibling);
      current = clone;
    }
    current.appendChild(makeRun(doc, line, rPr));
  });
}

function cellAt(tables: El[], loc: { tbl: number; row: number; cell: number }): El {
  const tbl = tables[loc.tbl];
  const tr = tbl && kids(tbl, "tr")[loc.row];
  const tc = tr && kids(tr, "tc")[loc.cell];
  if (!tc) throw new Error("הטופס השמור לא תואם לקובץ. כדאי להעלות אותו מחדש.");
  return tc;
}

function replaceBlank(p: El, start: number, end: number, value: string) {
  const nodes = all(p, "t");
  let offset = 0;
  let written = false;
  for (const node of nodes) {
    const text = node.textContent || "";
    const nStart = offset;
    const nEnd = offset + text.length;
    offset = nEnd;
    if (nEnd <= start || nStart >= end) continue;
    const a = Math.max(start, nStart) - nStart;
    const b = Math.min(end, nEnd) - nStart;
    node.textContent = text.slice(0, a) + (written ? "" : ` ${value} `) + text.slice(b);
    node.setAttribute("xml:space", "preserve");
    written = true;
  }
  if (!written) throw new Error("הטופס השמור לא תואם לקובץ. כדאי להעלות אותו מחדש.");
}

export async function fillDocxBytes(
  bytes: ArrayBuffer | Uint8Array,
  slots: Pick<DocxSlot, "id" | "loc">[],
  values: Record<string, string>,
): Promise<Uint8Array> {
  const { zip, doc, body } = await loadDoc(bytes);
  const paragraphs = all(body, "p");
  const tables = all(body, "tbl");

  // Locate every target first, so writing one value does not move the others.
  const blanks = new Map<El, { start: number; end: number; value: string }[]>();
  const writes: Array<() => void> = [];
  for (const s of slots) {
    const value = (values[s.id] || "").trim();
    if (!value) continue;
    const loc = s.loc;
    if (loc.t === "cell" || loc.t === "cellTail") {
      const tc = cellAt(tables, loc);
      const paras = kids(tc, "p");
      let target: El | undefined;
      if (loc.t === "cell") target = paras.find(isEmptyPara) ?? paras[0];
      else {
        let k = paras.length - 1;
        while (k > 0 && isEmptyPara(paras[k - 1])) k--;
        target = paras[k];
      }
      if (!target) continue;
      const t = target;
      writes.push(() => writeParagraph(doc, t, value));
    } else if (loc.t === "blank") {
      const p = paragraphs[loc.p];
      if (!p) throw new Error("הטופס השמור לא תואם לקובץ. כדאי להעלות אותו מחדש.");
      const list = blanks.get(p) ?? [];
      list.push({ start: loc.start, end: loc.end, value: value.replace(/\s*\n\s*/g, " ") });
      blanks.set(p, list);
    } else {
      const first = paragraphs[loc.p[0]];
      if (!first) throw new Error("הטופס השמור לא תואם לקובץ. כדאי להעלות אותו מחדש.");
      writes.push(() => first.appendChild(makeRun(doc, value.replace(/\s*\n\s*/g, " "), paragraphRPr(first))));
    }
  }
  // Blanks inside one paragraph are replaced from the last to the first, so offsets stay valid.
  for (const [p, list] of blanks) {
    list.sort((a, b) => b.start - a.start).forEach((x) => replaceBlank(p, x.start, x.end, x.value));
  }
  writes.forEach((w) => w());

  zip.file("word/document.xml", new XMLSerializer().serializeToString(doc));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
