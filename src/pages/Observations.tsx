import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MessageSquare, Send, Loader2, Trash2, Sparkles, Mic, MicOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { categoryLabels, categoryColors } from "@/lib/categories";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import { anonymizeText, deanonymizeText } from "@/lib/pii-anonymizer";
import type { Tables } from "@/integrations/supabase/types";

type Child = any; // children_identity view
type Observation = any; // pedagogical_logs
type SchoolYear = Tables<"school_years">;

const VALID_SENTIMENTS = ["positive", "neutral", "concern"];

const Observations = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [text, setText] = useState("");
  const { maskName } = usePrivacy();
  const [liveTranscript, setLiveTranscript] = useState("");
  const [classifying, setClassifying] = useState(false);

  const onSpeechResult = useCallback((transcript: string) => {
    setLiveTranscript(transcript);
  }, []);

  const { isListening, isSupported, toggle: toggleRecording } = useSpeechRecognition({
    lang: "he-IL",
    onResult: onSpeechResult,
  });

  useEffect(() => {
    if (!isListening && liveTranscript) {
      setText((prev) => (prev ? prev + " " : "") + liveTranscript);
      setLiveTranscript("");
    }
  }, [isListening, liveTranscript]);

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
    if (selectedChild !== "all") query = query.eq("child_id", selectedChild);
    const { data } = await query;
    if (data) setObservations(data as any);
  };

  useEffect(() => {
    fetchObservations();
  }, [user, selectedChild]);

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

      setPendingResult({ ...data, matched_child_id });
    } catch (e: any) {
      toast({ title: "שגיאה בסיווג", description: e.message, variant: "destructive" });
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
    if (pendingResult.sentiment && VALID_SENTIMENTS.includes(pendingResult.sentiment)) {
      row.sentiment = pendingResult.sentiment;
    }

    const { error } = await supabase.from("pedagogical_logs" as any).insert(row);

    if (error) {
      toast({ title: "שגיאה בשמירה", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "נשמר!", description: "התצפית נשמרה בהצלחה" });
      setText("");
      setPendingResult(null);
      fetchObservations();
    }
  };

  const deleteObservation = async (id: string) => {
    const { error } = await supabase.from("pedagogical_logs" as any).delete().eq("id", id);
    if (error) toast({ title: "שגיאה", description: error.message, variant: "destructive" });
    else fetchObservations();
  };

  return (
    <AppLayout>
      <div className="md:mr-56 space-y-6">
        <div className="flex items-center gap-3">
          <Sparkles className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-heading font-bold">תצפיות חכמות</h1>
        </div>

        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle className="text-base">כתבי תצפית חופשית, והבינה המלאכותית תסווג אוטומטית</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative">
              <Textarea
                placeholder='לדוגמה: "נועם בנה מגדל גבוה מאוד מקוביות ושיתף את חבריו בבנייה"'
                value={isListening ? text + (liveTranscript ? (text ? " " : "") + liveTranscript : "") : text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                className="resize-none pl-14"
                readOnly={isListening}
              />
              {isSupported && (
                <Button
                  type="button"
                  variant={isListening ? "destructive" : "outline"}
                  size="icon"
                  className={`absolute left-2 top-2 h-9 w-9 rounded-full ${isListening ? "animate-pulse" : ""}`}
                  onClick={toggleRecording}
                  title={isListening ? "עצור הקלטה" : "התחל הקלטה"}
                >
                  {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </Button>
              )}
            </div>
            {isListening && <p className="text-sm text-primary animate-pulse">מקליט... דברי כעת</p>}
            <Button onClick={classifyText} disabled={!text.trim() || classifying || isListening} className="gap-2">
              {classifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {classifying ? "מסווג..." : "סווג"}
            </Button>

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
                  <span className="text-sm font-medium">ניסוח מקצועי:</span>
                  <p className="text-sm bg-card rounded p-2">{pendingResult.parsed_text}</p>
                </div>
                <Button onClick={saveObservation} size="sm">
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
                <MessageSquare className="h-12 w-12 text-muted-foreground mb-4" />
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
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => deleteObservation(obs.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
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
