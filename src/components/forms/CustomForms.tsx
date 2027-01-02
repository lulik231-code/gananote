import { maskNames } from "@/lib/mask-names";
import { friendlyUploadError, readFileBytes } from "@/lib/forms/readFile";
import { Illustration } from "@/components/Illustration";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Download, Eye, Loader2, Sparkles, Trash2, Upload } from "lucide-react";
import { findDocxSlots, fillDocxBytes, docxText } from "@/lib/forms/customDocx";
import {
  DETAIL_KEYS,
  DETAIL_LABELS,
  clearDetails,
  detailValues,
  loadDetails,
  saveDetails,
  type TeacherDetails,
} from "@/lib/forms/teacherDetails";
import { detectRatingRows, groupRatingRows, RATING_MARK } from "@/lib/forms/ratingRows";
import {
  pdfToPages,
  imageToPage,
  smallCopy,
  drawFilledPages,
  pagesToPdf,
  type PageImage,
  type PageField,
} from "@/lib/forms/customPages";
import {
  FIELD_KINDS,
  findChildName,
  findChildMatch,
  isFieldKind,
  nameVariants,
  simpleValue,
  type FormTemplate,
  type TemplateField,
  type TemplateKind,
} from "@/lib/forms/customForm";

type Child = any; // children_identity view

const BUCKET = "form-templates";
// Thrown when a word in the form equals a child's name, to show the notice instead of an error
class NameMatchStop extends Error {}

const MAX_FILE = 10 * 1024 * 1024;
const MAX_INSTRUCTION = 2000;
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
// The test site uses test copies of the functions, so the live app stays untouched while this is checked
const onPreview = typeof window !== "undefined" && window.location.hostname.startsWith("gananote-preview");
const DETECT_FUNCTION = onPreview ? "detect-form-fields-preview" : "detect-form-fields";
const FILL_FUNCTION = onPreview ? "fill-custom-form-preview" : "fill-custom-form";

const kindOfFile = (f: File): TemplateKind | null => {
  const n = f.name.toLowerCase();
  if (n.endsWith(".docx") || f.type === DOCX_TYPE) return "docx";
  if (n.endsWith(".pdf") || f.type === "application/pdf") return "pdf";
  if (/\.(png|jpe?g)$/.test(n) || f.type === "image/png" || f.type === "image/jpeg") return "image";
  return null;
};

// A full fill of a long form can take over a minute; past this the teacher gets a clear message instead of waiting on nothing
const FILL_TIMEOUT_MS = 150000;

async function invoke(name: string, body: unknown, timeout?: number) {
  const { data, error } = await supabase.functions.invoke(name, timeout ? { body, timeout } : { body });
  if (error) {
    if (error.name === "FunctionsFetchError") {
      throw new Error(
        timeout
          ? "המילוי לקח יותר מדי זמן או שהחיבור נקטע. כדאי להישאר במסך עד שהמילוי מסתיים, ולנסות שוב."
          : "החיבור נקטע. נסי שוב.",
      );
    }
    // functions.invoke hides the body of non-2xx answers, so read it when possible
    const ctx: any = (error as any).context;
    const detail = ctx?.json ? await ctx.json().catch(() => null) : null;
    throw new Error(detail?.error || error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

const CustomForms = ({ kids }: { kids: Child[] }) => {
  const { user, profile } = useAuth();
  const { maskName } = usePrivacy();
  const { toast } = useToast();

  const [templates, setTemplates] = useState<FormTemplate[]>([]);
  const [templateId, setTemplateId] = useState("");
  // Upload
  const [newName, setNewName] = useState("");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [blankConfirmed, setBlankConfirmed] = useState(false);
  // A word in the form equals a child's name: the teacher sees where, and can confirm it is an ordinary word
  const [nameNotice, setNameNotice] = useState<{ name: string; context: string } | null>(null);
  const [nameConfirmed, setNameConfirmed] = useState(false);
  const [uploading, setUploading] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  // Filling (held in memory only)
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [pages, setPages] = useState<PageImage[]>([]);
  const [childId, setChildId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [aiText, setAiText] = useState<Record<string, string>>({});
  const [instruction, setInstruction] = useState("");
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [busy, setBusy] = useState<"" | "load" | "preview" | "download">("");
  const [preview, setPreview] = useState<string[]>([]);
  const [overflow, setOverflow] = useState<string[]>([]);
  const [approved, setApproved] = useState(false);
  // Rating tables: the option marked for each row (a field id, or "" for none), and the observation it is based on
  const [ratingChoice, setRatingChoice] = useState<Record<string, string>>({});
  const [ratingBasis, setRatingBasis] = useState<Record<string, string>>({});
  const [ratingInferred, setRatingInferred] = useState<Record<string, boolean>>({});
  const docxPreview = useRef<HTMLDivElement>(null);
  // The teacher's recurring details: kept only in this browser, never sent anywhere
  const [details, setDetails] = useState<TeacherDetails>({});
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => {
    if (user) setDetails(loadDetails(user.id));
  }, [user]);

  const template = templates.find((t) => t.id === templateId);
  const child = kids.find((k) => k.id === childId);

  const loadTemplates = async () => {
    const { data, error } = await supabase
      .from("form_templates" as any)
      .select("id, name, kind, storage_path, fields, page_count, created_at")
      .order("created_at", { ascending: false });
    if (error) {
      toast({ title: "לא הצלחתי לטעון את הטפסים", description: error.message, variant: "destructive" });
      return;
    }
    setTemplates(((data as any[]) || []) as FormTemplate[]);
  };

  useEffect(() => {
    if (user) loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const resetFill = () => {
    setChildId("");
    setValues({});
    setAiText({});
    setRatingChoice({});
    setRatingBasis({});
    setRatingInferred({});
    setInstruction("");
    setQuestions([]);
    setAnswers([]);
    setPreview([]);
    setOverflow([]);
    setApproved(false);
    if (docxPreview.current) docxPreview.current.innerHTML = "";
  };

  // Nothing about a child is kept: leaving the page drops it
  useEffect(() => () => setValues({}), []);

  // ---- upload ----

  const upload = async () => {
    if (!user || !newFile) return;
    const kind = kindOfFile(newFile);
    if (!kind) {
      toast({ title: "סוג קובץ לא נתמך", description: "אפשר להעלות וורד (docx), PDF או תמונה (JPG, PNG).", variant: "destructive" });
      return;
    }
    if (newFile.size > MAX_FILE) {
      toast({ title: "הקובץ גדול מדי", description: "אפשר להעלות קובץ של עד 10MB.", variant: "destructive" });
      return;
    }
    if (kind !== "docx" && !blankConfirmed) {
      toast({ title: "צריך לאשר שהטופס ריק", description: "סמני שהטופס ריק ואין בו פרטים של ילד.", variant: "destructive" });
      return;
    }
    let storedPath = "";
    try {
      setUploading("בודקת את הטופס...");
      const bytes = await readFileBytes(newFile, kind);
      const { data: allKids } = await supabase
        .from("children_identity" as any)
        .select("first_name, last_name")
        .eq("user_id", user.id)
        .limit(1000);
      const variants = nameVariants((allKids as any[]) || []);
      const stop = (text: string) => {
        if (nameConfirmed) return; // the teacher confirmed it is an ordinary word; the server checks the field labels again
        const found = findChildMatch(text, variants);
        setNameNotice(found || { name: "", context: "" });
        throw new NameMatchStop();
      };

      let fields: TemplateField[] = [];
      let pageCount = 1;
      if (kind === "docx") {
        const bodyText = await docxText(bytes);
        if (findChildName(bodyText, variants)) stop(bodyText);
        const slots = await findDocxSlots(bytes);
        if (slots.length === 0) throw new Error("לא מצאתי בטופס מקומות לכתיבה (קווים, משבצות ריקות או טבלה).");
        setUploading("מזהה את השדות בטופס...");
        // Rating cells are known locally, so only the other places go to the server for classification
        const ratings = detectRatingRows(slots);
        const data = await invoke(DETECT_FUNCTION, {
          mode: "docx",
          // After the teacher confirmed that a word is not a name, that word is hidden before anything leaves the device
          slots: slots.filter((s) => !ratings.has(s.id)).map((s) => ({
            id: s.id,
            label: nameConfirmed ? maskNames(s.label, variants).text : s.label,
            context: nameConfirmed ? maskNames(s.context, variants).text : s.context,
          })),
        });
        const byId = new Map<string, any>((data.fields || []).map((f: any) => [f.id, f]));
        fields = slots.map((s) => {
          const f = byId.get(s.id);
          const rating = ratings.get(s.id);
          return {
            id: s.id,
            label: s.label,
            rating,
            // A cell of a rating table is marked by the teacher (or suggested), it is never free text
            kind: rating ? "teacher" : isFieldKind(f?.kind) ? f.kind : "teacher",
            hint: typeof f?.hint === "string" ? f.hint : "",
            multiline: s.multiline,
            loc: s.loc,
          };
        });
      } else {
        const pagesNow =
          kind === "pdf" ? await pdfToPages(bytes) : { pages: [await imageToPage(bytes, newFile.type)], text: "" };
        if (pagesNow.text && findChildName(pagesNow.text, variants)) stop(pagesNow.text);
        pageCount = pagesNow.pages.length;
        setUploading("מזהה את השדות בטופס...");
        const small = await Promise.all(pagesNow.pages.map((p) => smallCopy(p)));
        const data = await invoke(DETECT_FUNCTION, { mode: "image", pages: small });
        fields = (data.fields || []).map((f: any) => ({
          id: String(f.id),
          label: String(f.label || ""),
          kind: isFieldKind(f.kind) ? f.kind : "teacher",
          hint: String(f.hint || ""),
          multiline: !!f.multiline,
          page: Number(f.page),
          box: f.box,
        }));
      }

      setUploading("שומרת את הטופס...");
      const ext = kind === "docx" ? "docx" : kind === "pdf" ? "pdf" : newFile.name.toLowerCase().endsWith(".png") ? "png" : "jpg";
      const contentType = kind === "docx" ? DOCX_TYPE : kind === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : "image/jpeg";
      storedPath = `${user.id}/${crypto.randomUUID()}.${ext}`;
      const { error: upError } = await supabase.storage.from(BUCKET).upload(storedPath, newFile, { contentType, upsert: false });
      if (upError) throw new Error(upError.message);
      const name = newName.trim() || newFile.name.replace(/\.[^.]+$/, "");
      const { data: row, error: insError } = await supabase
        .from("form_templates" as any)
        .insert({ name: name.slice(0, 200), kind, storage_path: storedPath, fields, page_count: pageCount } as any)
        .select("id")
        .single();
      if (insError) throw new Error(insError.message);
      storedPath = "";
      toast({ title: "הטופס נשמר", description: `נמצאו ${fields.length} מקומות לכתיבה. אפשר לבחור ילד/ה ולמלא.` });
      setNewName("");
      setNewFile(null);
      setBlankConfirmed(false);
      if (fileInput.current) fileInput.current.value = "";
      await loadTemplates();
      await selectTemplate((row as any).id, true);
    } catch (e: any) {
      if (storedPath) await supabase.storage.from(BUCKET).remove([storedPath]);
      if (e instanceof NameMatchStop) {
        // The notice under the file field explains it; no error toast
        if (storedPath) await supabase.storage.from(BUCKET).remove([storedPath]);
        return;
      }
      console.error("Form upload error:", e);
      toast({ title: "לא הצלחתי להעלות את הטופס", description: friendlyUploadError(e), variant: "destructive" });
    } finally {
      setUploading("");
    }
  };

  const removeTemplate = async (t: FormTemplate) => {
    if (!window.confirm(`למחוק את הטופס "${t.name}"?`)) return;
    await supabase.storage.from(BUCKET).remove([t.storage_path]);
    const { error } = await supabase.from("form_templates" as any).delete().eq("id", t.id);
    if (error) {
      toast({ title: "לא הצלחתי למחוק", description: error.message, variant: "destructive" });
      return;
    }
    if (templateId === t.id) {
      setTemplateId("");
      setFileBytes(null);
      setPages([]);
      resetFill();
    }
    await loadTemplates();
  };

  // ---- filling ----

  const selectTemplate = async (id: string, fresh = false) => {
    setTemplateId(id);
    resetFill();
    setFileBytes(null);
    setPages([]);
    const t = fresh ? undefined : templates.find((x) => x.id === id);
    const row =
      t ??
      ((await supabase.from("form_templates" as any).select("*").eq("id", id).single()).data as unknown as FormTemplate);
    if (!row) return;
    setBusy("load");
    try {
      const { data, error } = await supabase.storage.from(BUCKET).download(row.storage_path);
      if (error || !data) throw new Error(error?.message || "הקובץ לא נמצא");
      const bytes = await data.arrayBuffer();
      setFileBytes(bytes);
      if (row.kind === "pdf") setPages((await pdfToPages(bytes)).pages);
      if (row.kind === "image") setPages([await imageToPage(bytes, data.type || "image/jpeg")]);
    } catch (e: any) {
      toast({ title: "לא הצלחתי לפתוח את הטופס", description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const pickChild = (id: string) => {
    resetFill();
    setChildId(id);
    const c = kids.find((k) => k.id === id);
    if (!c || !template) return;
    const next: Record<string, string> = {};
    for (const f of template.fields) {
      const v = simpleValue(f.kind, c, profile?.full_name || "");
      if (v) next[f.id] = v;
    }
    // Saved details are written here on the device, after nothing has been sent to the AI
    setValues({ ...detailValues(template.fields, details), ...next });
  };

  const setValue = (id: string, v: string) => {
    setApproved(false);
    setPreview([]);
    setValues((prev) => ({ ...prev, [id]: v }));
  };

  const ratingRows = groupRatingRows(template?.fields || []);
  const textFields = (template?.fields || []).filter((f) => !f.rating);
  const aiFields = textFields.filter((f) => f.kind === "observation");
  const canAi = aiFields.length > 0 || ratingRows.length > 0;
  // The marks that go into the form: one cell per rating row
  const ratingValues = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const id of Object.values(ratingChoice)) if (id) out[id] = RATING_MARK;
    return out;
  };
  const chooseRating = (rowId: string, fieldId: string) => {
    setApproved(false);
    setPreview([]);
    setRatingChoice((prev) => ({ ...prev, [rowId]: fieldId }));
    setRatingBasis((prev) => ({ ...prev, [rowId]: "" }));
    setRatingInferred((prev) => ({ ...prev, [rowId]: false }));
  };

  const fillWithAI = async (mode: "check" | "answers" | "skip" = "check") => {
    if (!template || !child || !canAi) return;
    setAiBusy(true);
    try {
      const body: Record<string, unknown> = {
        child_id: child.id,
        form_name: template.name,
        instruction: instruction.trim(),
        fields: aiFields.map((f) => ({ id: f.id, label: f.label, hint: f.hint || "", multiline: f.multiline })),
        rating_rows: ratingRows.map((r) => ({ id: r.id, criterion: r.criterion, options: r.options.map((o) => o.name) })),
      };
      if (mode === "check") body.check = true;
      if (mode === "answers") body.answers = questions.map((q, i) => ({ question: q, answer: (answers[i] || "").trim() }));
      const data = await invoke(FILL_FUNCTION, body, FILL_TIMEOUT_MS);
      if (Array.isArray(data?.questions) && data.questions.length > 0) {
        setQuestions(data.questions);
        setAnswers(data.questions.map(() => ""));
        toast({ title: "חסרים כמה פרטים", description: "אפשר להשלים אותם למטה, ואז למלא." });
        return;
      }
      const withName = (t: string) => t.split("{{CHILD_NAME}}").join(child.first_name || "");
      const written: Record<string, string> = {};
      for (const f of aiFields) {
        const t = withName(String(data.values?.[f.id] || ""));
        if (t.trim()) written[f.id] = t;
      }
      setAiText(written);
      setValues((prev) => ({ ...prev, ...written }));
      // Suggested marks: only for rows where the observations support one, each with its basis
      const choice: Record<string, string> = {};
      const basis: Record<string, string> = {};
      const inferred: Record<string, boolean> = {};
      for (const r of ratingRows) {
        const sug = data.ratings?.[r.id];
        const opt = sug && r.options.find((o) => o.name === sug.choice);
        if (opt) {
          choice[r.id] = opt.fieldId;
          basis[r.id] = String(sug.basis || "");
          inferred[r.id] = sug.inferred === true;
        }
      }
      setRatingChoice(choice);
      setRatingBasis(basis);
      setRatingInferred(inferred);
      setQuestions([]);
      setAnswers([]);
      setApproved(false);
      setPreview([]);
      toast({ title: "הטיוטה מוכנה", description: "יש לעבור על כל שדה ולערוך לפי הצורך לפני ההורדה." });
    } catch (e: any) {
      toast({ title: "שגיאה במילוי", description: e.message, variant: "destructive" });
    } finally {
      setAiBusy(false);
    }
  };

  const pageFields = (): PageField[] =>
    (template?.fields || [])
      .filter((f) => typeof f.page === "number" && Array.isArray(f.box))
      .map((f) => ({ id: f.id, page: f.page!, box: f.box!, label: f.label, multiline: f.multiline }));

  const buildDocx = async () => {
    if (!fileBytes || !template) throw new Error("הטופס עוד לא נטען");
    const slots = template.fields.filter((f) => f.loc).map((f) => ({ id: f.id, loc: f.loc! }));
    return fillDocxBytes(fileBytes, slots, { ...values, ...ratingValues() });
  };

  const showPreview = async () => {
    if (!template) return;
    setBusy("preview");
    try {
      if (template.kind === "docx") {
        const bytes = await buildDocx();
        const { renderAsync } = await import("docx-preview");
        if (docxPreview.current) {
          docxPreview.current.innerHTML = "";
          await renderAsync(new Blob([bytes as BlobPart]), docxPreview.current, undefined, { inWrapper: false });
        }
        setPreview(["docx"]);
      } else {
        const drawn = await drawFilledPages(pages, pageFields(), values);
        setOverflow(drawn.overflow);
        setPreview(drawn.pages.map((c) => c.toDataURL("image/jpeg", 0.85)));
      }
    } catch (e: any) {
      toast({ title: "שגיאה בתצוגה", description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const download = async () => {
    if (!template) return;
    setBusy("download");
    try {
      const base = `${template.name} ${child?.first_name || ""} ${child?.last_name || ""}`.replace(/\s+/g, " ").trim();
      let blob: Blob;
      let ext: string;
      if (template.kind === "docx") {
        blob = new Blob([(await buildDocx()) as BlobPart], { type: DOCX_TYPE });
        ext = "docx";
      } else {
        const drawn = await drawFilledPages(pages, pageFields(), values);
        blob = new Blob([(await pagesToPdf(drawn.pages)) as BlobPart], { type: "application/pdf" });
        ext = "pdf";
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${base}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e: any) {
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  const fileKind = newFile ? kindOfFile(newFile) : null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">הפרטים שלי לטפסים</CardTitle>
            <Button variant="outline" size="sm" onClick={() => setDetailsOpen((o) => !o)}>
              {detailsOpen ? "סגירה" : Object.keys(details).length ? "עריכה" : "הוספה"}
            </Button>
          </div>
        </CardHeader>
        {detailsOpen && (
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              טלפון, כתובת הגן ועוד פרטים שחוזרים בטפסים. הם נשמרים רק במכשיר הזה, בדפדפן. הם לא עולים לשרת ולא נשלחים ל־AI,
              ונכנסים לטופס אצלך במכשיר. במכשיר אחר או אחרי ניקוי הדפדפן צריך למלא אותם שוב. אל תכתבי כאן פרטים של ילדים.
            </p>
            {DETAIL_KEYS.map((k) => (
              <div key={k} className="space-y-1">
                <Label htmlFor={`my-detail-${k}`}>{DETAIL_LABELS[k]}</Label>
                <Input
                  id={`my-detail-${k}`}
                  value={details[k] || ""}
                  maxLength={120}
                  onChange={(e) => setDetails((prev) => ({ ...prev, [k]: e.target.value }))}
                />
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  if (!user) return;
                  saveDetails(user.id, details);
                  setDetailsOpen(false);
                  toast({ title: "הפרטים נשמרו במכשיר הזה" });
                }}
              >
                שמירה במכשיר
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  if (!user) return;
                  clearDetails(user.id);
                  setDetails({});
                  toast({ title: "הפרטים נמחקו מהמכשיר" });
                }}
              >
                מחיקת הפרטים
              </Button>
            </div>
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">העלאת טופס משלך</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            אפשר להעלות טופס ריק בוורד, ב-PDF או כתמונה סרוקה. האפליקציה מזהה כל קו ריק, משבצת ריקה בטבלה ותיבה לכתיבה,
            וממלאת אותם בכל פעם שתבחרי ילד/ה. הטופס נשמר רק אצלך.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="custom-form-name">שם הטופס</Label>
              <Input id="custom-form-name" value={newName} maxLength={200} onChange={(e) => setNewName(e.target.value)} placeholder="למשל: טופס מעבר לכיתה א'" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="custom-form-file">קובץ</Label>
              <Input
                id="custom-form-file"
                ref={fileInput}
                type="file"
                accept=".docx,.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                onChange={(e) => {
                  setNewFile(e.target.files?.[0] || null);
                  setBlankConfirmed(false);
                  setNameNotice(null);
                  setNameConfirmed(false);
                }}
              />
            </div>
          </div>
          {newFile && fileKind !== "docx" && (
            <div className="flex items-start gap-3">
              <Checkbox id="custom-form-blank" checked={blankConfirmed} onCheckedChange={(c) => setBlankConfirmed(c === true)} className="mt-1" />
              <Label htmlFor="custom-form-blank" className="text-sm font-normal leading-6">
                הטופס ריק, ואין בו שם או פרטים של ילד. כדי לזהות את השדות, תמונת הטופס נשלחת לשירות הבינה המלאכותית.
              </Label>
            </div>
          )}
          {nameNotice && (
            <div role="alert" className="space-y-2 rounded-lg border border-gold bg-accent/40 p-3 text-sm">
              <p className="font-medium">בטופס נמצאה מילה שזהה לשם של ילד/ה בגן.</p>
              {nameNotice.name && (
                <p>
                  המילה: "{nameNotice.name}". הקטע: "{nameNotice.context}".
                </p>
              )}
              <p>אם זה שם של ילד/ה, יש להסיר אותו מהטופס ולהעלות מחדש. אם זו מילה רגילה והטופס ריק, אפשר לאשר.</p>
              <div className="flex items-start gap-3">
                <Checkbox id="custom-form-name-ok" checked={nameConfirmed} onCheckedChange={(c) => setNameConfirmed(c === true)} className="mt-1" />
                <Label htmlFor="custom-form-name-ok" className="text-sm font-normal leading-6">
                  זו מילה רגילה ולא שם של ילד/ה, והטופס ריק. אחרי האישור, ללחוץ שוב על העלאה.
                </Label>
              </div>
            </div>
          )}
          <Button onClick={upload} disabled={!newFile || !!uploading} className="gap-2">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {uploading || "העלאה וזיהוי השדות"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">הטפסים שלי</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {templates.length === 0 && (
            <div className="text-center">
              <Illustration name="my-forms" className="mx-auto h-32 w-auto" />
              <p className="text-sm text-muted-foreground">עדיין לא העלית טפסים.</p>
            </div>
          )}
          {templates.map((t) => (
            <div key={t.id} className={`flex items-center justify-between gap-2 rounded-lg border p-2 ${t.id === templateId ? "border-foreground" : ""}`}>
              <button type="button" className="flex-1 text-right text-sm" onClick={() => selectTemplate(t.id)}>
                <span className="font-medium">{t.name}</span>
                <span className="mr-2 text-xs text-muted-foreground">
                  {t.kind === "docx" ? "וורד" : t.kind === "pdf" ? "PDF" : "תמונה"} · {t.fields.length} שדות
                </span>
              </button>
              <Button variant="ghost" size="icon" aria-label={`מחיקת ${t.name}`} onClick={() => removeTemplate(t)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {template && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">מילוי: {template.name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {busy === "load" && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> פותחת את הטופס...
              </p>
            )}
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label>ילד/ה</Label>
                <Select value={childId} onValueChange={pickChild}>
                  <SelectTrigger className="w-60">
                    <SelectValue placeholder="בחרי ילד/ה" />
                  </SelectTrigger>
                  <SelectContent>
                    {kids.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {maskName(c.first_name, c.last_name)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {canAi && (
                <Button onClick={() => fillWithAI("check")} disabled={!childId || aiBusy} className="gap-2">
                  {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {aiBusy ? "ממלא..." : "מילוי טיוטה מהתצפיות"}
                </Button>
              )}
            </div>
            {childId && canAi && (
              <div className="space-y-1">
                <Label htmlFor="custom-form-instruction">הנחיה למילוי (לא חובה)</Label>
                <Textarea
                  id="custom-form-instruction"
                  rows={3}
                  maxLength={MAX_INSTRUCTION}
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                  placeholder="למשל: להבליט את ההתקדמות בשפה, ולהדגיש את הקושי במעברים."
                />
              </div>
            )}
            {aiBusy && (
              <p className="flex items-center gap-2 rounded-lg border border-foreground/20 p-3 text-sm" role="status">
                <Loader2 className="h-4 w-4 animate-spin" />
                ממלאת את הטופס מהתצפיות. בטופס ארוך זה יכול לקחת עד דקה או שתיים, כדאי להישאר במסך עד שמופיעה הודעה.
              </p>
            )}
            {questions.length > 0 && (
              <div className="space-y-3 rounded-lg border border-warning/50 bg-warning/5 p-3">
                <p className="text-sm font-medium">כדי למלא את הטופס טוב, חסרים לי כמה פרטים:</p>
                {questions.map((q, i) => (
                  <div key={i} className="space-y-1">
                    <Label htmlFor={`custom-q-${i}`}>{q.split("{{CHILD_NAME}}").join(child?.first_name || "")}</Label>
                    <Textarea
                      id={`custom-q-${i}`}
                      rows={2}
                      maxLength={1000}
                      value={answers[i] || ""}
                      onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
                    />
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => fillWithAI("answers")} disabled={aiBusy} className="gap-2">
                    {aiBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    מילוי עם ההשלמות
                  </Button>
                  <Button variant="outline" onClick={() => fillWithAI("skip")} disabled={aiBusy}>
                    מילוי בלי להשלים
                  </Button>
                </div>
              </div>
            )}

            {childId && (
              <div className="space-y-3">
                {ratingRows.length > 0 && (
                  <div className="space-y-3 rounded-lg border border-foreground/20 p-3">
                    <p className="text-sm font-medium">טבלאות דירוג</p>
                    <p className="text-xs text-muted-foreground">
                      ההצעות מבוססות על התצפיות בלבד. שורה בלי התנהגות רלוונטית בתיעוד נשארת ריקה. הסקה מסומנת בנפרד, ואפשר לשנות כל בחירה או לנקות אותה.
                    </p>
                    {ratingRows.map((r) => {
                      const chosen = ratingChoice[r.id] || "";
                      const basis = ratingBasis[r.id];
                      return (
                        <div key={r.id} className="space-y-1 border-t pt-2 first:border-t-0 first:pt-0" role="radiogroup" aria-label={r.criterion}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm">{r.criterion}</span>
                            {basis && (
                              <Badge variant="secondary">
                                {ratingInferred[r.id] ? "הסקה מהתנהגות קרובה, ממתינה לאישור" : "הצעה לפי תיעוד, ממתינה לאישור"}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                            {r.options.map((o) => (
                              <label key={o.fieldId} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                                <input
                                  type="radio"
                                  name={`rating-${r.id}`}
                                  checked={chosen === o.fieldId}
                                  onChange={() => chooseRating(r.id, o.fieldId)}
                                  className="h-5 w-5 accent-foreground"
                                />
                                {o.name}
                              </label>
                            ))}
                            {chosen && (
                              <Button variant="ghost" size="sm" onClick={() => chooseRating(r.id, "")}>
                                ניקוי
                              </Button>
                            )}
                          </div>
                          {basis && (
                            <p className="text-xs text-muted-foreground">
                              {ratingInferred[r.id] ? "ההסקה נשענת על" : "הבסיס"}: {basis}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {textFields.map((f) => {
                  const v = values[f.id] || "";
                  const fromAi = aiText[f.id] !== undefined && aiText[f.id] === v;
                  return (
                    <div key={f.id} className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Label htmlFor={`custom-f-${f.id}`}>{f.label || "(בלי כותרת)"}</Label>
                        <Badge variant="outline" className="text-xs">{FIELD_KINDS[f.kind]}</Badge>
                        {fromAi && <Badge variant="secondary">מבוסס תיעוד, ממתין לבדיקה</Badge>}
                        {overflow.includes(f.id) && (
                          <Badge variant="outline" className="border-warning text-foreground">ארוך מדי למקום בטופס</Badge>
                        )}
                      </div>
                      {f.multiline || f.kind === "observation" ? (
                        <Textarea id={`custom-f-${f.id}`} rows={3} value={v} onChange={(e) => setValue(f.id, e.target.value)} />
                      ) : (
                        <Input id={`custom-f-${f.id}`} value={v} onChange={(e) => setValue(f.id, e.target.value)} />
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {childId && (
              <div className="space-y-3">
                <Button variant="outline" onClick={showPreview} disabled={!!busy || !fileBytes} className="gap-2">
                  {busy === "preview" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
                  תצוגה של הטופס הממולא
                </Button>
                {overflow.length > 0 && (
                  <p className="text-sm text-warning">
                    בחלק מהשדות הטקסט ארוך מהמקום בטופס, והאותיות יצאו קטנות מאוד. כדאי לקצר את השדות שמסומנים.
                  </p>
                )}
                {template.kind !== "docx" &&
                  preview.map((src, i) => <img key={i} src={src} alt={`עמוד ${i + 1} של הטופס הממולא`} className="w-full rounded border" />)}
                <div
                  ref={docxPreview}
                  className={template.kind === "docx" && preview.length ? "max-h-[70vh] overflow-auto rounded border bg-white" : "hidden"}
                />
                <div className="flex items-start gap-3 rounded-lg border border-foreground/20 p-3">
                  <Checkbox id="custom-approve" checked={approved} onCheckedChange={(c) => setApproved(c === true)} className="mt-1 h-5 w-5" />
                  <Label htmlFor="custom-approve" className="text-sm font-normal leading-6">
                    עברתי על כל השדות, ערכתי לפי הצורך, ואני מאשרת את המסמך להורדה.
                  </Label>
                </div>
                <Button onClick={download} disabled={!!busy || !approved || !fileBytes} className="gap-2">
                  {busy === "download" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {template.kind === "docx" ? "הורדה כקובץ וורד" : "הורדה כ-PDF"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  הפרטים של הילד/ה לא נשמרים באפליקציה. הם נמחקים כשיוצאים מהדף או בוחרים ילד/ה אחר/ת.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default CustomForms;
