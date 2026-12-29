import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const PLACEHOLDER = "{{CHILD_NAME}}";
const AI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const AI_MODELS = ["gemini-3-flash-preview", "gemini-2.5-flash"];
const ATTEMPT_TIMEOUT_MS = 20000;
const BATCH_SIZE = 40;
const DAILY_LIMIT = 30; // each call rates up to BATCH_SIZE observations of one child
const ACTION = "assess-sentiment";
const READINESS_CATEGORIES = ["literacy", "language", "math", "emotional", "social"];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// ---- Name masking (names never leave this function) ----
const LETTERS = "א-תA-Za-z";
const HEB_PREFIXES = "ובכלמשה";
const BACKSLASH = String.fromCharCode(92);
const REGEX_SPECIAL = ".*+?^${}()|[]";
const escapeRe = (s: string) =>
  s.split("").map((ch) => (REGEX_SPECIAL.includes(ch) || ch === BACKSLASH ? BACKSLASH + ch : ch)).join("");
const nameRegex = (name: string) =>
  new RegExp(`(^|[^${LETTERS}])([${HEB_PREFIXES}]{0,2})(${escapeRe(name)})(?![${LETTERS}])`, "gi");

function anonymize(text: string, names: string[]): string {
  let out = text;
  for (const n of names) out = out.replace(nameRegex(n), (_m, pre, pfx) => `${pre}${pfx}${PLACEHOLDER}`);
  return out;
}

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
        : "הגעת למכסה היומית של הערכת תצפיות. נסי שוב מחר.";
      return json({ error: msg }, 403);
    }

    const { child_id } = await req.json();
    if (!child_id || typeof child_id !== "string") throw new Error("Missing child_id");

    // Row level security restricts all of this to the signed-in teacher's own data.
    const { data: child } = await supabase
      .from("children_identity")
      .select("first_name, last_name")
      .eq("id", child_id)
      .maybeSingle();
    if (!child) throw new Error("Child not found");

    const { data: logs, error: logsError } = await supabase
      .from("pedagogical_logs")
      .select("id, parsed_text, original_text")
      .eq("child_id", child_id)
      .is("sentiment", null)
      .in("category", READINESS_CATEGORIES)
      .order("observation_date", { ascending: true })
      .limit(BATCH_SIZE);
    if (logsError) throw logsError;
    if (!logs || logs.length === 0) return json({ rated: 0, remaining: 0 });

    const names = [child.first_name, child.last_name, [child.first_name, child.last_name].filter(Boolean).join(" ")]
      .filter((n): n is string => !!n && n.trim().length >= 2)
      .sort((a, b) => b.length - a.length);

    const items = logs.map((l, i) => `${i + 1}. ${anonymize(l.parsed_text || l.original_text, names)}`).join("\n");

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");

    const systemPrompt = `אתה עוזר לגננת לסכם תצפיות על ילד/ה בגן. שם הילד/ה הוסתר ומופיע כ-${PLACEHOLDER}.
לכל תצפית ממוספרת קבע את הטון המקצועי שלה:
- positive: הילד/ה מציג/ה יכולת, התקדמות או הצלחה מובהקת בתחום.
- neutral: תיאור עובדתי, התקדמות חלקית או תצפית שאין בה מסקנה ברורה לכאן או לכאן.
- concern: קושי, פער, נסיגה או מצב שמצריך מעקב.
הסתמך על התוכן ולא על מילים בודדות. "מתקשה" וניסוחים דומים הם concern גם בלי המילה "קושי". אל תנחש מעבר למה שכתוב.`;

    const result = await callAI(GEMINI_API_KEY, {
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: items },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "rate_observations",
            description: "Rate the tone of each numbered observation",
            parameters: {
              type: "object",
              properties: {
                ratings: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      index: { type: "integer", description: "The observation number, starting at 1" },
                      sentiment: { type: "string", enum: ["positive", "neutral", "concern"] },
                    },
                    required: ["index", "sentiment"],
                    additionalProperties: false,
                  },
                },
              },
              required: ["ratings"],
              additionalProperties: false,
            },
          },
        },
      ],
      tool_choice: { type: "function", function: { name: "rate_observations" } },
    });

    if (!result.ok) return json({ error: "שירות ה-AI אינו זמין כרגע. נסי שוב בעוד רגע." }, 503);

    const toolCall = result.data.choices?.[0]?.message?.tool_calls?.[0];
    if (!toolCall) throw new Error("No tool call in response");
    const ratings: { index: number; sentiment: string }[] = JSON.parse(toolCall.function.arguments).ratings ?? [];

    let rated = 0;
    for (const r of ratings) {
      const log = logs[Number(r.index) - 1];
      if (!log || !["positive", "neutral", "concern"].includes(r.sentiment)) continue;
      const { error } = await supabase.from("pedagogical_logs").update({ sentiment: r.sentiment }).eq("id", log.id);
      if (!error) rated++;
    }

    const { count } = await supabase
      .from("pedagogical_logs")
      .select("id", { count: "exact", head: true })
      .eq("child_id", child_id)
      .is("sentiment", null)
      .in("category", READINESS_CATEGORIES);

    return json({ rated, remaining: count ?? 0 });
  } catch (e) {
    console.error("assess-sentiment error:", e);
    const unauthorized = e instanceof Error && (e.message === "Unauthorized" || e.message === "Missing authorization");
    return json({ error: unauthorized ? "נדרשת התחברות מחדש." : "אירעה שגיאה. נסי שוב בעוד רגע." }, unauthorized ? 401 : 500);
  }
});
