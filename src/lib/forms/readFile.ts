export const EMPTY_FILE_MESSAGE =
  "הקובץ שנבחר ריק או שלא נקרא במלואו. אם בחרת אותו מ-Drive או מוואטסאפ, הורידי אותו קודם לטלפון ונסי שוב.";
export const NOT_DOCX_MESSAGE =
  "הקובץ אינו קובץ Word (docx) תקין. אם הוא בפורמט doc ישן, שמרי אותו מחדש כ-docx ונסי שוב.";
export const CORRUPT_FILE_MESSAGE = "הקובץ נראה פגום או לא הושלם. נסי לשמור אותו מחדש ולהעלות שוב.";

function readWithFileReader(file: File): Promise<ArrayBuffer> {
  if (typeof FileReader === "undefined") return Promise.resolve(new ArrayBuffer(0));
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => resolve(new ArrayBuffer(0));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Reads the chosen file and checks that it really holds data. On a phone, a file picked from a cloud drive
 * or a chat app can arrive empty, so a second way of reading is tried before giving up.
 */
export async function readFileBytes(file: File, kind: "docx" | "pdf" | "image"): Promise<ArrayBuffer> {
  let bytes = new ArrayBuffer(0);
  try {
    bytes = await file.arrayBuffer();
  } catch {
    // fall through to the second way of reading
  }
  if (bytes.byteLength === 0) bytes = await readWithFileReader(file);
  if (bytes.byteLength === 0) throw new Error(EMPTY_FILE_MESSAGE);
  if (kind === "docx") {
    const head = new Uint8Array(bytes.slice(0, 2));
    if (head[0] !== 0x50 || head[1] !== 0x4b) throw new Error(NOT_DOCX_MESSAGE);
  }
  return bytes;
}

/** A message that is safe and clear for the teacher: our own Hebrew messages are kept, technical ones are replaced. */
export function friendlyUploadError(e: unknown): string {
  const message = e instanceof Error ? e.message : "";
  if (/zip|end of data|corrupt/i.test(message)) return CORRUPT_FILE_MESSAGE;
  if (/[א-ת]/.test(message)) return message;
  return "משהו השתבש בקריאת הקובץ. נסי שוב, או העלי קובץ אחר.";
}
