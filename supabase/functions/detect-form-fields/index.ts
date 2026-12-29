import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Finds the writing places of a teacher's own blank form and says what goes in each.
// Word forms: the browser finds the places and sends only their labels. PDF and scanned forms: the
// page pictures are sent and the model returns where each writing place is on the page.
// Nothing is stored here. A form that already holds the name of one of the teacher's children is refused.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const AI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const AI_MODELS = ["gemini-3-flash-preview", "gemini-2.5-flash"];
const ATTEMPT_TIMEOUT_MS = 60000;
const DAILY_LIMIT = 15;
const ACTION = "detect-form-fields";
const MAX_SLOTS = 120;
const MAX_PAGES = 10;
const MAX_PAGE_CHARS = 3_000_000;
const MAX_FIELDS_PER_PAGE = 80;

const KINDS = [
  "child_first_name",
  "child_last_name",
  "child_full_name",
  "birth_date",
  "age",
  "gender",
  "teacher_name",
  "today",
  "observation",
  "teacher",
] as const;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

class UserError extends Error {
  constructor(message: string, public status = 400, public reason = "") {
    super(message);
  }
}

const LETTERS = "א-תA-Za-z";
const HEB_PREFIXES = "ובכלמשה";
const BACKSLASH = String.fromCharCode(92);
const REGEX_SPECIAL = ".*+?^${}()|[]";
const escapeRe = (s: string) =>
  s.split("").map((ch) => (REGEX_SPECIAL.includes(ch) || ch === BACKSLASH ? BACKSLASH + ch : ch)).join("");
const nameRegex = (name: string) =>
  new RegExp(`(^|[^${LETTERS}])([${HEB_PREFIXES}]{0,2})(${escapeRe(name)})(?![${LETTERS}])`, "i");

function nameVariants(rows: Array<{ first_name?: string | null; last_name?: string | null }>): string[] {
  const set = new Set<string>();
  for (const r of (rows || []).slice(0, 1000)) {
    const first = String(r.first_name ?? "").trim().replace(/ +/g, " ");
    const last = String(r.last_name ?? "").trim().replace(/ +/g, " ");
    if (!first || first.length > 100 || last.length > 100) continue;
    if (last) set.add(`${first} ${last}`);
    if (first.replace(/[.'-]/g, "").length >= 2) set.add(first);
    if (last && last.replace(/[.'-]/g, "").length >= 3) set.add(last);
  }
  return [...set].sort((a, b) => b.length - a.length);
}

const holdsName = (text: string, names: string[]) => names.some((n) => nameRegex(n).test(text));
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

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

const KIND_GUIDE = `סוגי מילוי:
- child_first_name, child_last_name, child_full_name: שם פרטי, שם משפחה או שם מלא של הילד/ה.
- birth_date: תאריך לידה של הילד/ה. age: גיל. gender: מין.
- teacher_name: שם הגננת, שם הממלאת או שם הגורם המפנה כשהוא הגננת.
- today: תאריך המילוי או התאריך של היום.
- observation: כל מקום שמתאר את הילד/ה: תפקוד, התפתחות, התנהגות, חוזקות, קשיים, תחומי עניין, דרכי סיוע שנוסו, סיבת הפניה, סיכום והמלצות. בשדות כאלה כתוב ב-hint משפט קצר בעברית: מה צריך לכתוב שם.
- teacher: כל השאר, שהגננת ממלאת בעצמה: תעודת זהות, פרטי הורים, כתובת, טלפון, שם הגן, טיפולים, אבחונים, חתימה, משבצות סימון.`;

const PRIVACY = `אל תכתוב שמות של ילדים. אם בטופס כבר כתוב שם של ילד או פרטים על ילד מסוים, אל תעתיק אותם לתשובה. אל תשתמש במקף ארוך.`;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new UserError("נדרשת התחברות מחדש.", 401);
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) throw new UserError("נדרשת התחברות מחדש.", 401);

    const body = await req.json().catch(() => ({}));
    const mode = body?.mode;
    if (mode !== "docx" && mode !== "image") throw new UserError("בקשה לא תקינה.");

    // Read and check the input before spending the daily quota
    const slots: { id: string; label: string; context: string }[] = [];
    const pages: string[] = [];
    if (mode === "docx") {
      if (!Array.isArray(body.slots) || body.slots.length === 0) throw new UserError("לא נמצאו בטופס מקומות לכתיבה.", 422);
      for (const s of body.slots.slice(0, MAX_SLOTS)) {
        const id = clean(s?.id, 20);
        if (!/^s\d{1,3}$/.test(id)) throw new UserError("בקשה לא תקינה.");
        slots.push({ id, label: clean(s?.label, 200), context: clean(s?.context, 300) });
      }
    } else {
      if (!Array.isArray(body.pages) || body.pages.length === 0) throw new UserError("לא התקבלו עמודים.");
      if (body.pages.length > MAX_PAGES) throw new UserError(`אפשר להעלות טופס של עד ${MAX_PAGES} עמודים.`, 422);
      for (const p of body.pages) {
        if (typeof p !== "string" || !p.startsWith("data:image/jpeg;base64,") || p.length > MAX_PAGE_CHARS) {
          throw new UserError("בקשה לא תקינה.");
        }
        pages.push(p);
      }
    }

    const { data: allKids, error: kidsError } = await supabase
      .from("children_identity")
      .select("first_name, last_name")
      .eq("user_id", user.id)
      .limit(1000);
    if (kidsError) throw kidsError;
    const names = nameVariants(allKids || []);
    const filledMessage = "נראה שבטופס כבר כתוב שם של ילד מהגן. כדי לשמור על פרטיות, אפשר להעלות רק טופס ריק.";

    if (mode === "docx" && slots.some((s) => holdsName(`${s.label} ${s.context}`, names))) {
      throw new UserError(filledMessage, 422, "child_name");
    }

    const { data: gate, error: gateError } = await supabase.rpc("check_and_log_ai_usage", {
      p_action: ACTION,
      p_limit: DAILY_LIMIT,
    });
    if (gateError) throw new Error("Quota check failed");
    if (!gate?.allowed) {
      const msg = gate?.reason === "not_approved"
        ? "החשבון שלך עדיין ממתין לאישור מנהלת."
        : "הגעת למכסה היומית של העלאת טפסים. נסי שוב מחר.";
      return json({ error: msg }, 403);
    }

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

    if (mode === "docx") {
      const prompt = `אתה עוזר לגננת להכין טופס שהיא העלתה, כדי שימולא אוטומטית בשביל ילד מהגן. קיבלת רשימה של מקומות לכתיבה בטופס, עם הכותרת של כל מקום וההקשר שלו (הטקסט שלפניו או השורה בטבלה). קבע לכל מקום מה ייכתב בו.
${KIND_GUIDE}
${PRIVACY}
החזר רשומה לכל id שקיבלת.`;
      const result = await callAI(GEMINI_API_KEY, {
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: slots.map((s) => `${s.id}: ${s.label || "(בלי כותרת)"}${s.context ? ` | הקשר: ${s.context}` : ""}`).join("\n") },
        ],
        tools: [{
          type: "function",
          function: {
            name: "classify_fields",
            description: "What to write in each writing place of the form",
            parameters: {
              type: "object",
              properties: {
                fields: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: { id: { type: "string" }, kind: { type: "string", enum: [...KINDS] }, hint: { type: "string" } },
                    required: ["id", "kind"],
                  },
                },
              },
              required: ["fields"],
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "classify_fields" } },
      });
      if (!result.ok) return json({ error: "שירות ה-AI אינו זמין כרגע. נסי שוב בעוד רגע." }, 503);
      const got = toolArgs(result.data).fields;
      const byId = new Map<string, { kind: string; hint: string }>();
      for (const f of Array.isArray(got) ? got : []) {
        const id = clean(f?.id, 20);
        const kind = KINDS.includes(f?.kind) ? f.kind : "teacher";
        byId.set(id, { kind, hint: clean(f?.hint, 200).replace(/[—–]/g, "-") });
      }
      const fields = slots.map((s) => ({
        id: s.id,
        kind: byId.get(s.id)?.kind ?? "teacher",
        hint: holdsName(byId.get(s.id)?.hint ?? "", names) ? "" : byId.get(s.id)?.hint ?? "",
      }));
      return json({ fields });
    }

    // Pictures: one request per page, in parallel
    const pagePrompt = `אתה עוזר לגננת להכין טופס שהיא העלתה כתמונה או כ-PDF, כדי שימולא אוטומטית בשביל ילד מהגן. בתמונה עמוד אחד של הטופס.
מצא כל מקום שבו יש מקום לכתוב: קו ריק לכתיבה, משבצת ריקה בטבלה, או תיבה ריקה מתחת לכותרת. אל תכלול משבצות סימון קטנות, כותרות, טקסט מודפס או מקומות שכבר כתוב בהם.
לכל מקום החזר:
- box_2d: המלבן של השטח הריק שבו כותבים בלבד, לא של הכותרת, בפורמט [ymin, xmin, ymax, xmax] במספרים שלמים בין 0 ל-1000 ביחס לגודל התמונה. בקו לכתיבה, המלבן כולל את הגובה של שורה אחת מעל הקו.
- label: הכותרת המודפסת של המקום, כפי שהיא כתובה בטופס.
- kind ו-hint לפי ההסבר.
- multiline: true אם יש מקום לכמה שורות.
${KIND_GUIDE}
${PRIVACY}`;
    const results = await Promise.all(pages.map((url) =>
      callAI(GEMINI_API_KEY, {
        messages: [
          { role: "system", content: pagePrompt },
          { role: "user", content: [{ type: "text", text: "עמוד הטופס:" }, { type: "image_url", image_url: { url } }] },
        ],
        tools: [{
          type: "function",
          function: {
            name: "page_fields",
            description: "Writing places found on the page",
            parameters: {
              type: "object",
              properties: {
                fields: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      box_2d: { type: "array", items: { type: "integer" } },
                      label: { type: "string" },
                      kind: { type: "string", enum: [...KINDS] },
                      hint: { type: "string" },
                      multiline: { type: "boolean" },
                    },
                    required: ["box_2d", "label", "kind"],
                  },
                },
              },
              required: ["fields"],
            },
          },
        }],
        tool_choice: { type: "function", function: { name: "page_fields" } },
      })
    ));
    if (results.some((r) => !r.ok)) return json({ error: "שירות ה-AI אינו זמין כרגע. נסי שוב בעוד רגע." }, 503);

    const fields: unknown[] = [];
    results.forEach((r, page) => {
      if (!r.ok) return;
      const got = toolArgs(r.data).fields;
      for (const f of (Array.isArray(got) ? got : []).slice(0, MAX_FIELDS_PER_PAGE)) {
        const b = Array.isArray(f?.box_2d) ? f.box_2d.map((n: unknown) => Math.round(Number(n))) : [];
        if (b.length !== 4 || b.some((n: number) => !Number.isFinite(n))) continue;
        const [y0, x0, y1, x1] = b.map((n: number) => Math.max(0, Math.min(1000, n)));
        if (y1 - y0 < 5 || x1 - x0 < 10) continue;
        fields.push({
          id: `p${page}f${fields.length}`,
          page,
          box: [y0, x0, y1, x1],
          label: clean(f?.label, 200).replace(/[—–]/g, "-"),
          kind: KINDS.includes(f?.kind) ? f.kind : "teacher",
          hint: clean(f?.hint, 200).replace(/[—–]/g, "-"),
          multiline: f?.multiline === true,
        });
      }
    });
    // The pictures were blank as far as the teacher said; if a child's name shows up anyway, stop here.
    if (fields.some((f: any) => holdsName(`${f.label} ${f.hint}`, names))) {
      throw new UserError(filledMessage, 422, "child_name");
    }
    if (fields.length === 0) throw new UserError("לא מצאתי בטופס מקומות לכתיבה.", 422);
    return json({ fields });
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message, reason: e.reason || undefined }, e.status);
    console.error("detect-form-fields error:", e);
    return json({ error: "אירעה שגיאה. נסי שוב בעוד רגע." }, 500);
  }
});
