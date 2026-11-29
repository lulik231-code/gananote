import { useState, useEffect } from "react";
import { Star, AlertTriangle, Plus, RefreshCw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";

type TriggerType = "challenge" | "leap";

interface Recommendation {
  id: string;
  trigger: TriggerType;
  triggerLabel: string;
  text: string;
}

interface AIPedagogicalRecommendationsProps {
  childName: string;
  childId: string;
  hasObservations: boolean;
}

const triggerConfig: Record<TriggerType, { icon: typeof Star; className: string }> = {
  challenge: { icon: AlertTriangle, className: "bg-warning/15 text-warning-foreground border-warning/30" },
  leap: { icon: Star, className: "bg-success/15 text-success border-success/30" },
};

export const AIPedagogicalRecommendations = ({ childName, childId, hasObservations }: AIPedagogicalRecommendationsProps) => {
  const { toast } = useToast();
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetched, setFetched] = useState(false);

  const fetchRecommendations = async () => {
    if (!hasObservations) return;
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("לא מחובר");

      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-recommendations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({ child_id: childId }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || "שגיאה בקבלת המלצות");
      }

      const data = await resp.json();
      setRecommendations(data.recommendations || []);
      setFetched(true);
    } catch (e: any) {
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (hasObservations && !fetched) {
      fetchRecommendations();
    }
  }, [hasObservations]);

  const handleAddToLessonPlan = (_rec: Recommendation) => {
    toast({
      title: "נוסף לתכנית השיעור",
      description: `ההמלצה נוספה בהצלחה לתכנית השיעור של ${childName}.`,
    });
  };

  if (!hasObservations) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-heading font-semibold">המלצות פדגוגיות AI</h2>
        {fetched && (
          <Button variant="ghost" size="sm" onClick={fetchRecommendations} disabled={loading} className="gap-1.5 text-muted-foreground">
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            רענן
          </Button>
        )}
      </div>

      {loading && !fetched ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="flex flex-col">
              <CardContent className="flex flex-col gap-3 py-4">
                <Skeleton className="h-5 w-32 rounded-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-8 w-full mt-2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : recommendations.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {recommendations.map((rec) => {
            const config = triggerConfig[rec.trigger];
            const Icon = config.icon;
            return (
              <Card key={rec.id} className="flex flex-col animate-fade-in">
                <CardContent className="flex flex-col flex-1 gap-3 py-4">
                  <span className={cn("inline-flex items-center gap-1 self-start rounded-full border px-2.5 py-0.5 text-xs font-semibold", config.className)}>
                    <Icon className="h-3 w-3" />
                    {rec.triggerLabel}
                  </span>
                  <p className="text-sm leading-relaxed flex-1">{rec.text}</p>
                  <Button size="sm" className="w-full mt-auto gap-1.5" onClick={() => handleAddToLessonPlan(rec)}>
                    <Plus className="h-3.5 w-3.5" />
                    הוסף לתכנית שיעור
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : fetched ? (
        <Card>
          <CardContent className="py-6 text-center text-muted-foreground text-sm">לא נוצרו המלצות. נסה לרענן.</CardContent>
        </Card>
      ) : null}
    </div>
  );
};

export type { Recommendation, TriggerType };
