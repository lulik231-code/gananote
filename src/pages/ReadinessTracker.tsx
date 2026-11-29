import { useState, useEffect, useMemo, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { GraduationCap, FileText, Star, Filter, Sparkles, Loader2, Info } from "lucide-react";
import { calculateAge, isMaturityCandidate } from "@/lib/child-utils";
import { TransitionRecommendationModal } from "@/components/TransitionRecommendationModal";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { useToast } from "@/hooks/use-toast";
import { assessReadiness, levelLabels, MIN_RATED_OBSERVATIONS, type Level } from "@/lib/readiness";

type Child = any; // children_identity view
type Observation = any; // pedagogical_logs table

/** Children turning 6 during the current school year (the graduating class). */
function isGraduatingChild(birthDate: string | null): boolean {
  if (!birthDate) return false;
  const birth = new Date(birthDate);
  const now = new Date();
  const cutoffYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const ageAtSepStart = cutoffYear - birth.getFullYear();
  return ageAtSepStart >= 5 && ageAtSepStart <= 6;
}

/** September to December birthdays. */
function isBashlut(birthDate: string | null): boolean {
  if (!birthDate) return false;
  const month = new Date(birthDate).getMonth();
  return month >= 8 && month <= 11;
}

const levelStyles: Record<Level, { text: string; badge: string; bar: string }> = {
  ready: { text: "text-success", badge: "bg-success/15 text-success border-success/30", bar: "bg-success" },
  on_track: {
    text: "text-warning-foreground",
    badge: "bg-warning/15 text-warning-foreground border-warning/30",
    bar: "bg-warning",
  },
  needs_attention: {
    text: "text-destructive",
    badge: "bg-destructive/15 text-destructive border-destructive/30",
    bar: "bg-destructive",
  },
  insufficient: { text: "text-muted-foreground", badge: "bg-muted text-muted-foreground border-border", bar: "bg-muted-foreground" },
};

const ReadinessTracker = () => {
  const { user } = useAuth();
  const { maskName } = usePrivacy();
  const { toast } = useToast();
  const [children, setChildren] = useState<Child[]>([]);
  const [observations, setObservations] = useState<Observation[]>([]);
  const [loading, setLoading] = useState(true);
  const [bashlutOnly, setBashlutOnly] = useState(false);
  const [modalChild, setModalChild] = useState<{ id: string; name: string } | null>(null);
  const [ratingChildId, setRatingChildId] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!user) return;

    const { data: years } = await supabase
      .from("school_years")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .limit(1);

    const yearId = years?.[0]?.id;
    if (!yearId) {
      setLoading(false);
      return;
    }

    const [childRes, obsRes] = await Promise.all([
      supabase.from("children_identity" as any).select("*").eq("user_id", user.id).eq("school_year_id", yearId).order("first_name"),
      supabase.from("pedagogical_logs" as any).select("*").eq("user_id", user.id),
    ]);

    setChildren(childRes.data || []);
    setObservations(obsRes.data || []);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const graduatingChildren = useMemo(() => {
    let grads = children.filter((c) => isGraduatingChild(c.birth_date));
    if (bashlutOnly) grads = grads.filter((c) => isBashlut(c.birth_date));
    return grads;
  }, [children, bashlutOnly]);

  const childObsMap = useMemo(() => {
    const map: Record<string, Observation[]> = {};
    observations.forEach((o) => {
      if (!map[o.child_id]) map[o.child_id] = [];
      map[o.child_id].push(o);
    });
    return map;
  }, [observations]);

  const rateWithAI = async (childId: string) => {
    setRatingChildId(childId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("לא מחובר");

      // Rate in batches until nothing is left (the function rates up to 40 per call).
      for (let i = 0; i < 5; i++) {
        const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/assess-sentiment`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ child_id: childId }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw new Error(data.error || "שגיאה בהערכת התצפיות");
        if (!data.remaining || !data.rated) break;
      }
      await fetchData();
      toast({ title: "התצפיות הוערכו", description: "רמת המוכנות עודכנה." });
    } catch (e: any) {
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
    } finally {
      setRatingChildId(null);
    }
  };

  if (loading) {
    return (
      <AppLayout>
        <div className="md:mr-56 flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="md:mr-56 space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <GraduationCap className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-2xl font-heading font-bold">מוכנות לכיתה א'</h1>
              <p className="text-sm text-muted-foreground">מעקב מוכנות של {graduatingChildren.length} ילדי שכבה בוגרת</p>
            </div>
          </div>

          <Button variant={bashlutOnly ? "default" : "outline"} size="sm" className="gap-1.5" onClick={() => setBashlutOnly(!bashlutOnly)}>
            <Filter className="h-3.5 w-3.5" />
            {bashlutOnly ? "מציג בשלות בלבד" : "סנן: ילדי בשלות (ספט-דצמ)"}
            {bashlutOnly && <Star className="h-3 w-3 fill-current" />}
          </Button>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 p-3">
          <Info className="h-4 w-4 text-primary mt-0.5 shrink-0" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            הרמה מחושבת מהתצפיות שרשמת, לפי הטון של כל תצפית (חיובית, ניטרלית או מדאיגה), ולא לפי כמות התצפיות. בכל תחום נדרשות לפחות {MIN_RATED_OBSERVATIONS} תצפיות
            מוערכות. זו תמונת מצב מתוך התצפיות בלבד, ולא הערכת מוכנות רשמית.
          </p>
        </div>

        {graduatingChildren.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              <GraduationCap className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p>{bashlutOnly ? "אין ילדי בשלות בשכבה הבוגרת" : "אין ילדים בשכבה הבוגרת"}</p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {graduatingChildren.map((child) => {
              const obs = childObsMap[child.id] || [];
              const result = assessReadiness(obs);
              const age = child.birth_date ? calculateAge(child.birth_date) : null;
              const maturity = child.birth_date ? isMaturityCandidate(child.birth_date) : false;
              const fullName = maskName(child.first_name, child.last_name);
              const overallStyle = levelStyles[result.overall];
              const isRating = ratingChildId === child.id;

              return (
                <Card key={child.id} className="animate-fade-in">
                  <CardContent className="py-4 space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-heading font-semibold text-base flex items-center gap-1.5">
                          {fullName}
                          {maturity && <Star className="h-3.5 w-3.5 text-warning fill-current" />}
                        </h3>
                        <div className="flex items-center gap-2 mt-0.5">
                          {age && <span className="text-xs text-muted-foreground">{age}</span>}
                          {maturity && (
                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-warning text-warning">
                              בשלות
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="text-center">
                        <span className={`inline-block rounded-full border px-2.5 py-1 text-xs font-semibold ${overallStyle.badge}`}>
                          {levelLabels[result.overall]}
                        </span>
                        <div className="text-[10px] text-muted-foreground mt-1">מוכנות כוללת</div>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {result.domains.map((d) => {
                        const style = levelStyles[d.level];
                        return (
                          <div key={d.key} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-muted-foreground">{d.label}</span>
                              <span className={`font-medium ${style.text}`}>{levelLabels[d.level]}</span>
                            </div>
                            <div className="h-2 rounded-full bg-muted overflow-hidden">
                              {d.ratio !== null && (
                                <div className={`h-full rounded-full transition-all duration-500 ${style.bar}`} style={{ width: `${Math.round(d.ratio * 100)}%` }} />
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              {d.level === "insufficient"
                                ? `${d.rated} מתוך ${MIN_RATED_OBSERVATIONS} תצפיות מוערכות נדרשות`
                                : `מבוסס על ${d.rated} תצפיות מוערכות`}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {result.missingDomains.length > 0 && result.overall !== "insufficient" && (
                      <p className="text-[11px] text-muted-foreground">חסר מידע בתחום: {result.missingDomains.join(", ")}</p>
                    )}

                    {result.unrated > 0 && (
                      <Button variant="secondary" size="sm" className="w-full gap-1.5" disabled={isRating} onClick={() => rateWithAI(child.id)}>
                        {isRating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                        {isRating ? "מעריך תצפיות..." : `הערכת ${result.unrated} תצפיות עם AI`}
                      </Button>
                    )}

                    <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={() => setModalChild({ id: child.id, name: fullName })}>
                      <FileText className="h-3.5 w-3.5" />
                      יצירת המלצה למעבר
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {modalChild && (
          <TransitionRecommendationModal
            open={!!modalChild}
            onOpenChange={(open) => {
              if (!open) setModalChild(null);
            }}
            childId={modalChild.id}
            childName={modalChild.name}
          />
        )}
      </div>
    </AppLayout>
  );
};

export default ReadinessTracker;
