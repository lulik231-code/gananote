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
const MAX_INSTRUCTION = 2000;
const MAX_ANSWERS = 8;
const MAX_ANSWER_LEN = 1000;
const MAX_QUESTIONS = 6;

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

function toolArgs(data: any): Record<string, unknown> {
  const toolCall = data?.choices?.[0]?.message?.tool_calls?.[0];
  if (!toolCall) throw new Error("No tool call in response");
  return JSON.parse(toolCall.function.arguments);
}

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// The same questionnaire is used both for a referral to the eligibility committee and for a first grade readiness assessment.
const FORM_INTRO = `אתה עוזר לגננת למלא את "שאלון הפניה לוועדת זכאות ואפיון / לדיון בצוות רב-מקצועי" של משרד החינוך. גננות משתמשות באותו שאלון גם לוועדות וגם להערכת בשלות לקראת כיתה א'.`;

const SECTIONS_DESC = `הסעיפים:
- reason: סיבת ההפניה. בוועדה: הקשיים העיקריים בתחומי התפקוד. בהערכת בשלות: מטרת ההערכה והשאלה שעליה רוצים לענות, כפי שעולה מההנחיה.
- shortDescription: תיאור קצר של הילד/ה: הופעה חיצונית, ביקור בגן, תפקוד, תחומי עניין, יוזמה, יצירתיות, חוזקות וקשיים.
- cognitive: תחום קוגניטיבי ושפתי (תקשורת, הבנה והבעה בשפה, חשיבה).
- social: תחום חברתי.
- emotional: תחום התנהגותי ורגשי.
- independence: עצמאות בחיי היום-יום (שירותים, התלבשות, אכילה).
- motor: תחום מוטורי (גס ועדין, התמצאות במרחב).
- help: דרכים שבהן הגננת סייעה, ובמה הילד/ה נעזר/ת.
- summary: סיכום והמלצות.`;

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
    // Older clients send only child_id: they get the draft straight away, as before.
    const check = body?.check === true;
    const rawInstruction = clean(body?.instruction, MAX_INSTRUCTION);
    const rawAnswers: { question: string; answer: string }[] = Array.isArray(body?.answers)
      ? body.answers
          .slice(0, MAX_ANSWERS)
          .map((a: any) => ({ question: clean(a?.question, 500), answer: clean(a?.answer, MAX_ANSWER_LEN) }))
          .filter((a: { question: string }) => a.question)
      : [];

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

    // The teacher's own words are masked the same way as the observations before they reach the AI.
    const instruction = mask(rawInstruction);
    const answers = rawAnswers.map((a) => ({ question: mask(a.question), answer: mask(a.answer) }));

    const observations = [...logs]
      .reverse()
      .map((l) => `[${CATEGORY_HE[l.category] ?? l.category}, ${l.observation_date}] ${mask(l.parsed_text || l.original_text)}`)
      .join("\n");
    const material = buildMaterial(observations, instruction, answers);

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

    const isGirl = child.gender === "girl";
    const isBoy = child.gender === "boy";
    const genderNote = isGirl ? "הילדה" : isBoy ? "הילד" : "הילד/ה";

    // Step 1: check whether there is enough to fill the form well; if not, return questions for the teacher.
    if (check) {
      const checkPrompt = `${FORM_INTRO}
${privacyNote(genderNote)}
לפני המילוי, בדוק אם יש בידיך את כל מה שצריך כדי למלא את הסעיפים היטב, לפי הנחיית הגננת ולפי התצפיות. אם חסר מידע חיוני, נסח שאלות קצרות לגננת (בלשון נקבה, פנייה ישירה), כדי שתשלים אותו.
שאל רק כאשר באמת חסר משהו:
1. הגננת ביקשה להבליט או להדגיש נושא, ואין עליו מספיק מידע בתצפיות.
2. אחד התחומים: קוגניטיבי ושפתי, חברתי, התנהגותי ורגשי, מוטורי, כמעט ואינו מופיע בתצפיות.
3. בהפניה לוועדה: אין בתצפיות דרכי סיוע שהגננת ניסתה, או שסיבת ההפניה אינה ברורה.
4. לא ברור מההנחיה ומהתצפיות אם מדובר בהפניה לוועדה או בהערכת בשלות לכיתה א', וזה משנה את המילוי.
אל תשאל על:
- עצמאות בחיי היום-יום, הופעה חיצונית וביקור סדיר בגן. אם לא תועד קושי בתחומים האלה, הם ינוסחו כהתפתחות תקינה. שאל עליהם רק אם הגננת ביקשה להבליט בהם קושי ואין עליו פרטים.
- פרטים אישיים ומנהליים (תעודת זהות, הורים, כתובת, טלפונים, טיפולים, שם הגן), שהגננת ממלאת בעצמה.
- שמות של ילדים אחרים.
- דברים שכבר נענו בהשלמות של הגננת.
אם יש מספיק מידע, החזר רשימה ריקה. לכל היותר ${MAX_QUESTIONS} שאלות. אל תשתמש במקף ארוך.`;

      const checked = await callAI(GEMINI_API_KEY, {
        messages: [
          { role: "system", content: checkPrompt },
          { role: "user", content: material },
        ],
        tools: [
          {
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
          },
        ],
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

    // Step 2: write the draft.
    const he = isGirl
      ? { appearance: "הופעתה החיצונית תואמת את גילה, והיא מגיעה לגן נקייה ומסודרת", attendance: "מבקרת בגן באופן סדיר" }
      : isBoy
      ? { appearance: "הופעתו החיצונית תואמת את גילו, והוא מגיע לגן נקי ומסודר", attendance: "מבקר בגן באופן סדיר" }
      : { appearance: "הופעתו/ה החיצונית תואמת את גילו/ה, ומגיע/ה לגן נקי/ה ומסודר/ת", attendance: "מבקר/ת בגן באופן סדיר" };

    const systemPrompt = `${FORM_INTRO}
${privacyNote(genderNote)}
קיבלת את הנחיית הגננת, השלמות שכתבה (אם יש) ותצפיות שתיעדה לאורך השנה. כתוב טיוטה לכל אחד מהסעיפים, בעברית מקצועית, בגוף שלישי, בשפה פשוטה ועניינית.
הנחיית הגננת: הגננת כותבת מה להבליט ועל מה לשים דגש. ממנה עולה גם מטרת הטופס (ועדה או הערכת בשלות לכיתה א'). כתוב בהתאם לה: הבלט את מה שביקשה, וסדר את הדגשים בכל סעיף לפי מה שהיא רוצה להעביר. ההנחיה לא מתירה להמציא עובדות. אם אין הנחיה, הנח שזו הפניה לוועדה.
כללים מחייבים:
1. השתמש רק במידע שמופיע בתצפיות ובהשלמות של הגננת. אל תמציא עובדות, אבחנות, טיפולים, תאריכים או פרטי משפחה. כלל 2 הוא החריג היחיד.
2. ניסוח של התפתחות תקינה כשלא תועד קושי:
   א. independence: אם אין בתצפיות ובהשלמות שום אזכור של קושי בשימוש בשירותים, בהתלבשות או באכילה, כתוב ש${genderNote} עצמאי/ת בחיי היום-יום בהתאם לגיל: משתמש/ת בשירותים באופן עצמאי, מתלבש/ת ואוכל/ת בכוחות עצמו/ה. אם תועד קושי באחד מהם, תאר אותו לפי המידע, ואת השאר כתקינים.
   ב. shortDescription: אם לא נכתב דבר על ההופעה החיצונית, כלול את המשפט "${he.appearance}". אם לא תועדו היעדרויות או ביקור לא סדיר, כלול "${he.attendance}". אם תועד משהו בנושאים האלה, כתוב לפי מה שתועד.
   ג. הניסוח הזה חל רק על הנושאים שבסעיפים א ו-ב. בשאר הסעיפים אל תכתוב שהתפקוד תקין בלי מידע.
3. בשאר הסעיפים, אם אין מידע, החזר מחרוזת ריקה. אל תכתוב "אין מידע".
4. אל תנסח אבחנות רפואיות או פסיכולוגיות. תאר התנהגות ותפקוד.
5. כתוב מאוזן: ציין גם חוזקות וגם קשיים, כפי שהם עולים מהמידע, ובהדגשים שהגננת ביקשה.
6. בסעיף summary סכם את התמונה ואת הצורך בדיון או את מסקנת ההערכה, לפי מטרת הטופס. הגננת תשלים בעצמה המלצות מקצועיות, אלא אם כתבה אותן בהנחיה או בהשלמות.
7. help: רק דרכי סיוע שמופיעות בתצפיות או בהשלמות.
8. אל תכתוב שמות או פרטים מזהים של ילדים אחרים.
9. כתוב בלשון ${isGirl ? "נקבה" : isBoy ? "זכר" : "זכר/נקבה"} כשאתה מתאר את ${genderNote}.
10. אל תשתמש במקף ארוך.
${SECTIONS_DESC}`;

    const props: Record<string, unknown> = {};
    for (const k of SECTION_KEYS) props[k] = { type: "string" };

    const result = await callAI(GEMINI_API_KEY, {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: material },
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

    const parsed = toolArgs(result.data);
    const sections: Record<string, string> = {};
    for (const k of SECTION_KEYS) {
      // Mask any registered name the model echoed back; the client puts the first name in for display.
      sections[k] = mask(String(parsed[k] ?? "")).replace(/[—–]/g, "-");
    }
    return json({ sections, observation_count: logs.length });
  } catch (e) {
    console.error("fill-referral-form error:", e);
    const unauthorized = e instanceof Error && (e.message === "Unauthorized" || e.message === "Missing authorization");
    return json({ error: unauthorized ? "נדרשת התחברות מחדש." : "אירעה שגיאה. נסי שוב בעוד רגע." }, unauthorized ? 401 : 500);
  }
});
