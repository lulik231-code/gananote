import JSZip from "jszip";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export type ReferralValues = {
  referrer: string;
  referralDate: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: "boy" | "girl" | "";
  kindergartenName: string;
  kindergartenAddress: string;
  teacherName: string;
  fillDate: string;
  contact: string;
  reason: string;
  shortDescription: string;
  cognitive: string;
  social: string;
  emotional: string;
  independence: string;
  motor: string;
  help: string;
  summary: string;
};

export const emptyReferralValues: ReferralValues = {
  referrer: "",
  referralDate: "",
  firstName: "",
  lastName: "",
  birthDate: "",
  gender: "",
  kindergartenName: "",
  kindergartenAddress: "",
  teacherName: "",
  fillDate: "",
  contact: "",
  reason: "",
  shortDescription: "",
  cognitive: "",
  social: "",
  emotional: "",
  independence: "",
  motor: "",
  help: "",
  summary: "",
};

type El = Element;

const children = (el: El, name: string): El[] =>
  Array.from(el.children).filter((c) => c.localName === name && c.namespaceURI === W);

const textOf = (el: El) => (el.textContent || "").replace(/\s+/g, " ").trim();

function makeRun(doc: Document, text: string, rPrSource?: El | null): El {
  const r = doc.createElementNS(W, "w:r");
  const rPr = rPrSource ? (rPrSource.cloneNode(true) as El) : doc.createElementNS(W, "w:rPr");
  // Hebrew text runs right-to-left
  if (!children(rPr, "rtl").length) rPr.appendChild(doc.createElementNS(W, "w:rtl"));
  r.appendChild(rPr);
  const t = doc.createElementNS(W, "w:t");
  t.setAttribute("xml:space", "preserve");
  t.textContent = text;
  r.appendChild(t);
  return r;
}

function paragraphRPr(p: El): El | null {
  const run = children(p, "r")[0];
  if (run) {
    const rp = children(run, "rPr")[0];
    if (rp) return rp;
  }
  const pPr = children(p, "pPr")[0];
  if (pPr) {
    const rp = children(pPr, "rPr")[0];
    if (rp) return rp;
  }
  return null;
}

/** Appends text at the end of a paragraph (used after a printed label). */
function appendText(doc: Document, p: El, text: string) {
  if (!text) return;
  p.appendChild(makeRun(doc, " " + text, lastRunRPr(p) ?? paragraphRPr(p)));
}

function lastRunRPr(p: El): El | null {
  const runs = children(p, "r").filter((r) => children(r, "t").length > 0);
  const last = runs[runs.length - 1];
  return last ? children(last, "rPr")[0] ?? null : null;
}

/** Writes text into an empty paragraph, keeping line breaks as separate paragraphs. */
function setParagraphText(doc: Document, p: El, text: string) {
  if (!text) return;
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return;
  const rPr = paragraphRPr(p);
  let current = p;
  lines.forEach((line, i) => {
    if (i > 0) {
      const clone = p.cloneNode(false) as El;
      const pPr = children(p, "pPr")[0];
      if (pPr) clone.appendChild(pPr.cloneNode(true));
      current.parentNode!.insertBefore(clone, current.nextSibling);
      current = clone;
    }
    current.appendChild(makeRun(doc, line.trim(), rPr));
  });
}

function emptyParagraphs(container: El): El[] {
  return children(container, "p").filter((p) => textOf(p) === "");
}

function cellOf(tbl: El, row: number, cell: number): El {
  const tr = children(tbl, "tr")[row];
  const tc = tr && children(tr, "tc")[cell];
  if (!tc) throw new Error(`תבנית הטופס שונתה: חסר תא ${row},${cell}`);
  return tc;
}

function expectText(el: El, snippet: string) {
  if (!textOf(el).includes(snippet)) {
    throw new Error(`תבנית הטופס שונתה: לא נמצא "${snippet}"`);
  }
}

/** Fills a free-text box: the first empty paragraph of the box receives the text. */
function fillBox(doc: Document, tbl: El, text: string) {
  if (!text.trim()) return;
  const tc = cellOf(tbl, 0, 0);
  const target = emptyParagraphs(tc)[0] ?? children(tc, "p")[children(tc, "p").length - 1];
  setParagraphText(doc, target, text);
}

export async function fillReferralBytes(template: ArrayBuffer | Uint8Array, v: ReferralValues): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(template);
  const xml = await zip.file("word/document.xml")!.async("string");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const body = doc.getElementsByTagNameNS(W, "body")[0] as El;
  const kids = Array.from(body.children);
  const tbl = (i: number) => kids[i];

  // Guards: the template is fixed, so verify positions before touching anything
  expectText(tbl(8), "הגורם המפנה");
  expectText(tbl(11), "השם הפרטי");
  expectText(tbl(25), "שם הגן");
  expectText(tbl(45), "הקוגניטיבי");
  expectText(tbl(48), "החברתי");
  expectText(tbl(51), "ההתנהגותי");
  expectText(tbl(54), "שירותים");
  expectText(tbl(56), "המוטורי");
  expectText(kids[38], "סיבת ההפניה");
  expectText(kids[42], "תארי בקצרה");
  expectText(kids[57], "באילו דרכים");
  expectText(kids[60], "סיכום והמלצות");

  // Header table
  setParagraphText(doc, children(cellOf(tbl(8), 0, 1), "p")[0], v.referrer);
  setParagraphText(doc, children(cellOf(tbl(8), 0, 3), "p")[0], v.referralDate);

  // Student table
  setParagraphText(doc, children(cellOf(tbl(11), 1, 0), "p")[0], v.firstName);
  setParagraphText(doc, children(cellOf(tbl(11), 1, 1), "p")[0], v.lastName);
  setParagraphText(doc, children(cellOf(tbl(11), 1, 3), "p")[0], v.birthDate);
  if (v.gender) {
    const row = v.gender === "boy" ? 1 : 2;
    const p = children(cellOf(tbl(11), row, 4), "p")[0];
    const first = children(p, "r")[0];
    p.insertBefore(makeRun(doc, "X ", first ? children(first, "rPr")[0] : null), first ?? null);
  }

  // Kindergarten table (labels are printed in each cell, the value follows the label)
  appendText(doc, children(cellOf(tbl(25), 0, 0), "p")[0], v.kindergartenName);
  appendText(doc, children(cellOf(tbl(25), 1, 0), "p")[0], v.kindergartenAddress);
  appendText(doc, children(cellOf(tbl(25), 2, 0), "p")[0], v.teacherName);
  appendText(doc, children(cellOf(tbl(25), 2, 1), "p")[0], v.fillDate);
  appendText(doc, children(cellOf(tbl(25), 3, 0), "p")[0], v.contact);

  // Free text boxes
  fillBox(doc, tbl(39), v.reason);
  fillBox(doc, tbl(43), v.shortDescription);
  fillBox(doc, tbl(45), v.cognitive);
  fillBox(doc, tbl(48), v.social);
  fillBox(doc, tbl(51), v.emotional);
  fillBox(doc, tbl(54), v.independence);
  fillBox(doc, tbl(56), v.motor);
  fillBox(doc, tbl(58), v.help);
  fillBox(doc, tbl(61), v.summary);

  zip.file("word/document.xml", new XMLSerializer().serializeToString(doc));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export async function fillReferralDocx(template: ArrayBuffer | Uint8Array, v: ReferralValues): Promise<Blob> {
  const bytes = await fillReferralBytes(template, v);
  return new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}
