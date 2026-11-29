import { useEffect, useState, useRef, useCallback } from "react";
import { useParams, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Trash2, ArrowRight, Send, Loader2, Bot, User as UserIcon, Star, Mic, MicOff } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import ReactMarkdown from "react-markdown";
import { categoryLabels, categoryColors } from "@/lib/categories";
import { calculateAge, isMaturityCandidate } from "@/lib/child-utils";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { DevelopmentalStatusBadge, type DevelopmentalStatus } from "@/components/DevelopmentalStatusBadge";
import { DevelopmentalAlertModal } from "@/components/DevelopmentalAlertModal";
import { AIPedagogicalRecommendations } from "@/components/AIPedagogicalRecommendations";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import { deanonymizeText } from "@/lib/pii-anonymizer";

type Child = any; // children_identity view
type Observation = any; // pedagogical_logs
type ChatMsg = { role: "user" | "assistant"; content: string };

const ChildProfile = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { toast } = useToast();
  const { maskName } = usePrivacy();
  const [child, setChild] = useState<Child | null>(null);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [alertModal, setAlertModal] = useState<{ open: boolean; childName: string; category: string }>({
    open: false,
    childName: "",
    category: "",
  });
  const [alertShown, setAlertShown] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const [chatLiveTranscript, setChatLiveTranscript] = useState("");

  const onChatSpeechResult = useCallback((transcript: string) => {
    setChatLiveTranscript(transcript);
  }, []);

  const { isListening: chatListening, isSupported: chatSupported, toggle: toggleChatRecording } = useSpeechRecognition({
    lang: "he-IL",
    onResult: onChatSpeechResult,
  });

  useEffect(() => {
    if (!chatListening && chatLiveTranscript) {
      setChatInput((prev) => (prev ? prev + " " : "") + chatLiveTranscript);
      setChatLiveTranscript("");
    }
  }, [chatListening, chatLiveTranscript]);

  useEffect(() => {
    if (!id) return;
    supabase
      .from("children_identity" as any)
      .select("*")
      .eq("id", id)
      .single()
      .then(({ data }: any) => {
        if (data) setChild(data);
      });
    supabase
      .from("pedagogical_logs" as any)
      .select("*")
      .eq("child_id", id)
      .order("observation_date", { ascending: false })
      .then(({ data }: any) => {
        if (data) setObservations(data);
      });
  }, [id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  // Quick indicator based on the observation text and, when present, the AI sentiment
  const getDevStatus = (obs: Observation): DevelopmentalStatus => {
    if (obs.sentiment === "concern") return "significant-gap";
    if (obs.sentiment === "positive" || obs.sentiment === "neutral") return "age-appropriate";
    const text = (obs.parsed_text || obs.original_text).toLowerCase();
    if (text.includes("קושי") || text.includes("פער") || text.includes("נסיגה") || text.includes("לא מצליח")) return "significant-gap";
    if (text.includes("לעקוב") || text.includes("שיפור") || text.includes("מתחיל") || text.includes("חלקי")) return "needs-monitoring";
    return "age-appropriate";
  };

  useEffect(() => {
    if (alertShown || !child || observations.length === 0) return;
    const gap = observations.find((o) => getDevStatus(o) === "significant-gap");
    if (gap) {
      setAlertModal({
        open: true,
        childName: `${child.first_name} ${child.last_name || ""}`.trim(),
        category: categoryLabels[gap.category] || gap.category,
      });
      setAlertShown(true);
    }
  }, [observations, alertShown, child]);

  const deleteObservation = async (obsId: string) => {
    const { error } = await supabase.from("pedagogical_logs" as any).delete().eq("id", obsId);
    if (error) {
      toast({ title: "שגיאה", description: error.message, variant: "destructive" });
      return;
    }
    setObservations((prev) => prev.filter((o) => o.id !== obsId));
  };

  const sendChat = async () => {
    if (!chatInput.trim() || chatLoading || !id) return;
    const userMsg: ChatMsg = { role: "user", content: chatInput.trim() };
    const newMessages = [...chatMessages, userMsg];
    setChatMessages(newMessages);
    setChatInput("");
    setChatLoading(true);

    let assistantSoFar = "";

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-insights`;
      const resp = await fetch(CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({ messages: newMessages, child_id: id }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || "שגיאה בחיבור לשירות");
      }

      if (!resp.body) throw new Error("No response body");

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let textBuffer = "";

      const upsertAssistant = (chunk: string) => {
        assistantSoFar += chunk;
        // {{CHILD_NAME}} is turned back into the real first name for display only
        const displayContent = child ? deanonymizeText(assistantSoFar, child.first_name) : assistantSoFar;
        setChatMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last?.role === "assistant") {
            return prev.map((m, i) => (i === prev.length - 1 ? { ...m, content: displayContent } : m));
          }
          return [...prev, { role: "assistant", content: displayContent }];
        });
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });

        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") break;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content;
            if (content) upsertAssistant(content);
          } catch {
            textBuffer = line + "\n" + textBuffer;
            break;
          }
        }
      }
    } catch (e: any) {
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
      if (!assistantSoFar) {
        setChatMessages((prev) => [...prev, { role: "assistant", content: "מצטערת, אירעה שגיאה. נסי שוב." }]);
      }
    } finally {
      setChatLoading(false);
    }
  };

  if (!child) {
    return (
      <AppLayout>
        <div className="md:mr-56 flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </AppLayout>
    );
  }

  const maturity = child.birth_date ? isMaturityCandidate(child.birth_date) : false;
  const age = child.birth_date ? calculateAge(child.birth_date) : null;

  const groupedObs: Record<string, Observation[]> = {};
  observations.forEach((obs) => {
    const date = obs.observation_date;
    if (!groupedObs[date]) groupedObs[date] = [];
    groupedObs[date].push(obs);
  });

  return (
    <AppLayout>
      <div className="md:mr-56 space-y-6">
        <div className="flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" size="icon">
              <ArrowRight className="h-5 w-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-heading font-bold flex items-center gap-2">
              {maskName(child.first_name, child.last_name)}
              {maturity && (
                <span className="text-warning text-lg" title="ילד/ת בשלות">
                  <Star className="h-5 w-5 fill-current inline" /> *
                </span>
              )}
            </h1>
            <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
              {child.birth_date && <span>תאריך לידה: {new Date(child.birth_date).toLocaleDateString("he-IL")}</span>}
              {age && <span>• גיל: {age}</span>}
              {maturity && (
                <Badge variant="outline" className="text-xs border-warning text-warning">
                  ילד/ת בשלות
                </Badge>
              )}
            </div>
          </div>
        </div>

        <AIPedagogicalRecommendations
          childName={`${child.first_name} ${child.last_name || ""}`.trim()}
          childId={id!}
          hasObservations={observations.length > 0}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <h2 className="text-lg font-heading font-semibold">ציר זמן תצפיות</h2>
            {Object.keys(groupedObs).length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-muted-foreground">עדיין לא נרשמו תצפיות עבור ילד/ה זו</CardContent>
              </Card>
            ) : (
              Object.entries(groupedObs).map(([date, obs]) => (
                <div key={date} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-2 rounded-full bg-primary" />
                    <span className="text-sm font-medium text-muted-foreground">
                      {new Date(date).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" })}
                    </span>
                  </div>
                  {obs.map((o) => (
                    <Card key={o.id} className="mr-4 animate-fade-in">
                      <CardContent className="py-3 space-y-1">
                        <div className="flex items-start justify-between">
                          <Badge className={categoryColors[o.category]}>{categoryLabels[o.category]}</Badge>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => deleteObservation(o.id)}>
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                        <p className="text-sm">{deanonymizeText(o.parsed_text || o.original_text, child.first_name)}</p>
                        <DevelopmentalStatusBadge status={getDevStatus(o)} />
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ))
            )}
          </div>

          <div className="space-y-4">
            <h2 className="text-lg font-heading font-semibold flex items-center gap-2">
              <Bot className="h-5 w-5 text-primary" />
              שאלי על {child.first_name}
            </h2>
            <Card className="flex flex-col h-[500px]">
              <CardContent className="flex-1 overflow-y-auto p-4 space-y-3">
                {chatMessages.length === 0 && (
                  <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-sm text-center gap-2">
                    <Bot className="h-10 w-10" />
                    <p>אפשר לשאול שאלות על ההתפתחות של {child.first_name}</p>
                    <p className="text-xs">לדוגמה: "איך ההתקדמות בשפה?" או "תני סיכום כללי"</p>
                  </div>
                )}
                {chatMessages.map((msg, i) => (
                  <div key={i} className={`flex gap-2 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                    {msg.role === "assistant" && (
                      <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-1">
                        <Bot className="h-4 w-4 text-primary" />
                      </div>
                    )}
                    <div
                      className={`rounded-lg px-3 py-2 max-w-[85%] text-sm ${
                        msg.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"
                      }`}
                    >
                      {msg.role === "assistant" ? (
                        <div className="prose prose-sm max-w-none [&_p]:my-1">
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </div>
                      ) : (
                        msg.content
                      )}
                    </div>
                    {msg.role === "user" && (
                      <div className="h-7 w-7 rounded-full bg-primary flex items-center justify-center shrink-0 mt-1">
                        <UserIcon className="h-4 w-4 text-primary-foreground" />
                      </div>
                    )}
                  </div>
                ))}
                {chatLoading && !chatMessages.find((m, i) => i === chatMessages.length - 1 && m.role === "assistant") && (
                  <div className="flex gap-2">
                    <div className="h-7 w-7 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                      <Bot className="h-4 w-4 text-primary" />
                    </div>
                    <div className="bg-muted rounded-lg px-3 py-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </CardContent>
              <div className="border-t p-3 flex gap-2">
                <div className="relative flex-1">
                  <Input
                    placeholder="שאלי שאלה..."
                    value={chatListening ? chatInput + (chatLiveTranscript ? " " + chatLiveTranscript : "") : chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && sendChat()}
                    disabled={chatLoading || chatListening}
                  />
                  {chatSupported && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className={`absolute left-1 top-1/2 -translate-y-1/2 h-7 w-7 ${chatListening ? "text-destructive animate-pulse" : "text-muted-foreground"}`}
                      onClick={toggleChatRecording}
                    >
                      {chatListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    </Button>
                  )}
                </div>
                <Button size="icon" onClick={sendChat} disabled={!chatInput.trim() || chatLoading}>
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </Card>
          </div>
        </div>

        <DevelopmentalAlertModal
          open={alertModal.open}
          onOpenChange={(open) => setAlertModal((prev) => ({ ...prev, open }))}
          childName={alertModal.childName}
          categoryName={alertModal.category}
        />
      </div>
    </AppLayout>
  );
};

export default ChildProfile;
