import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClipboardList, Download, Loader2, Sparkles, Eraser, ShieldCheck } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { fillReferralDocx, emptyReferralValues, type ReferralValues } from "@/lib/forms/referralForm";

type Child = any; // children_identity view

const TEMPLATE_URL = "/forms/referral-questionnaire.docx";
// The test site uses a test copy of the function, so the live one stays untouched while a change is checked
const FILL_FUNCTION =
  (import.meta.env.VITE_FORM_FILL_FUNCTION as string | undefined) ||
  (typeof window !== "undefined" && window.location.hostname.startsWith("gananote-preview")
    ? "fill-referral-form-preview"
    : "fill-referral-form");
const MAX_INSTRUCTION = 2000;

const SECTIONS: { key: keyof ReferralValues; label: string; rows: number }[] = [
  { key: "reason", label: "סיבת ההפניה", rows: 4 },
  { key: "shortDescription", label: "תיאור קצר של התלמיד/ה", rows: 4 },
  { key: "cognitive", label: "תחום קוגניטיבי ושפתי", rows: 4 },
  { key: "social", label: "תחום חברתי", rows: 4 },
  { key: "emotional", label: "תחום התנהגותי ורגשי", rows: 4 },
  { key: "independence", label: "עצמאות בחיי היום-יום", rows: 3 },
  { key: "motor", label: "תחום מוטורי", rows: 3 },
  { key: "help", label: "דרכי סיוע שנוסו", rows: 3 },
  { key: "summary", label: "סיכום והמלצות", rows: 4 },
];

const formatDate = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;

const Forms = () => {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const { maskName } = usePrivacy();
  const [children, setChildren] = useState<Child[]>([]);
  const [childId, setChildId] = useState("");
  const [values, setValues] = useState<ReferralValues>(emptyReferralValues);
  const [aiBusy, setAiBusy] = useState(false);
  const [busy, setBusy] = useState<"" | "word" | "pdf">("");
  const [aiFilled, setAiFilled] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("school_years")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .single()
      .then(({ data }) => {
        if (!data) return;
        supabase
          .from("children_identity" as any)
          .select("*")
          .eq("user_id", user.id)
          .eq("school_year_id", data.id)
          .order("first_name")
          .then(({ data: kids }: any) => kids && setChildren(kids));
      });
  }, [user]);

  const set = (key: keyof ReferralValues, v: string) => setValues((prev) => ({ ...prev, [key]: v }) as ReferralValues);

  const clearAll = () => {
    setValues(emptyReferralValues);
    setChildId("");
    setAiFilled(false);
    setInstruction("");
    setQuestions([]);
    setAnswers([]);
  };

  // Nothing is kept: leaving the page drops everything held in memory
  useEffect(() => () => setValues(emptyReferralValues), []);

  const firstNameOf = (id: string) => children.find((x) => x.id === id)?.first_name || "";

  const withName = (text: string) => text.split("{{CHILD_NAME}}").join(firstNameOf(childId));

  const pickChild = (id: string) => {
    setChildId(id);
    setAiFilled(false);
    setInstruction("");
    setQuestions([]);
    setAnswers([]);
    const c = children.find((x) => x.id === id);
    if (!c) return;
    const today = formatDate(new Date());
    setValues({
      ...emptyReferralValues,
      firstName: c.first_name || "",
      lastName: c.last_name || "",
      birthDate: c.birth_date ? formatDate(new Date(c.birth_date)) : "",
      gender: c.gender === "boy" || c.gender === "girl" ? c.gender : "",
      referrer: profile?.full_name || "",
      teacherName: profile?.full_name || "",
      referralDate: today,
      fillDate: today,
    });
  };

  // First press: the server checks whether it has what it needs and may come back with questions.
  // Second press (after the questions): it writes the draft with the teacher's answers.
  const fillWithAI = async (mode: "check" | "answers" | "skip" = "check") => {
    if (!childId) return;
    setAiBusy(true);
    try {
      const body: Record<string, unknown> = { child_id: childId, instruction: instruction.trim() };
      if (mode === "check") body.check = true;
      if (mode === "answers") body.answers = questions.map((q, i) => ({ question: q, answer: (answers[i] || "").trim() }));
      const { data, error } = await supabase.functions.invoke(FILL_FUNCTION, { body });
      if (error) {
        // functions.invoke hides the body of non-2xx answers, so read it when possible
        const ctx: any = (error as any).context;
        const detail = ctx?.json ? await ctx.json().catch(() => null) : null;
        throw new Error(detail?.error || error.message);
      }
      if (data?.error) throw new Error(data.error);
      if (Array.isArray(data?.questions) && data.questions.length > 0) {
        setQuestions(data.questions as string[]);
        setAnswers((data.questions as string[]).map(() => ""));
        toast({ title: "חסרים כמה פרטים", description: "אפשר להשלים אותם למטה, ואז למלא את הטיוטה." });
        return;
      }
      const sections = data.sections as Record<string, string>;
      setValues((prev) => {
        const next = { ...prev } as any;
        for (const s of SECTIONS) {
          const text = withName(sections[s.key] || "");
          if (text.trim()) next[s.key] = text;
        }
        return next as ReferralValues;
      });
      setQuestions([]);
      setAnswers([]);
      setAiFilled(true);
      toast({ title: "הטיוטה מוכנה", description: "יש לעבור על כל סעיף ולערוך לפי הצורך לפני ההורדה." });
    } catch (e: any) {
      toast({ title: "שגיאה במילוי", description: e.message, variant: "destructive" });
    } finally {
      setAiBusy(false);
    }
  };

  const buildDocx = async () => {
    const resp = await fetch(TEMPLATE_URL);
    if (!resp.ok) throw new Error("תבנית הטופס לא נמצאה");
    return fillReferralDocx(await resp.arrayBuffer(), values);
  };

  const fileBase = () => `שאלון הפניה ${values.firstName} ${values.lastName}`.trim();

  const downloadWord = async () => {
    setBusy("word");
    try {
      const blob = await buildDocx();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileBase()}.docx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e: any) {
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  // PDF: the filled Word file is rendered in the page and printed, so the teacher saves it as PDF from the print dialog
  const downloadPdf = async () => {
    setBusy("pdf");
    let root: HTMLDivElement | null = null;
    try {
      const blob = await buildDocx();
      const { renderAsync } = await import("docx-preview");
      root = document.createElement("div");
      root.id = "form-print-root";
      document.body.appendChild(root);
      await renderAsync(blob, root, undefined, { className: "docx", inWrapper: false, ignoreWidth: false });
      const previousTitle = document.title;
      document.title = fileBase();
      document.body.classList.add("printing-form");
      const cleanup = () => {
        document.body.classList.remove("printing-form");
        document.title = previousTitle;
        root?.remove();
        window.removeEventListener("afterprint", cleanup);
      };
      window.addEventListener("afterprint", cleanup);
      setTimeout(() => window.print(), 300);
    } catch (e: any) {
      root?.remove();
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  return (
    <AppLayout>
      <div className="md:mr-56 space-y-6 max-w-3xl">
        <div className="flex items-center gap-3">
          <ClipboardList className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-heading font-bold">טפסים</h1>
        </div>

        <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <ShieldCheck className="h-4 w-4 mt-0.5 text-primary shrink-0" />
          <p>
            הטופס לא נשמר באפליקציה. הפרטים נמצאים רק על המסך עד להורדה, והם נמחקים ברגע שיוצאים מהדף או לוחצים על
            "ניקוי". שם הילד/ה לא נשלח לשירות הבינה המלאכותית, גם כשהוא מופיע בהנחיה או בהשלמות שלך.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">שאלון הפניה לוועדת זכאות ואפיון (משרד החינוך)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-3 items-end">
              <div className="space-y-1">
                <Label>ילד/ה</Label>
                <Select value={childId} onValueChange={pickChild}>
                  <SelectTrigger className="w-60">
                    <SelectValue placeholder="בחרי ילד/ה" />
                  </SelectTrigger>
                  <SelectContent>
                    {children.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {maskName(c.first_name, c.last_name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={() => fillWithAI("check")} disabled={!childId || aiBusy} className="gap-2">
                {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {aiBusy ? "ממלא..." : "מילוי טיוטה מהתצפיות"}
              </Button>
              <Button variant="outline" onClick={clearAll} className="gap-2">
                <Eraser className="h-4 w-4" />
                ניקוי
              </Button>
            </div>
            {childId && (
              <div className="space-y-1">
                <Label htmlFor="form-instruction">הנחיה למילוי (לא חובה)</Label>
                <Textarea
                  id="form-instruction"
                  rows={3}
                  maxLength={MAX_INSTRUCTION}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="למשל: הטופס להערכת בשלות לכיתה א'. להבליט את ההתקדמות בשפה ובקשב, ולהדגיש את הקושי בוויסות רגשי במעברים."
                />
                <p className="text-xs text-muted-foreground">
                  כתבי מה להבליט ועל מה לשים דגש, ולאיזו מטרה הטופס. אם יחסרו פרטים, אשאל אותך לפני המילוי. בסעיפים כמו
                  עצמאות, הופעה חיצונית וביקור סדיר, אם לא תועד קושי, הטיוטה תתאר התפתחות תקינה.
                </p>
              </div>
            )}
            {questions.length > 0 && (
              <div className="space-y-3 rounded-lg border border-warning/50 bg-warning/5 p-3">
                <p className="text-sm font-medium">כדי למלא את הטופס טוב, חסרים לי כמה פרטים:</p>
                {questions.map((q, i) => (
                  <div key={i} className="space-y-1">
                    <Label htmlFor={`form-q-${i}`}>{withName(q)}</Label>
                    <Textarea
                      id={`form-q-${i}`}
                      rows={2}
                      maxLength={1000}
                      value={answers[i] || ""}
                      onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
                    />
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => fillWithAI("answers")} disabled={aiBusy} className="gap-2">
                    {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    מילוי עם ההשלמות
                  </Button>
                  <Button variant="outline" onClick={() => fillWithAI("skip")} disabled={aiBusy}>
                    מילוי בלי להשלים
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">אם תשאירי שאלה ריקה, לא ימציאו פרטים: הסעיף ייכתב לפי התצפיות בלבד.</p>
              </div>
            )}
            {aiFilled && (
              <p className="text-sm text-warning">
                זו טיוטה שנכתבה על סמך התצפיות בלבד. יש לקרוא כל סעיף, לתקן ולהשלים לפני שהטופס יוצא מהאפליקציה.
              </p>
            )}
          </CardContent>
        </Card>

        {childId && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">פרטים</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    ["firstName", "שם פרטי"],
                    ["lastName", "שם משפחה"],
                    ["birthDate", "תאריך לידה"],
                    ["referrer", "הגורם המפנה"],
                    ["referralDate", "תאריך ההפניה"],
                    ["kindergartenName", "שם הגן"],
                    ["kindergartenAddress", "כתובת הגן"],
                    ["teacherName", "שם ממלאת השאלון"],
                    ["fillDate", "תאריך מילוי"],
                    ["contact", "דוא״ל או טלפון ליצירת קשר"],
                  ] as [keyof ReferralValues, string][]
                ).map(([k, label]) => (
                  <div key={k} className="space-y-1">
                    <Label>{label}</Label>
                    <Input value={values[k] as string} onChange={(e) => set(k, e.target.value)} />
                  </div>
                ))}
                <div className="space-y-1">
                  <Label>מין</Label>
                  <Select value={values.gender} onValueChange={(v) => set("gender", v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="בחרי" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="boy">זכר</SelectItem>
                      <SelectItem value="girl">נקבה</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <p className="sm:col-span-2 text-xs text-muted-foreground">
                  שאר הפרטים (תעודת זהות, הורים, כתובת, טיפולים, סימוני משבצות) נשארים ריקים בטופס, והגננת ממלאת אותם
                  בוורד אחרי ההורדה.
                </p>
              </CardContent>
            </Card>

            {SECTIONS.map((s) => (
              <Card key={s.key}>
                <CardContent className="pt-4 space-y-1">
                  <Label>{s.label}</Label>
                  {aiFilled && (s.key === "independence" || s.key === "shortDescription") && (
                    <p className="text-xs text-muted-foreground">
                      אם לא תועד קושי, הנוסח כאן מתאר התפתחות תקינה ואינו מבוסס על תיעוד. יש לאמת לפני ההורדה.
                    </p>
                  )}
                  <Textarea rows={s.rows} value={values[s.key] as string} onChange={(e) => set(s.key, e.target.value)} />
                </CardContent>
              </Card>
            ))}

            <div className="flex flex-wrap gap-3">
              <Button onClick={downloadWord} disabled={!!busy} className="gap-2">
                {busy === "word" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                הורדה כקובץ וורד
              </Button>
              <Button variant="outline" onClick={downloadPdf} disabled={!!busy} className="gap-2">
                {busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                הורדה כ-PDF
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              ב-PDF ייפתח חלון הדפסה, ושם בוחרים "שמירה כ-PDF".
            </p>
          </>
        )}
      </div>
    </AppLayout>
  );
};

export default Forms;
