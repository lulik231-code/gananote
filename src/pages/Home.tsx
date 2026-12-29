import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/contexts/AuthContext";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { categoryLabels } from "@/lib/categories";
import { PenLine, Users, CalendarDays, Archive, Loader2 } from "lucide-react";
import { isPastSchoolYear } from "@/lib/school-year";
import { Illustration } from "@/components/Illustration";

type Year = { id: string; name: string; is_active: boolean; created_at: string };
type Child = { id: string; first_name: string; last_name: string | null };
type Log = {
  id: string;
  child_id: string;
  category: string;
  observation_date: string;
  parsed_text: string | null;
  original_text: string;
};
type Deadline = { id: string; title: string; deadline_date: string | null };

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "בוקר טוב";
  if (h < 18) return "צהריים טובים";
  return "ערב טוב";
};

// The week starts on Sunday. Dates are kept in local time so that "this week" matches the teacher's calendar.
const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const weekStartDate = () => {
  const d = new Date();
  d.setDate(d.getDate() - d.getDay());
  return localDate(d);
};
const MAX_UNSEEN_SHOWN = 8;

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" });

const Home = () => {
  const { user, profile } = useAuth();
  const { maskName } = usePrivacy();
  const { toast } = useToast();

  const [years, setYears] = useState<Year[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [children, setChildren] = useState<Child[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [seenThisWeek, setSeenThisWeek] = useState<Set<string>>(new Set());

  const activeYear = years.find((y) => y.is_active) || years[0] || null;
  // A year is an archive only after its September-to-June period is over and the next September has begun.
  const isArchive = !!activeYear && isPastSchoolYear(activeYear.name);

  const load = useCallback(async () => {
    if (!user) return;
    setFailed(false);
    const { data: yearRows, error: yearError } = await supabase
      .from("school_years")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (yearError) {
      setFailed(true);
      setLoading(false);
      return;
    }
    const list = (yearRows || []) as Year[];
    setYears(list);
    const year = list.find((y) => y.is_active) || list[0];
    if (!year) {
      setChildren([]);
      setLogs([]);
      setDeadlines([]);
      setLoading(false);
      return;
    }

    const { data: kids, error: kidsError } = await supabase
      .from("children_identity" as any)
      .select("id, first_name, last_name")
      .eq("user_id", user.id)
      .eq("school_year_id", year.id)
      .order("first_name");
    if (kidsError) {
      setFailed(true);
      setLoading(false);
      return;
    }
    const kidList = (kids || []) as unknown as Child[];
    setChildren(kidList);

    // Observations carry no year of their own: a child row belongs to exactly one year,
    // so limiting to this year's children keeps years apart.
    if (kidList.length > 0) {
      const { data: logRows } = await supabase
        .from("pedagogical_logs" as any)
        .select("id, child_id, category, observation_date, parsed_text, original_text")
        .eq("user_id", user.id)
        .in("child_id", kidList.map((k) => k.id))
        .order("observation_date", { ascending: false })
        .limit(200);
      setLogs((logRows || []) as unknown as Log[]);
    } else {
      setLogs([]);
    }

    // Who has at least one observation since Sunday (a separate query, so a busy week cannot cut the list short)
    if (kidList.length > 0) {
      const { data: weekRows } = await supabase
        .from("pedagogical_logs" as any)
        .select("child_id")
        .eq("user_id", user.id)
        .in("child_id", kidList.map((k) => k.id))
        .gte("observation_date", weekStartDate());
      setSeenThisWeek(new Set(((weekRows || []) as unknown as { child_id: string }[]).map((r) => r.child_id)));
    } else {
      setSeenThisWeek(new Set());
    }

    const today = new Date().toISOString().slice(0, 10);
    const { data: dl } = await supabase
      .from("deadlines")
      .select("id, title, deadline_date")
      .eq("user_id", user.id)
      .eq("school_year_id", year.id)
      .gte("deadline_date", today)
      .order("deadline_date", { ascending: true })
      .limit(3);
    setDeadlines((dl || []) as Deadline[]);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    load();
  }, [load]);

  const switchYear = async (yearId: string) => {
    if (!user || yearId === activeYear?.id) return;
    // Same behaviour as the children screen: exactly one year is active at a time.
    const off = await supabase.from("school_years").update({ is_active: false }).eq("user_id", user.id);
    const on = await supabase.from("school_years").update({ is_active: true }).eq("id", yearId);
    if (off.error || on.error) {
      toast({ title: "לא הצלחנו להחליף שנה", description: "נסי שוב בעוד רגע", variant: "destructive" });
    }
    setLoading(true);
    await load();
  };

  const childById = useMemo(() => new Map(children.map((c) => [c.id, c])), [children]);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const lastWeekCount = logs.filter((l) => l.observation_date >= weekAgo).length;
  const recentChildren = useMemo(() => {
    const seen = new Set<string>();
    const out: { child: Child; date: string }[] = [];
    for (const l of logs) {
      if (seen.has(l.child_id)) continue;
      const child = childById.get(l.child_id);
      if (!child) continue;
      seen.add(l.child_id);
      out.push({ child, date: l.observation_date });
      if (out.length === 5) break;
    }
    return out;
  }, [logs, childById]);

  const unseen = children.filter((c) => !seenThisWeek.has(c.id));
  const firstName = (profile?.full_name || "").split(" ")[0];

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="space-y-3">
          <h1 className="font-heading text-2xl font-bold sm:text-3xl">
            {greeting()}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          {years.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-muted-foreground">שנת לימודים</span>
              <Select value={activeYear?.id} onValueChange={switchYear}>
                <SelectTrigger className="h-11 w-44 border-foreground/40" aria-label="בחירת שנת לימודים">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y.id} value={y.id} className="min-h-[44px]">
                      {y.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isArchive && (
                <Badge variant="outline" className="gap-1 border-gold text-foreground">
                  <Archive className="h-3.5 w-3.5" />
                  שנה קודמת: צפייה בארכיון
                </Badge>
              )}
            </div>
          )}
        </div>

        <Button asChild size="lg" className="h-14 w-full gap-2 text-lg sm:w-auto sm:px-10">
          <Link to="/observations">
            <PenLine className="h-5 w-5" />
            תיעוד חדש
          </Link>
        </Button>

        {loading ? (
          <div className="flex items-center gap-2 text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin" />
            טוענת את הנתונים...
          </div>
        ) : failed ? (
          <Card className="border-foreground/30">
            <CardContent className="space-y-3 p-6">
              <p>לא הצלחנו לטעון את הנתונים כרגע.</p>
              <Button variant="outline" className="h-11" onClick={() => { setLoading(true); load(); }}>
                נסי שוב
              </Button>
            </CardContent>
          </Card>
        ) : !activeYear ? (
          <Card className="border-foreground/30">
            <CardContent className="space-y-3 p-6">
              <p className="text-lg font-semibold">ברוכה הבאה לגננוט</p>
              <p className="text-muted-foreground">כדי להתחיל, פתחי שנת לימודים והוסיפי את הילדים בגן.</p>
              <Button asChild className="h-11">
                <Link to="/children">להוספת שנה וילדים</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Card className="border-foreground/30">
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Users className="h-4 w-4" strokeWidth={1.5} />
                    ילדים בשנה זו
                  </div>
                  <div className="mt-1 text-3xl font-bold">{children.length}</div>
                </CardContent>
              </Card>
              <Card className="border-foreground/30">
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <PenLine className="h-4 w-4" strokeWidth={1.5} />
                    תצפיות בשבוע האחרון
                  </div>
                  <div className="mt-1 text-3xl font-bold">{lastWeekCount}</div>
                </CardContent>
              </Card>
            </div>

            {children.length > 0 && (
              <Card className="border-gold">
                <CardHeader>
                  <CardTitle className="text-lg">את מי לא ראיתי השבוע?</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1">
                  {unseen.length === 0 ? (
                    <p className="text-muted-foreground">כתבת תצפית על כל הילדים השבוע.</p>
                  ) : (
                    <>
                      <p className="text-sm text-muted-foreground">
                        מאז יום ראשון עוד לא כתבת תצפית על {unseen.length} מתוך {children.length} ילדים.
                      </p>
                      {unseen.slice(0, MAX_UNSEEN_SHOWN).map((c) => (
                        <Link
                          key={c.id}
                          to={`/children/${c.id}`}
                          className="flex min-h-[48px] items-center justify-between rounded-lg px-3 hover:bg-accent"
                        >
                          <span className="font-medium">{maskName(c.first_name, c.last_name)}</span>
                          <span className="text-sm text-muted-foreground">לכרטיס הילד</span>
                        </Link>
                      ))}
                      {unseen.length > MAX_UNSEEN_SHOWN && (
                        <Button asChild variant="link" className="h-11 px-0">
                          <Link to="/children">ועוד {unseen.length - MAX_UNSEEN_SHOWN} ילדים, לרשימה המלאה</Link>
                        </Button>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            )}

            {children.length === 0 ? (
              <Card className="border-foreground/30">
                <CardContent className="space-y-3 p-6">
                  <p className="text-muted-foreground">עוד אין ילדים בשנה הזו. אפשר להוסיף אותם אחד אחד או לייבא מקובץ.</p>
                  <Button asChild className="h-11">
                    <Link to="/children">להוספת ילדים</Link>
                  </Button>
                </CardContent>
              </Card>
            ) : (
              <Card className="border-foreground/30">
                <CardHeader>
                  <CardTitle className="text-lg">תועדו לאחרונה</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1">
                  {recentChildren.length === 0 ? (
                    <div className="text-center">
                      <Illustration name="empty-journal" className="mx-auto h-28 w-auto" />
                      <p className="text-muted-foreground">עוד אין תצפיות בשנה הזו.</p>
                    </div>
                  ) : (
                    recentChildren.map(({ child, date }) => (
                      <Link
                        key={child.id}
                        to={`/children/${child.id}`}
                        className="flex min-h-[48px] items-center justify-between rounded-lg px-3 hover:bg-accent"
                      >
                        <span className="font-medium">{maskName(child.first_name, child.last_name)}</span>
                        <span className="text-sm text-muted-foreground">{formatDate(date)}</span>
                      </Link>
                    ))
                  )}
                </CardContent>
              </Card>
            )}

            {logs.length > 0 && (
              <Card className="border-foreground/30">
                <CardHeader>
                  <CardTitle className="text-lg">תצפיות אחרונות</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {logs.slice(0, 3).map((l) => {
                    const child = childById.get(l.child_id);
                    return (
                      <div key={l.id} className="border-b border-foreground/10 pb-3 last:border-0 last:pb-0">
                        <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                          {child && <span className="font-medium">{maskName(child.first_name, child.last_name)}</span>}
                          <Badge variant="secondary">{categoryLabels[l.category] || l.category}</Badge>
                          <span className="text-muted-foreground">{formatDate(l.observation_date)}</span>
                        </div>
                        <p className="line-clamp-2 text-base">{l.parsed_text || l.original_text}</p>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            <Card className="border-foreground/30">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <CalendarDays className="h-5 w-5" strokeWidth={1.5} />
                  מועדים קרובים
                </CardTitle>
              </CardHeader>
              <CardContent>
                {deadlines.length === 0 ? (
                  <p className="text-muted-foreground">אין מועדים קרובים.</p>
                ) : (
                  <ul className="space-y-1">
                    {deadlines.map((d) => (
                      <li key={d.id} className="flex min-h-[44px] items-center justify-between">
                        <span>{d.title}</span>
                        {d.deadline_date && <span className="text-sm text-muted-foreground">{formatDate(d.deadline_date)}</span>}
                      </li>
                    ))}
                  </ul>
                )}
                <Button asChild variant="link" className="mt-1 h-11 px-0">
                  <Link to="/deadlines">ליומן המלא</Link>
                </Button>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AppLayout>
  );
};

export default Home;
