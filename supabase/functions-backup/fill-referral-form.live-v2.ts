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
const ACTION = "fill-referral-form";
const MAX_LOGS = 150;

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

const SECTION_KEYS = [
  "reason",
  "shortDescription",
  "cognitive",
  "social",
  "emotional",
  "independence",
  "motor",
  "help",
  "summary",
] as const;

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

// This function stores nothing: it reads observations, returns a draft, and only logs the usage count.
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

    const { child_id } = await req.json();
    if (!child_id || typeof child_id !== "string") throw new Error("Missing child_id");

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

    const observations = [...logs]
      .reverse()
      .map((l) => `[${CATEGORY_HE[l.category] ?? l.category}, ${l.observation_date}] ${mask(l.parsed_text || l.original_text)}`)
      .join("\n");

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

    const genderNote = child.gender === "girl" ? "הילדה" : child.gender === "boy" ? "הילד" : "הילד/ה";
    const systemPrompt = `אתה עוזר לגננת למלא את שאלון ההפניה של משרד החינוך לוועדת זכאות ואפיון. שם ${genderNote} הוסתר ומופיע כ-${PLACEHOLDER}. השתמש ב-${PLACEHOLDER} בלבד ואל תמציא שם. שמות של ילדים אחרים בגן הוסתרו ומופיעים כ"${OTHER_LABEL}"; אל תנחש את שמם.
קיבלת תצפיות שהגננת תיעדה לאורך השנה. כתוב טיוטה לכל אחד מהסעיפים, בעברית מקצועית, בגוף שלישי, בשפה פשוטה ועניינית.
כללים מחייבים:
1. השתמש רק במידע שמופיע בתצפיות. אל תמציא עובדות, אבחנות, טיפולים, תאריכים או פרטי משפחה.
2. אם אין בתצפיות מידע על סעיף מסוים, החזר מחרוזת ריקה לסעיף הזה. אל תכתוב "אין מידע".
3. אל תנסח אבחנות רפואיות או פסיכולוגיות. תאר התנהגות ותפקוד.
4. כתוב מאוזן: ציין גם חוזקות וגם קשיים, כפי שהם עולים מהתצפיות.
5. בסעיף "סיכום והמלצות" סכם את התמונה ואת הצורך בדיון בלבד. הגננת תשלים בעצמה המלצות מקצועיות.
6. אל תשתמש במקף ארוך.
הסעיפים:
- reason: סיבת ההפניה, הקשיים העיקריים בתחומי התפקוד.
- shortDescription: תיאור קצר של הילד/ה (תפקוד, תחומי עניין, חוזקות וקשיים).
- cognitive: תחום קוגניטיבי ושפתי (תקשורת, הבנה והבעה בשפה, חשיבה).
- social: תחום חברתי.
- emotional: תחום התנהגותי ורגשי.
- independence: עצמאות בחיי היום-יום (שירותים, התלבשות, אכילה).
- motor: תחום מוטורי (גס ועדין).
- help: דרכים שבהן הגננת סייעה, ובמה הילד/ה נעזר/ת, רק אם מופיע בתצפיות.
- summary: סיכום והמלצות.`;

    const props: Record<string, unknown> = {};
    for (const k of SECTION_KEYS) props[k] = { type: "string" };

    const result = await callAI(GEMINI_API_KEY, {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: observations },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "fill_form",
            description: "Draft sections of the referral questionnaire",
            parameters: { type: "object", properties: props, required: [...SECTION_KEYS], additionalProperties: false },
          },
        },
      ],
      tool_choice: { type: "function", function: { name: "fill_form" } },
    });
    if (!result.ok) return json({ error: "שירות ה-AI אינו זמין כרגע. נסי שוב בעוד רגע." }, 503);

    const toolCall = result.data.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) throw new Error("No tool call in response");
    const parsed = JSON.parse(toolCall.function.arguments);

    const sections: Record<string, string> = {};
    for (const k of SECTION_KEYS) {
      // Mask any registered name the model echoed back; the client puts the first name in for display.
      sections[k] = mask(String(parsed[k] ?? "")).replace(/[—–]/g, "-");
    }
    return json({ sections, observation_count: logs.length });
  } catch (e) {
    console.error("fill-referral-form error:", e);
    return json({ error: e instanceof Error ? e.message : "Unknown error" }, 500);
  }
});
