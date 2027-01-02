import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const PLACEHOLDER = "{{CHILD_NAME}}";
const OTHER_LABEL = "חבר/ה מהגן";
const AI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const AI_MODELS = ["gemini-3-flash-preview", "gemini-2.5-flash"];
const ATTEMPT_TIMEOUT_MS = 40000;
const DAILY_LIMIT = 20;
const ACTION = "fill-custom-form";
const MAX_LOGS = 150;
const MAX_INSTRUCTION = 2000;
const MAX_ANSWERS = 8;
const MAX_ANSWER_LEN = 1000;
const MAX_QUESTIONS = 6;
const MAX_FIELDS = 80;
const MAX_RATING_ROWS = 80;
const MAX_OPTIONS = 8;

const CATEGORY_HE: Record<string, string> = {
  gross_motor: "מוטוריקה גסה",
  fine_motor: "מוטוריקה עדינה",
  language: "שפה",
  math: "חשבון",
  literacy: "אוריינות",
  social: "חברתי",
  emotional: "רגשי",
  funny_quotes: "הברקות",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const LETTERS = "א-תA-Za-z";
const HEB_PREFIXES = "ובכלמשה";
const BACKSLASH = String.fromCharCode(92);
const REGEX_SPECIAL = ".*+?^${}()|[]";
const escapeRe = (s: string) =>
  s.split("").map((ch) => (REGEX_SPECIAL.includes(ch) || ch === BACKSLASH ? BACKSLASH + ch : ch)).join("");
const nameRegex = (name: string) =>
  new RegExp(`(^|[^${LETTERS}])([${HEB_PREFIXES}]{0,2})(${escapeRe(name)})(?![${LETTERS}])`, "gi");
const anonymize = (text: string, names: string[]) => {
  let out = text;
  for (const n of names) out = out.replace(nameRegex(n), (_m, pre, pfx) => `${pre}${pfx}${PLACEHOLDER}`);
  return out;
};

// Names of the teacher's other children (full, first, last), minus this child's own names, longest first.
function otherChildNames(rows: Array<{ first_name?: string | null; last_name?: string | null }>, own: string[]): string[] {
  const set = new Set<string>();
  for (const r of (rows || []).slice(0, 500)) {
    const first = String(r.first_name ?? "").trim().replace(/ +/g, " ");
    const last = String(r.last_name ?? "").trim().replace(/ +/g, " ");
    if (!first || first.length > 100 || last.length > 100) continue;
    if (last) set.add(`${first} ${last}`);
    if (first.replace(/[.'-]/g, "").length >= 2) set.add(first);
    if (last && last.replace(/[.'-]/g, "").length >= 3) set.add(last);
  }
  for (const n of own) set.delete(n.trim());
  return [...set].sort((a, b) => b.length - a.length);
}

// Other children's names become a neutral label, so they never reach the AI and are not confused with this child.
const maskOthers = (text: string, names: string[]) => {
  let out = text;
  for (const n of names) out = out.replace(nameRegex(n), (_m, pre, pfx) => `${pre}${pfx}${OTHER_LABEL}`);
  return out;
};

async function callAI(apiKey: string, body: Record<string, unknown>) {
  for (const model of AI_MODELS) {
    try {
      const response = await fetch(AI_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, model }),
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      });
      if (response.ok) return { ok: true as const, data: await response.json() };
      console.error(`AI error (model=${model}):`, response.status);
    } catch (err) {
      console.error(`AI request failed (model=${model}):`, String(err));
    }
  }
  return { ok: false as const };
}

function toolArgs(data: any): Record<string, unknown> {
  const toolCall = data?.choices?.[0]?.message?.tool_calls?.[0];
  if (!toolCall) throw new Error("No tool call in response");
  return JSON.parse(toolCall.function.arguments);
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");


function privacyNote(genderNote: string) {
  return `שם ${genderNote} הוסתר ומופיע כ-${PLACEHOLDER}. השתמש ב-${PLACEHOLDER} בלבד ואל תמציא שם. שמות של ילדים אחרים בגן הוסתרו ומופיעים כ"${OTHER_LABEL}"; אל תנחש את שמם, ואל תכתוב בטופס שמות או פרטים מזהים של ילדים אחרים.`;
}

function buildMaterial(observations: string, instruction: string, answers: { question: string; answer: string }[]) {
  const parts: string[] = [];
  parts.push(`הנחיית הגננת למילוי:\n${instruction || "(לא נכתבה הנחיה)"}`);
  if (answers.length) {
    parts.push(
      "השלמות שהגננת כתבה בתשובה לשאלות:\n" +
        answers.map((a) => `שאלה: ${a.question}\nתשובה: ${a.answer || "(לא נענתה)"}`).join("\n\n"),
    );
  }
  parts.push(`תצפיות שהגננת תיעדה לאורך השנה:\n${observations}`);
  return parts.join("\n\n");
}

type Field = { id: string; label: string; hint: string; multiline: boolean };
type RatingRow = { id: string; criterion: string; options: string[] };

// A teacher's own form: the browser sends only the descriptive fields (label and hint), and gets text for each.
// This function stores nothing: it reads observations, returns questions or a draft, and only logs the usage count.
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing authorization");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw new Error("Unauthorized");

    const body = await req.json().catch(() => ({}));
    const child_id = body?.child_id;
    if (!child_id || typeof child_id !== "string") throw new Error("Missing child_id");
    const check = body?.check === true;
    const formName = clean(body?.form_name, 200);
    const rawInstruction = clean(body?.instruction, MAX_INSTRUCTION);
    const rawAnswers: { question: string; answer: string }[] = Array.isArray(body?.answers)
      ? body.answers
          .slice(0, MAX_ANSWERS)
          .map((a: any) => ({ question: clean(a?.question, 500), answer: clean(a?.answer, MAX_ANSWER_LEN) }))
          .filter((a: { question: string }) => a.question)
      : [];
    const rawFields: Field[] = (Array.isArray(body?.fields) ? body.fields : [])
      .slice(0, MAX_FIELDS)
      .map((f: any) => ({ id: clean(f?.id, 20), label: clean(f?.label, 200), hint: clean(f?.hint, 200), multiline: f?.multiline === true }))
      .filter((f: Field) => /^[a-z0-9]{1,20}$/.test(f.id));
    // Rating rows of a table: one criterion and the options the teacher can mark. The function only suggests.
    const rawRows: RatingRow[] = (Array.isArray(body?.rating_rows) ? body.rating_rows : [])
      .slice(0, MAX_RATING_ROWS)
      .map((r: any) => ({
        id: clean(r?.id, 20),
        criterion: clean(r?.criterion, 200),
        options: (Array.isArray(r?.options) ? r.options : []).slice(0, MAX_OPTIONS).map((o: any) => clean(o, 40)).filter(Boolean),
      }))
      .filter((r: RatingRow) => /^[a-z0-9]{1,20}$/.test(r.id) && r.criterion && r.options.length >= 2);
    if (rawFields.length === 0 && rawRows.length === 0) return json({ error: "אין בטופס שדות שממלאים מהתצפיות." }, 422);

    const { data: gate, error: gateError } = await supabase.rpc("check_and_log_ai_usage", {
      p_action: ACTION,
      p_limit: DAILY_LIMIT,
    });
    if (gateError) throw new Error("Quota check failed");
    if (!gate?.allowed) {
      const msg = gate?.reason === "not_approved"
        ? "החשבון שלך עדיין ממתין לאישור מנהלת."
        : "הגעת למכסה היומית של מילוי טפסים. נסי שוב מחר.";
      return json({ error: msg }, 403);
    }

    const { data: child } = await supabase
      .from("children_identity")
      .select("first_name, last_name, gender")
      .eq("id", child_id)
      .maybeSingle();
    if (!child) throw new Error("Child not found");

    const [{ data: logs, error: logsError }, { data: allKids }] = await Promise.all([
      supabase
        .from("pedagogical_logs")
        .select("category, parsed_text, original_text, observation_date")
        .eq("child_id", child_id)
        .order("observation_date", { ascending: false })
        .limit(MAX_LOGS),
      supabase.from("children_identity").select("first_name, last_name").eq("user_id", user.id).limit(500),
    ]);
    if (logsError) throw logsError;
    if (!logs || logs.length === 0) {
      return json({ error: "אין עדיין תצפיות על הילד/ה, ולכן אין ממה למלא. אפשר למלא את הטופס ידנית." }, 422);
    }

    const names = [child.first_name, child.last_name, [child.first_name, child.last_name].filter(Boolean).join(" ")]
      .filter((n): n is string => !!n && n.trim().length >= 2)
      .sort((a, b) => b.length - a.length);
    const others = otherChildNames(allKids || [], names);
    const mask = (t: string) => maskOthers(anonymize(t, names), others);

    const instruction = mask(rawInstruction);
    const answers = rawAnswers.map((a) => ({ question: mask(a.question), answer: mask(a.answer) }));
    const fields = rawFields.map((f) => ({ ...f, label: mask(f.label), hint: mask(f.hint) }));
    const title = mask(formName);
    const rows = rawRows.map((r) => ({ ...r, criterion: mask(r.criterion), options: r.options.map((o) => mask(o)) }));

    const observations = [...logs]
      .reverse()
      .map((l) => `[${CATEGORY_HE[l.category] ?? l.category}, ${l.observation_date}] ${mask(l.parsed_text || l.original_text)}`)
      .join("\n");
    const material = buildMaterial(observations, instruction, answers);
    const fieldList = fields
      .map((f) => `- ${f.id}: ${f.label || "(בלי כותרת)"}${f.hint ? ` (${f.hint})` : ""}${f.multiline ? " [כמה שורות]" : " [שורה אחת]"}`)
      .join("\n");

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

    const isGirl = child.gender === "girl";
    const isBoy = child.gender === "boy";
    const genderNote = isGirl ? "הילדה" : isBoy ? "הילד" : "הילד/ה";
    const intro = `אתה עוזר לגננת למלא טופס שהיא העלתה${title ? `, "${title}"` : ""}, על סמך התצפיות שתיעדה על ${genderNote}.`;

    if (check && fields.length > 0) {
      const checkPrompt = `${intro}
${privacyNote(genderNote)}
השדות שצריך למלא:
${fieldList}
לפני המילוי, בדוק אם יש בידיך מספיק מידע כדי למלא את השדות היטב, לפי הנחיית הגננת ולפי התצפיות. אם חסר מידע חיוני לשדה מרכזי, או שהגננת ביקשה להבליט נושא שאין עליו מידע, נסח שאלות קצרות לגננת (בלשון נקבה, פנייה ישירה).
אל תשאל על פרטים אישיים ומנהליים, על שמות של ילדים אחרים, או על דברים שכבר נענו בהשלמות.
אם יש מספיק מידע, החזר רשימה ריקה. לכל היותר ${MAX_QUESTIONS} שאלות. אל תשתמש במקף ארוך.`;
      const checked = await callAI(GEMINI_API_KEY, {
        messages: [
          { role: "system", content: checkPrompt },
          { role: "user", content: material },
        ],
        tools: [{
          type: "function",
          function: {
            name: "missing_details",
            description: "Questions for the teacher about details missing for filling the form",
            parameters: {
              type: "object",
              properties: { questions: { type: "array", items: { type: "string" } } },
              required: ["questions"],
              additionalProperties: false,
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "missing_details" } },
      });
      if (!checked.ok) return json({ error: "שירות ה-AI אינו זמין כרגע. נסי שוב בעוד רגע." }, 503);
      const qs = toolArgs(checked.data).questions;
      const questions = (Array.isArray(qs) ? qs : [])
        .map((q) => mask(String(q ?? "")).replace(/[—–]/g, "-").trim())
        .filter((q) => q.length > 0)
        .slice(0, MAX_QUESTIONS);
      if (questions.length > 0) return json({ questions, observation_count: logs.length });
    }

    const systemPrompt = `${intro}
${privacyNote(genderNote)}
קיבלת את הנחיית הגננת, השלמות שכתבה (אם יש) ותצפיות שתיעדה לאורך השנה. כתוב טקסט לכל אחד מהשדות ברשימה, לפי הכותרת וההסבר שלו, בעברית מקצועית, בגוף שלישי, בשפה פשוטה ועניינית.
כללים מחייבים:
1. השתמש רק במידע שמופיע בתצפיות ובהשלמות של הגננת. אל תמציא עובדות, אבחנות, טיפולים, תאריכים או פרטי משפחה.
2. אם אין מידע לשדה, החזר מחרוזת ריקה. אל תכתוב "אין מידע".
3. שדה שסומן [שורה אחת] מקבל משפט קצר אחד. שדה שסומן [כמה שורות] יכול לקבל כמה משפטים, אבל בלי להאריך: הטקסט צריך להיכנס למקום בטופס.
4. אל תנסח אבחנות רפואיות או פסיכולוגיות. תאר התנהגות ותפקוד.
5. כתוב מאוזן: ציין גם חוזקות וגם קשיים, כפי שהם עולים מהמידע, ובהדגשים שהגננת ביקשה בהנחיה.
6. אל תכתוב שמות או פרטים מזהים של ילדים אחרים.
7. כתוב בלשון ${isGirl ? "נקבה" : isBoy ? "זכר" : "זכר/נקבה"} כשאתה מתאר את ${genderNote}.
8. אל תשתמש במקף ארוך.
השדות:
${fieldList}`;

    // The text fields and the rating rows are sent to the AI at the same time, so a long form takes about half as long
    const values: Record<string, string> = {};
    let fillCall: ReturnType<typeof callAI> | null = null;
    let rateCall: ReturnType<typeof callAI> | null = null;
    if (fields.length > 0) {
      const props: Record<string, unknown> = {};
      for (const f of fields) props[f.id] = { type: "string" };

      fillCall = callAI(GEMINI_API_KEY, {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: material },
        ],
        tools: [{
          type: "function",
          function: {
            name: "fill_form",
            description: "Draft text for each field of the form",
            parameters: { type: "object", properties: props, required: fields.map((f) => f.id), additionalProperties: false },
          },
        }],
        tool_choice: { type: "function", function: { name: "fill_form" } },
      });
    }

    // Suggested marks for the rating rows. An option is suggested only when the observations support it.
    const ratings: Record<string, { choice: string; basis: string; inferred: boolean }> = {};
    if (rows.length > 0) {
      const rowList = rows.map((r) => `- ${r.id}: ${r.criterion} | אפשרויות: ${r.options.join(" / ")}`).join("\n");
      const ratePrompt = `${intro}
${privacyNote(genderNote)}
לפניך שורות דירוג מהטופס. לכל שורה יש קריטריון ואפשרויות שהגננת מסמנת.
כללים מחייבים:
1. הגננת בדרך כלל לא כותבת תצפיות על הקריטריונים המדויקים של הטופס. מותר, ורצוי, להסיק מהתנהגות מתועדת אל קריטריון קרוב אליה: למשל ילד שנמנע מישיבה ליד שולחן יצירה או ממהר לעזוב אותו מצביע על קושי לשבת לאורך זמן, ועשוי להשפיע גם על קשב וריכוז. החלק הזה נקרא הסקה.
2. בחר אפשרות לשורה רק אם יש בתצפיות התנהגות מתועדת, ישירה או קרובה, שתומכת בה. אם אין שום התנהגות רלוונטית, החזר choice ריק. אל תנחש, ואל תסיק שהכול תקין מכך שלא תועד קושי.
3. אל תסיק אבחנות רפואיות או פסיכולוגיות, ואל תכתוב שם של הפרעה. הסקה היא רק על רמת התפקוד בקריטריון של השורה.
4. choice חייב להיות בדיוק אחת האפשרויות של אותה שורה, או מחרוזת ריקה.
5. inferred הוא true כשההצעה נשענת על הסקה מהתנהגות קרובה, ו-false כשהתצפית עוסקת ישירות בקריטריון.
6. ב-basis כתוב משפט קצר אחד (עד 120 תווים) שמצטט או מתאר את ההתנהגות המתועדת. בהסקה ציין במפורש את ההתנהגות שממנה הסקת. אם choice ריק, basis ריק.
7. אל תכתוב שמות או פרטים מזהים של ילדים. אל תשתמש במקף ארוך.
השורות:
${rowList}`;
      rateCall = callAI(GEMINI_API_KEY, {
        messages: [
          { role: "system", content: ratePrompt },
          { role: "user", content: material },
        ],
        tools: [{
          type: "function",
          function: {
            name: "rate_rows",
            description: "Suggested option for each rating row, only where the observations support it",
            parameters: {
              type: "object",
              properties: {
                ratings: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: { id: { type: "string" }, choice: { type: "string" }, inferred: { type: "boolean" }, basis: { type: "string" } },
                    required: ["id", "choice", "inferred", "basis"],
                  },
                },
              },
              required: ["ratings"],
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "rate_rows" } },
      });
    }

    const [result, rated] = await Promise.all([fillCall, rateCall]);
    if ((result && !result.ok) || (rated && !rated.ok)) {
      return json({ error: "שירות ה-AI אינו זמין כרגע. נסי שוב בעוד רגע." }, 503);
    }
    if (result?.ok) {
      const parsed = toolArgs(result.data);
      for (const f of fields) values[f.id] = mask(String(parsed[f.id] ?? "")).replace(/[—–]/g, "-");
    }
    if (rated?.ok) {
      const got = toolArgs(rated.data).ratings;
      const byId = new Map<string, RatingRow>(rows.map((r) => [r.id, r]));
      for (const item of Array.isArray(got) ? got : []) {
        const row = byId.get(clean(item?.id, 20));
        if (!row) continue;
        const choice = clean(item?.choice, 40);
        if (!row.options.includes(choice)) continue; // only one of the options of this row counts
        const basis = mask(clean(item?.basis, 160)).replace(/[—–]/g, "-");
        if (!basis) continue; // a suggestion without a stated basis is not shown
        ratings[row.id] = { choice, basis, inferred: item?.inferred === true };
      }
    }
    return json({ values, ratings, observation_count: logs.length });
  } catch (e) {
    console.error("fill-custom-form error:", e);
    const unauthorized = e instanceof Error && (e.message === "Unauthorized" || e.message === "Missing authorization");
    return json({ error: unauthorized ? "נדרשת התחברות מחדש." : "אירעה שגיאה. נסי שוב בעוד רגע." }, unauthorized ? 401 : 500);
  }
});
