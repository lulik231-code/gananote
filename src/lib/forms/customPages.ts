// Teacher's own PDF or scanned forms: every page becomes a picture, the text is drawn on top of it inside
// the writing places, and the pages are put back together as a PDF. The page itself is never redrawn, so
// the result looks like the original with the text typed in.

export type Box = [number, number, number, number]; // ymin, xmin, ymax, xmax, each 0 to 1000

export type PageField = {
  id: string;
  page: number;
  box: Box;
  label: string;
  multiline: boolean;
};

export type PageImage = { dataUrl: string; width: number; height: number };

const MAX_PAGES = 10;
const TARGET_WIDTH = 1654; // about 200 dpi for an A4 page
const FONT = "Assistant, Heebo, Arial, sans-serif";

async function pdfjs() {
  const lib = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  lib.GlobalWorkerOptions.workerSrc = worker;
  return lib;
}

function canvasOf(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(w);
  c.height = Math.round(h);
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("הדפדפן לא מצליח לצייר את הטופס.");
  return { c, ctx };
}

/** Renders each page of a PDF as a picture, and returns any text the PDF holds (empty for a scan). */
export async function pdfToPages(bytes: ArrayBuffer): Promise<{ pages: PageImage[]; text: string }> {
  const lib = await pdfjs();
  const pdf = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }).promise;
  if (pdf.numPages > MAX_PAGES) throw new Error(`אפשר להעלות טופס של עד ${MAX_PAGES} עמודים.`);
  const pages: PageImage[] = [];
  const texts: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: TARGET_WIDTH / base.width });
    const { c, ctx } = canvasOf(viewport.width, viewport.height);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    pages.push({ dataUrl: c.toDataURL("image/jpeg", 0.9), width: c.width, height: c.height });
    const content = await page.getTextContent();
    texts.push(content.items.map((it: any) => ("str" in it ? it.str : "")).join(" "));
  }
  return { pages, text: texts.join("\n").trim() };
}

/** A photo or scan of one page. */
export async function imageToPage(bytes: ArrayBuffer, type: string): Promise<PageImage> {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("לא הצלחתי לפתוח את התמונה."));
      i.src = url;
    });
    const scale = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
    const { c, ctx } = canvasOf(img.naturalWidth * scale, img.naturalHeight * scale);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { dataUrl: c.toDataURL("image/jpeg", 0.9), width: c.width, height: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A smaller copy of a page for finding the writing places, so less is sent. */
export async function smallCopy(page: PageImage, maxSide = 1600): Promise<string> {
  const scale = Math.min(1, maxSide / Math.max(page.width, page.height));
  if (scale === 1) return page.dataUrl;
  const img = await loadImage(page.dataUrl);
  const { c, ctx } = canvasOf(page.width * scale, page.height * scale);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("לא הצלחתי לפתוח את העמוד."));
    i.src = src;
  });
}

/** Breaks text into lines that fit a width; long words are kept whole. */
export function wrapLines(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (line && measure(next) > width) {
        out.push(line);
        line = w;
      } else line = next;
    }
    if (line) out.push(line);
  }
  return out;
}

/** Picks the largest font size, up to a normal handwriting size, at which the text fits the box. */
export function fitText(
  text: string,
  boxW: number,
  boxH: number,
  pageH: number,
  measureAt: (s: string, size: number) => number,
): { size: number; lines: string[]; fits: boolean } {
  const max = Math.max(10, Math.min(pageH * 0.016, boxH * 0.8));
  const min = Math.max(8, pageH * 0.0075);
  for (let size = max; size >= min; size -= 1) {
    const lines = wrapLines(text, boxW, (s) => measureAt(s, size));
    if (lines.length * size * 1.25 <= boxH) return { size, lines, fits: true };
  }
  return { size: min, lines: wrapLines(text, boxW, (s) => measureAt(s, min)), fits: false };
}

/** Draws the values on the pages. Returns the filled pages and the ids of fields whose text did not fit. */
export async function drawFilledPages(
  pages: PageImage[],
  fields: PageField[],
  values: Record<string, string>,
): Promise<{ pages: HTMLCanvasElement[]; overflow: string[] }> {
  if (document.fonts?.load) await document.fonts.load(`20px ${FONT}`).catch(() => undefined);
  const overflow: string[] = [];
  const out: HTMLCanvasElement[] = [];
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const { c, ctx } = canvasOf(page.width, page.height);
    ctx.drawImage(await loadImage(page.dataUrl), 0, 0, c.width, c.height);
    ctx.fillStyle = "#1a2a6c";
    ctx.textBaseline = "top";
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    for (const f of fields.filter((x) => x.page === i)) {
      const text = (values[f.id] || "").trim();
      if (!text) continue;
      const [y0, x0, y1, x1] = f.box;
      const pad = c.width * 0.004;
      const left = (x0 / 1000) * c.width + pad;
      const right = (x1 / 1000) * c.width - pad;
      const top = (y0 / 1000) * c.height;
      const boxW = Math.max(10, right - left);
      const boxH = Math.max(10, ((y1 - y0) / 1000) * c.height);
      const measureAt = (s: string, size: number) => {
        ctx.font = `${size}px ${FONT}`;
        return ctx.measureText(s).width;
      };
      const fit = fitText(f.multiline ? text : text.replace(/\s*\n\s*/g, " "), boxW, boxH, c.height, measureAt);
      if (!fit.fits) overflow.push(f.id);
      ctx.font = `${fit.size}px ${FONT}`;
      // A single line sits on the writing line at the bottom of its box
      const startY = fit.lines.length === 1 ? top + boxH - fit.size * 1.15 : top + fit.size * 0.15;
      fit.lines.forEach((line, k) => ctx.fillText(line, right, startY + k * fit.size * 1.25, boxW));
    }
    out.push(c);
  }
  return { pages: out, overflow };
}

/** Puts the filled pages together as a PDF, each page at the size of the original (A4 width). */
export async function pagesToPdf(canvases: HTMLCanvasElement[]): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  for (const c of canvases) {
    const jpg = await pdf.embedJpg(c.toDataURL("image/jpeg", 0.92));
    const w = 595.28;
    const h = (c.height / c.width) * w;
    const page = pdf.addPage([w, h]);
    page.drawImage(jpg, { x: 0, y: 0, width: w, height: h });
  }
  return pdf.save();
}
