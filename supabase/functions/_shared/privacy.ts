// Shared helpers: name masking, age instead of birth date, and a Gemini caller with timeouts.
export const PLACEHOLDER = "{{CHILD_NAME}}";

const HEB_PREFIXES = "ובכלמשה";
const LETTERS = "א-תA-Za-z";
const REGEX_SPECIAL = ".*+?^${}()|[]";
const BACKSLASH = String.fromCharCode(92);

const escapeRe = (s: string): string =>
  s.split("").map((ch) => (REGEX_SPECIAL.includes(ch) || ch === BACKSLASH ? BACKSLASH + ch : ch)).join("");

// Whole-word match, optionally preceded by a Hebrew prefix letter.
const nameRegex = (name: string): RegExp =>
  new RegExp(`(^|[^${LETTERS}])([${HEB_PREFIXES}]{0,2})(${escapeRe(name)})(?![${LETTERS}])`, "gi");

// rows: first and last names of all the teacher's children.
// Returns every full name, first name and last name, longest first.
export function buildVariants(rows: Array<{ first_name?: string | null; last_name?: string | null }>): string[] {
  const set = new Set<string>();
  for (const r of (rows || []).slice(0, 500)) {
    const first = String(r.first_name ?? "").trim().replace(/ +/g, " ");
    const last = String(r.last_name ?? "").trim().replace(/ +/g, " ");
    if (!first || first.length > 100 || last.length > 100) continue;
    if (last) set.add(`${first} ${last}`);
    if (first.replace(/[.'-]/g, "").length >= 2) set.add(first);
    if (last && last.replace(/[.'-]/g, "").length >= 3) set.add(last);
  }
  return [...set].sort((a, b) => b.length - a.length);
}

export function anonymize(text: unknown, variants: string[]): string {
  let out = String(text ?? "");
  for (const v of variants) out = out.replace(nameRegex(v), (_m, pre, pfx) => `${pre}${pfx}${PLACEHOLDER}`);
  return out;
}

// Age in years and months instead of a full birth date.
export function ageText(birthDate: string | null | undefined): string {
  if (!birthDate) return "גיל לא ידוע";
  const b = new Date(birthDate);
  if (isNaN(b.getTime())) return "גיל לא ידוע";
  const now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months < 0) return "גיל לא ידוע";
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return `גיל: ${years} שנים ו-${rest} חודשים`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const AI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

// The timeout covers waiting for the response headers; a streamed body is then left alone.
async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function callGemini(
  apiKey: string,
  models: string[],
  body: Record<string, unknown>,
  opts: { attempts?: number; timeoutMs?: number; budgetMs?: number } = {},
): Promise<{ ok: true; response: Response; model: string } | { ok: false; status: number }> {
  const attempts = opts.attempts ?? 2;
  const timeoutMs = opts.timeoutMs ?? 12000;
  const budgetMs = opts.budgetMs ?? 30000;
  const startedAt = Date.now();
  let lastStatus = 0;

  for (const model of models) {
    for (let a = 0; a < attempts; a++) {
      if (Date.now() - startedAt > budgetMs) {
        console.error("AI total time budget exceeded");
        return { ok: false, status: lastStatus };
      }
      let r: Response;
      try {
        r = await fetchWithTimeout(AI_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, model }),
        }, timeoutMs);
      } catch (err) {
        lastStatus = 0;
        console.error(`AI request failed (model=${model}, attempt=${a + 1}):`, String(err));
        break; // timeout or network failure: go to the next model
      }
      if (r.ok) return { ok: true, response: r, model };

      lastStatus = r.status;
      console.error(`AI error (model=${model}, attempt=${a + 1}):`, r.status);
      await r.text().catch(() => "");
      if (r.status === 429) break; // quota: next model at once
      if (r.status === 503 || r.status === 500) { await sleep(500 * (a + 1)); continue; }
      break;
    }
  }
  return { ok: false, status: lastStatus };
}

export function aiErrorResponse(status: number, headers: Record<string, string>): Response {
  let message = "שירות ה-AI אינו זמין כרגע. אפשר לנסות שוב בעוד רגע.";
  let code = 503;
  if (status === 0) { message = "שירות ה-AI לא הגיב בזמן. אפשר לנסות שוב בעוד רגע."; code = 504; }
  else if (status === 429) { message = "יותר מדי בקשות, או שמכסת ה-AI הסתיימה. נסי שוב בעוד כמה דקות."; code = 429; }
  else if (status === 402) { message = "נדרש תשלום עבור שימוש ב-AI."; code = 402; }
  else if (status === 401 || status === 403) { message = "מפתח ה-AI אינו תקין או פג תוקף."; code = 401; }
  return new Response(JSON.stringify({ error: message }), {
    status: code, headers: { ...headers, "Content-Type": "application/json" },
  });
}
