import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Send, Loader2, Trash2, PenLine, Save, Mic, MicOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { categoryLabels, categoryColors } from "@/lib/categories";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import { maskNames, nameVariants } from "@/lib/mask-names";
import { groupRowText } from "@/lib/group-observation";
import { useIsArchiveYear } from "@/hooks/use-archive";
import { ArchiveNotice } from "@/components/ArchiveNotice";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Illustration } from "@/components/Illustration";
import { anonymizeText, deanonymizeText } from "@/lib/pii-anonymizer";
import type { Tables } from "@/integrations/supabase/types";

type Child = any; // children_identity view
type Observation = any; // pedagogical_logs
type SchoolYear = Tables<"school_years">;

const VALID_SENTIMENTS = ["positive", "neutral", "concern"];
const TONE_LABELS: Record<string, string> = { positive: "חיובי", neutral: "ניטרלי", concern: "מעורר דאגה" };
const NO_TONE = "none";

const Observations = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [text, setText] = useState("");
  const { maskName } = usePrivacy();
  const [classifying, setClassifying] = useState(false);

  const [children, setChildren] = useState<Child[]>([]);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [activeYear, setActiveYear] = useState<SchoolYear | null>(null);
  const [selectedChild, setSelectedChild] = useState<string>("all");
  const [pendingResult, setPendingResult] = useState<{
    child_name: string | null;
    category: string;
    parsed_text: string;
    sentiment?: string | null;
    matched_child_id: string | null;
  } | null>(null);
  const [disambiguationCandidates, setDisambiguationCandidates] = useState<Child[]>([]);
  // New observation form: the child and the area can be chosen up front, and saving does not need AI
  const [newChild, setNewChild] = useState("");
  const [manualCategory, setManualCategory] = useState("");
  const [tone, setTone] = useState<string>(NO_TONE);
  const [saving, setSaving] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [groupMode, setGroupMode] = useState(false);
  const [groupIds, setGroupIds] = useState<string[]>([]);

  const isArchive = useIsArchiveYear(activeYear?.id);
  // A child chosen for the observation: one child, or at least one child in group mode
  const hasChild = groupMode ? groupIds.length > 0 : !!newChild;

  // Voice input: the browser turns speech into text, so names are hidden from the text afterwards
  // and the teacher is asked not to say them. Recording is available only once a child is chosen.
  const variants = useMemo(() => nameVariants(children), [children]);
  const onSpeech = useCallback((t: string) => setLiveTranscript(t), []);
  const { isListening, isSupported, toggle: toggleRecording } = useSpeechRecognition({ lang: "he-IL", onResult: onSpeech });

  useEffect(() => {
    if (!isListening && liveTranscript) {
      const { text: safe, masked } = maskNames(liveTranscript, variants);
      setText((prev) => (prev ? prev + " " : "") + safe);
      setLiveTranscript("");
      if (masked) {
        toast({
          title: "הסתרנו שם בהקלטה",
          description: "זיהינו שם של ילד/ה בטקסט והסתרנו אותו. כדאי לא להזכיר שמות בהקלטה.",
        });
      }
    }
  }, [isListening, liveTranscript]);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("school_years")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .single()
      .then(({ data }) => {
        if (data) setActiveYear(data);
      });
  }, [user]);

  useEffect(() => {
    if (!user || !activeYear) return;
    supabase
      .from("children_identity" as any)
      .select("*")
      .eq("user_id", user.id)
      .eq("school_year_id", activeYear.id)
      .order("first_name")
      .then(({ data }: any) => {
        if (data) setChildren(data);
      });
  }, [user, activeYear]);

  const fetchObservations = async () => {
    if (!user) return;
    let query = supabase
      .from("pedagogical_logs" as any)
      .select("*, children_identity(first_name, last_name)")
      .eq("user_id", user.id)
      .order("observation_date", { ascending: false })
      .limit(50) as any;
    // A child row belongs to one school year, so limiting to this year's children keeps years apart.
    if (selectedChild !== "all") query = query.eq("child_id", selectedChild);
    else query = query.in("child_id", children.map((c) => c.id));
    if (selectedChild === "all" && children.length === 0) {
      setObservations([]);
      return;
    }
    const { data } = await query;
    if (data) setObservations(data as any);
  };

  useEffect(() => {
    fetchObservations();
  }, [user, selectedChild, children]);

  const classifyText = async () => {
    if (!text.trim() || classifying) return;
    setClassifying(true);
    setPendingResult(null);

    try {
      // Full names are sent so the AI can tell apart children with the same first name
      const childrenFullNames = children.map((c) => (c.last_name ? `${c.first_name} ${c.last_name}` : c.first_name));

      const { data, error } = await supabase.functions.invoke("classify-observation", {
        body: { text: text.trim(), children_names: childrenFullNames },
      });

      if (error) throw error;
      if (data.error) throw new Error(data.error);

      let matched_child_id: string | null = null;
      setDisambiguationCandidates([]);

      if (data.child_name) {
        const name = data.child_name.trim();

        const exactFull = children.find((c) => {
          const full = c.last_name ? `${c.first_name} ${c.last_name}` : c.first_name;
          return full === name;
        });
        if (exactFull) {
          matched_child_id = exactFull.id;
        } else {
          const initialMatch = name.match(/^(.+)\s+([א-תA-Za-z])\.?$/);
          if (initialMatch) {
            const [, first, initial] = initialMatch;
            const candidates = children.filter((c) => c.first_name === first && c.last_name?.startsWith(initial));
            if (candidates.length === 1) matched_child_id = candidates[0].id;
          }

          if (!matched_child_id) {
            const firstNameCandidates = children.filter(
              (c) => c.first_name === name || name.includes(c.first_name) || c.first_name.includes(name)
            );
            if (firstNameCandidates.length === 1) {
              matched_child_id = firstNameCandidates[0].id;
            } else if (firstNameCandidates.length > 1) {
              setDisambiguationCandidates(firstNameCandidates);
            }
          }
        }
      }

      setPendingResult({ ...data, matched_child_id: matched_child_id || newChild || null });
      setTone(VALID_SENTIMENTS.includes(data.sentiment) ? data.sentiment : NO_TONE);
    } catch (e: any) {
      console.error("Classify error:", e);
      toast({ title: "לא הצלחנו לנסח את התצפית", description: "אפשר לנסות שוב, או לשמור אותה כפי שהיא בלי ניסוח.", variant: "destructive" });
    } finally {
      setClassifying(false);
    }
  };

  const saveObservation = async () => {
    if (!pendingResult || !user) return;
    const childId = pendingResult.matched_child_id;
    if (!childId) {
      toast({ title: "לא נבחר ילד/ה", description: "יש לבחור ילד/ה לפני שמירה", variant: "destructive" });
      return;
    }

    const matchedChild = children.find((c) => c.id === childId);
    const anonymizedOriginal = matchedChild ? anonymizeText(text.trim(), matchedChild.first_name, matchedChild.last_name) : text.trim();
    const anonymizedParsed =
      matchedChild && pendingResult.parsed_text
        ? anonymizeText(pendingResult.parsed_text, matchedChild.first_name, matchedChild.last_name)
        : pendingResult.parsed_text;

    const row: Record<string, any> = {
      user_id: user.id,
      child_id: childId,
      category: pendingResult.category as any,
      original_text: anonymizedOriginal,
      parsed_text: anonymizedParsed,
    };
    // The sentiment column exists only after the migration is applied; send it only when the AI returned one
    if (VALID_SENTIMENTS.includes(tone)) row.sentiment = tone;

    const { error } = await supabase.from("pedagogical_logs" as any).insert(row);

    if (error) {
      console.error("Save observation error:", error);
      toast({ title: "התצפית לא נשמרה", description: "נסי שוב בעוד רגע. הטקסט שכתבת נשאר במקומו.", variant: "destructive" });
    } else {
      toast({ title: "נשמר", description: "התצפית נשמרה בהצלחה" });
      setText("");
      setPendingResult(null);
      setTone(NO_TONE);
      fetchObservations();
    }
  };

  // Saves the teacher's own words as they are: no AI needed, original text only
  const saveWithoutAI = async () => {
    if (!user || !text.trim() || saving) return;
    const chosen = groupMode ? children.filter((c) => groupIds.includes(c.id)) : children.filter((c) => c.id === newChild);
    if (chosen.length === 0 || !manualCategory) {
      toast({ title: "חסר מידע לשמירה", description: "בחרי ילד/ה ותחום, ואז שמרי.", variant: "destructive" });
      return;
    }
    if (isArchive) return;
    setSaving(true);
    // One row per child, so each child's card shows the observation. In a group, other children's names are hidden.
    const rows = chosen.map((child) => {
      const row: Record<string, any> = {
        user_id: user.id,
        child_id: child.id,
        category: manualCategory,
        original_text: groupMode ? groupRowText(text, child, chosen) : anonymizeText(text.trim(), child.first_name, child.last_name),
        parsed_text: null,
      };
      if (VALID_SENTIMENTS.includes(tone)) row.sentiment = tone;
      return row;
    });
    const { error } = await supabase.from("pedagogical_logs" as any).insert(rows);
    setSaving(false);
    if (error) {
      console.error("Save observation error:", error);
      toast({ title: "התצפית לא נשמרה", description: "נסי שוב בעוד רגע. הטקסט שכתבת נשאר במקומו.", variant: "destructive" });
      return;
    }
    toast({ title: "נשמר", description: chosen.length > 1 ? `התצפית נשמרה אצל ${chosen.length} ילדים` : "התצפית נשמרה כפי שכתבת אותה" });
    setText("");
    setGroupIds([]);
    setTone(NO_TONE);
    fetchObservations();
  };

  const deleteObservation = async (id: string) => {
    const { error } = await supabase.from("pedagogical_logs" as any).delete().eq("id", id);
    if (error) {
      console.error("Delete observation error:", error);
      toast({ title: "לא הצלחנו למחוק את התצפית", description: "נסי שוב בעוד רגע", variant: "destructive" });
    } else fetchObservations();
  };

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex items-center gap-3">
          <PenLine className="h-6 w-6" strokeWidth={1.5} />
          <h1 className="text-2xl font-heading font-bold">תצפית חדשה</h1>
        </div>

        {isArchive && <ArchiveNotice />}

        <Card className="animate-fade-in border-foreground/30">
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-lg">כתבי תצפית</CardTitle>
              <Illustration name="new-observation" className="h-16 w-auto" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {groupMode ? (
                <div className="rounded-md border border-foreground/30 p-2 sm:col-span-2">
                  <p className="mb-1 text-sm text-muted-foreground">בחרי את הילדים בתצפית ({groupIds.length} נבחרו)</p>
                  <div className="grid max-h-48 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
                    {children.map((c) => (
                      <div key={c.id} className="flex min-h-[44px] items-center gap-3 rounded-md px-2 hover:bg-accent">
                        <Checkbox
                          id={`grp-${c.id}`}
                          checked={groupIds.includes(c.id)}
                          onCheckedChange={(v) => setGroupIds((prev) => (v === true ? [...prev, c.id] : prev.filter((x) => x !== c.id)))}
                          className="h-5 w-5"
                        />
                        <Label htmlFor={`grp-${c.id}`} className="flex-1 cursor-pointer font-normal">
                          {maskName(c.first_name, c.last_name)}
                        </Label>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
              <Select value={newChild} onValueChange={setNewChild}>
                <SelectTrigger className="h-11" aria-label="בחירת ילד/ה">
                  <SelectValue placeholder="בחרי ילד/ה, או תני למערכת לזהות" />
                </SelectTrigger>
                <SelectContent>
                  {children.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="min-h-[44px]">
                      {maskName(c.first_name, c.last_name)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              )}
              <Select value={manualCategory} onValueChange={setManualCategory}>
                <SelectTrigger className="h-11" aria-label="בחירת תחום">
                  <SelectValue placeholder="תחום (נדרש לשמירה בלי ניסוח)" />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(categoryLabels).map(([k, label]) => (
                    <SelectItem key={k} value={k} className="min-h-[44px]">
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox
                id="group-mode"
                checked={groupMode}
                onCheckedChange={(v) => {
                  setGroupMode(v === true);
                  setGroupIds([]);
                }}
                className="h-5 w-5"
              />
              <Label htmlFor="group-mode" className="cursor-pointer text-base font-normal">
                תצפית קבוצתית (על כמה ילדים)
              </Label>
            </div>
            {groupMode && (
              <p className="text-sm text-muted-foreground">
                התצפית נשמרת בכרטיס של כל ילד שנבחר, בנוסח שכתבת. שמות הילדים האחרים בקבוצה מוסתרים. ניסוח מקצועי זמין רק לתצפית על ילד אחד.
              </p>
            )}
            <div className="relative">
              <Textarea
                placeholder='לדוגמה: "הוא בנה מגדל גבוה מאוד מקוביות ושיתף את חבריו בבנייה"'
                value={isListening ? text + (liveTranscript ? (text ? " " : "") + maskNames(liveTranscript, variants).text : "") : text}
                onChange={(e) => setText(e.target.value)}
                readOnly={isListening}
                rows={4}
                className={`resize-none text-base ${isSupported ? "pl-16" : ""}`}
                aria-label="תוכן התצפית"
              />
              {isSupported && (
                <Button
                  type="button"
                  variant={isListening ? "destructive" : "outline"}
                  size="icon"
                  disabled={(!hasChild || isArchive) && !isListening}
                  onClick={toggleRecording}
                  aria-label={isListening ? "עצירת הקלטה" : "התחלת הקלטה"}
                  title={!hasChild && !isListening ? "בחרי ילד/ה כדי להקליט" : isListening ? "עצירת הקלטה" : "התחלת הקלטה"}
                  className={`absolute left-2 top-2 h-11 w-11 rounded-full ${isListening ? "animate-pulse" : "border-foreground/40"}`}
                >
                  {isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </Button>
              )}
            </div>
            {isListening && (
              <p role="status" className="text-sm font-medium text-destructive animate-pulse">
                מקליטה... דברי כעת
              </p>
            )}
            {isSupported && (
              <p className="text-sm text-muted-foreground">
                {!hasChild && "כדי להקליט, בחרי קודם ילד/ה. "}
                מטעמי אבטחת מידע, בוחרים ילד/ה לפני ההקלטה ולא מזכירים שמות בהקלטה. אפשר לומר "הוא" או "היא". ההקלטה מתומללת באמצעות
                הדפדפן.
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button onClick={saveWithoutAI} disabled={!text.trim() || saving || classifying || isListening || isArchive} className="h-12 gap-2">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                שמירה כפי שכתבתי
              </Button>
              <Button variant="outline" onClick={classifyText} disabled={!text.trim() || classifying || saving || isListening || isArchive || groupMode} className="h-12 gap-2 border-foreground/40">
                {classifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {classifying ? "מנסחת..." : "ניסוח מקצועי"}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              הניסוח המקצועי לא חובה. אפשר לשמור את התצפית בדיוק כפי שנכתבה, והמקור נשמר תמיד.
            </p>

            {pendingResult && (
              <div className="rounded-lg border bg-muted/50 p-4 space-y-3 animate-fade-in">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">קטגוריה:</span>
                  <Badge className={categoryColors[pendingResult.category]}>{categoryLabels[pendingResult.category]}</Badge>
                </div>
                <div className="space-y-2">
                  <span className="text-sm font-medium">ילד/ה שזוהה:</span>
                  {pendingResult.matched_child_id ? (
                    <Badge variant="outline">
                      {(() => {
                        const c = children.find((ch) => ch.id === pendingResult.matched_child_id);
                        return c ? maskName(c.first_name, c.last_name) : pendingResult.child_name;
                      })()}
                    </Badge>
                  ) : disambiguationCandidates.length > 1 ? (
                    <div className="space-y-2">
                      <p className="text-sm text-warning font-medium">
                        נמצאו כמה ילדים בשם "{pendingResult.child_name}", בחרי את הילד/ה הנכון/ה:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {disambiguationCandidates.map((c) => (
                          <Button
                            key={c.id}
                            variant="outline"
                            size="sm"
                            className="gap-1"
                            onClick={() => {
                              setPendingResult({ ...pendingResult, matched_child_id: c.id });
                              setDisambiguationCandidates([]);
                            }}
                          >
                            {c.first_name} {c.last_name || ""}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">
                        {pendingResult.child_name ? `"${pendingResult.child_name}" לא נמצא ברשימה` : "לא זוהה"}
                      </span>
                      <Select onValueChange={(v) => setPendingResult({ ...pendingResult, matched_child_id: v })}>
                        <SelectTrigger className="w-40 h-8">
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
                  )}
                </div>
                <div className="space-y-1">
                  <span className="text-sm font-medium">הנוסח שכתבת:</span>
                  <p className="text-sm bg-card rounded p-2">{text}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-sm font-medium">ניסוח מקצועי (הוצע על ידי AI):</span>
                  <p className="text-sm bg-card rounded p-2">{pendingResult.parsed_text}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">טון התצפית:</span>
                  <Select value={tone} onValueChange={setTone}>
                    <SelectTrigger className="h-11 w-44" aria-label="טון התצפית">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_TONE} className="min-h-[44px]">ללא דירוג</SelectItem>
                      {Object.entries(TONE_LABELS).map(([k, label]) => (
                        <SelectItem key={k} value={k} className="min-h-[44px]">{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="text-xs text-muted-foreground">אפשר לתקן את הדירוג.</span>
                </div>
                <Button onClick={saveObservation} className="h-12">
                  שמירת תצפית
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">סינון לפי ילד/ה:</span>
          <Select value={selectedChild} onValueChange={setSelectedChild}>
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">כל הילדים</SelectItem>
              {children.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {maskName(c.first_name, c.last_name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-3">
          {observations.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Illustration name="empty-journal" className="mb-3 h-32 w-auto" />
                <p className="text-muted-foreground">עדיין לא נרשמו תצפיות</p>
              </CardContent>
            </Card>
          ) : (
            observations.map((obs: any) => (
              <Card key={obs.id} className="animate-fade-in">
                <CardContent className="py-4 space-y-2">
                  <div className="flex items-start justify-between">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={categoryColors[obs.category]}>{categoryLabels[obs.category]}</Badge>
                      <Badge variant="outline">
                        {maskName(obs.children_identity?.first_name || "", obs.children_identity?.last_name)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{new Date(obs.observation_date).toLocaleDateString("he-IL")}</span>
                    </div>
                    <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive" aria-label="מחיקת תצפית" disabled={isArchive} onClick={() => deleteObservation(obs.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <p className="text-sm">{deanonymizeText(obs.parsed_text || obs.original_text, obs.children_identity?.first_name || "")}</p>
                  {obs.parsed_text && obs.original_text !== obs.parsed_text && (
                    <p className="text-xs text-muted-foreground">
                      מקור: {deanonymizeText(obs.original_text, obs.children_identity?.first_name || "")}
                    </p>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </div>
    </AppLayout>
  );
};

export default Observations;
