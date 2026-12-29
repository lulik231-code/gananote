import { useEffect, useState, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Trash2, ArrowRight, Send, Loader2, Bot, User as UserIcon, Star, PenLine, Archive, MessagesSquare } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import ReactMarkdown from "react-markdown";
import { categoryLabels, categoryColors } from "@/lib/categories";
import { calculateAge, isMaturityCandidate } from "@/lib/child-utils";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { DevelopmentalStatusBadge, type DevelopmentalStatus } from "@/components/DevelopmentalStatusBadge";
import { DevelopmentalAlertModal } from "@/components/DevelopmentalAlertModal";
import { AIPedagogicalRecommendations } from "@/components/AIPedagogicalRecommendations";
import { deanonymizeText } from "@/lib/pii-anonymizer";
import { DOMAINS } from "@/lib/domains";
import { ChildProgress } from "@/components/progress/ChildProgress";
import { Illustration } from "@/components/Illustration";
import { useIsArchiveYear } from "@/hooks/use-archive";
import { isPastSchoolYear } from "@/lib/school-year";
import { ArchiveNotice } from "@/components/ArchiveNotice";

type Child = any; // children_identity view
type Observation = any; // pedagogical_logs
type ChatMsg = { role: "user" | "assistant"; content: string };

const STALE_DAYS = 60;
const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
const fmt = (iso: string) => new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "numeric", year: "2-digit" });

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
  const isArchiveChild = useIsArchiveYear(child?.school_year_id);
  const [yearName, setYearName] = useState("");
  const [isArchive, setIsArchive] = useState(false);
  const [domainFilter, setDomainFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState("all");
  const [toneFilter, setToneFilter] = useState("all");
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!id) return;
    supabase
      .from("children_identity" as any)
      .select("*")
      .eq("id", id)
      .single()
      .then(({ data }: any) => {
        if (data) {
          setChild(data);
          // Show which school year this card belongs to, and flag older years
          supabase
            .from("school_years")
            .select("id, name, created_at")
            .eq("user_id", data.user_id)
            .order("created_at", { ascending: false })
            .then(({ data: years }) => {
              if (!years) return;
              const name = years.find((y) => y.id === data.school_year_id)?.name || "";
              setYearName(name);
              setIsArchive(!!name && isPastSchoolYear(name));
            });
        }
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
  const getDevStatus = (obs: Observation): DevelopmentalStatus | null => {
    if (obs.sentiment === "concern") return "significant-gap";
    if (obs.sentiment === "positive") return "age-appropriate";
    const text = (obs.parsed_text || obs.original_text).toLowerCase();
    if (text.includes("קושי") || text.includes("פער") || text.includes("נסיגה") || text.includes("לא מצליח")) return "significant-gap";
    if (text.includes("לעקוב") || text.includes("שיפור") || text.includes("מתחיל") || text.includes("חלקי")) return "needs-monitoring";
    // No clear signal: show no label rather than assuming everything is fine
    return null;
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
      console.error("Delete observation error:", error);
      toast({ title: "לא הצלחנו למחוק את התצפית", description: "נסי שוב בעוד רגע", variant: "destructive" });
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
        <div className="flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </AppLayout>
    );
  }

  const maturity = child.birth_date ? isMaturityCandidate(child.birth_date) : false;
  const age = child.birth_date ? calculateAge(child.birth_date) : null;

  const domainStats = DOMAINS.map((d) => {
    const list = observations.filter((o) => d.categories.includes(o.category));
    const last = list.length > 0 ? list[0].observation_date : null; // newest first
    return { ...d, count: list.length, last, stale: last ? daysSince(last) > STALE_DAYS : false };
  });

  const filteredObs = observations.filter((o) => {
    if (domainFilter !== "all") {
      const d = DOMAINS.find((x) => x.key === domainFilter);
      if (!d || !d.categories.includes(o.category)) return false;
    }
    if (periodFilter !== "all" && daysSince(o.observation_date) > Number(periodFilter)) return false;
    if (toneFilter === "unrated") return !o.sentiment;
    if (toneFilter !== "all" && o.sentiment !== toneFilter) return false;
    return true;
  });

  const groupedObs: Record<string, Observation[]> = {};
  filteredObs.forEach((obs) => {
    const date = obs.observation_date;
    if (!groupedObs[date]) groupedObs[date] = [];
    groupedObs[date].push(obs);
  });

  return (
    <AppLayout>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center gap-3">
          <Link to="/children" aria-label="חזרה לרשימת הילדים">
            <Button variant="ghost" size="icon" className="h-11 w-11">
              <ArrowRight className="h-5 w-5" />
            </Button>
          </Link>
          <div className="flex-1">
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
              {yearName && <span>• שנת לימודים: {yearName}</span>}
              {isArchive && (
                <Badge variant="outline" className="gap-1 border-gold text-foreground">
                  <Archive className="h-3 w-3" />
                  ארכיון
                </Badge>
              )}
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            {isArchiveChild ? (
              <Button className="h-11 gap-2" disabled>
                <PenLine className="h-4 w-4" />
                תיעוד חדש
              </Button>
            ) : (
              <Button asChild className="h-11 gap-2">
                <Link to="/observations">
                  <PenLine className="h-4 w-4" />
                  תיעוד חדש
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" className="h-11 gap-2 border-foreground/40">
              <Link to={`/children/${id}/meetings`}>
                <MessagesSquare className="h-4 w-4" />
                שיחות הורים
              </Link>
            </Button>
          </div>
        </div>

        {isArchiveChild && <ArchiveNotice />}

        <section aria-labelledby="dev-picture" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="dev-picture" className="text-lg font-heading font-semibold">
              תמונה התפתחותית
            </h2>
            <Illustration name="child-card" className="h-16 w-auto" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {domainStats.map((d) => (
              <Card key={d.key} className="border-foreground/30">
                <CardContent className="space-y-1 p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{d.label}</span>
                    <span className="text-2xl font-bold">{d.count}</span>
                  </div>
                  {d.count === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {d.key === "independence" ? "אין עדיין תיעוד בתחום זה. כדאי להוסיף תיעוד בהקשרים נוספים." : "אין עדיין תיעוד בתחום זה."}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      תיעוד אחרון: {d.last && fmt(d.last)}
                      {d.stale && " · לא נמצאו תצפיות עדכניות"}
                    </p>
                  )}
                  {d.count > 0 && (
                    <Button variant="link" className="h-11 px-0" onClick={() => setDomainFilter(d.key)}>
                      לתצפיות בתחום
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">היעדר תיעוד אינו מעיד על קושי התפתחותי.</p>
        </section>

        <ChildProgress observations={observations} />

        <AIPedagogicalRecommendations
          childName={`${child.first_name} ${child.last_name || ""}`.trim()}
          childId={id!}
          hasObservations={observations.length > 0}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-4">
            <h2 className="text-lg font-heading font-semibold">ציר זמן תצפיות</h2>
            <div className="grid grid-cols-3 gap-2">
              <Select value={domainFilter} onValueChange={setDomainFilter}>
                <SelectTrigger className="h-11" aria-label="סינון לפי תחום">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="min-h-[44px]">כל התחומים</SelectItem>
                  {DOMAINS.filter((d) => d.categories.length > 0).map((d) => (
                    <SelectItem key={d.key} value={d.key} className="min-h-[44px]">{d.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={toneFilter} onValueChange={setToneFilter}>
                <SelectTrigger className="h-11" aria-label="סינון לפי טון">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="min-h-[44px]">כל הטונים</SelectItem>
                  <SelectItem value="positive" className="min-h-[44px]">חיובי</SelectItem>
                  <SelectItem value="neutral" className="min-h-[44px]">ניטרלי</SelectItem>
                  <SelectItem value="concern" className="min-h-[44px]">מעורר דאגה</SelectItem>
                  <SelectItem value="unrated" className="min-h-[44px]">ללא דירוג</SelectItem>
                </SelectContent>
              </Select>
              <Select value={periodFilter} onValueChange={setPeriodFilter}>
                <SelectTrigger className="h-11" aria-label="סינון לפי תקופה">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="min-h-[44px]">כל התקופה</SelectItem>
                  <SelectItem value="30" className="min-h-[44px]">30 ימים</SelectItem>
                  <SelectItem value="90" className="min-h-[44px]">90 ימים</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {Object.keys(groupedObs).length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-muted-foreground">
                  {observations.length === 0 && <Illustration name="empty-journal" className="mx-auto mb-2 h-28 w-auto" />}
                  {observations.length === 0 ? "עדיין לא נרשמו תצפיות עבור ילד/ה זו" : "אין תצפיות שמתאימות לסינון"}
                </CardContent>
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
                          <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive" aria-label="מחיקת תצפית" disabled={isArchiveChild} onClick={() => deleteObservation(o.id)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <p className="text-sm">{deanonymizeText(o.parsed_text || o.original_text, child.first_name)}</p>
                        {getDevStatus(o) && <DevelopmentalStatusBadge status={getDevStatus(o)!} />}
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
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && sendChat()}
                    disabled={chatLoading}
                  />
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
