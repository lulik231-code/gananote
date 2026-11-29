import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileText, Download, Loader2, Users, Sparkles } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { categoryLabels } from "@/lib/categories";
import { calculateAge, isMaturityCandidate } from "@/lib/child-utils";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { AIReportGeneratorModal } from "@/components/AIReportGeneratorModal";

type Child = any; // children_identity view
type Observation = any; // pedagogical_logs

const Reports = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const { maskName } = usePrivacy();
  const [children, setChildren] = useState<Child[]>([]);
  const [selectedChild, setSelectedChild] = useState<string>("");
  const [selectedAIChild, setSelectedAIChild] = useState<string>("");
  const [aiReportOpen, setAIReportOpen] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("school_years")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .single()
      .then(({ data }) => {
        if (data) {
          supabase
            .from("children_identity" as any)
            .select("*")
            .eq("user_id", user.id)
            .eq("school_year_id", data.id)
            .order("first_name")
            .then(({ data: kids }: any) => {
              if (kids) setChildren(kids);
            });
        }
      });
  }, [user]);

  const generateChildHTML = (child: Child, obs: Observation[]) => {
    const byCategory: Record<string, Observation[]> = {};
    obs.forEach((o) => {
      if (!byCategory[o.category]) byCategory[o.category] = [];
      byCategory[o.category].push(o);
    });

    const age = child.birth_date ? calculateAge(child.birth_date) : null;
    const maturity = child.birth_date ? isMaturityCandidate(child.birth_date) : false;

    return `
      <div class="child-section">
        <h2>${maskName(child.first_name, child.last_name)} ${maturity ? "*" : ""}</h2>
        <div class="meta">
          ${child.birth_date ? `<p>תאריך לידה: ${new Date(child.birth_date).toLocaleDateString("he-IL")}</p>` : ""}
          ${age ? `<p>גיל: ${age}</p>` : ""}
          ${maturity ? `<p><strong>ילד/ת בשלות</strong></p>` : ""}
          <p>סה"כ תצפיות: ${obs.length}</p>
        </div>
        ${Object.entries(byCategory)
          .map(
            ([cat, items]) => `
          <h3>${categoryLabels[cat] || cat} (${items.length})</h3>
          ${items
            .map(
              (o) => `
            <div class="obs">
              <div class="obs-date">${new Date(o.observation_date).toLocaleDateString("he-IL")}</div>
              <div>${o.parsed_text || o.original_text}</div>
            </div>
          `
            )
            .join("")}
        `
          )
          .join("")}
      </div>
    `;
  };

  const generateReport = async (mode: "child" | "class") => {
    if (!user) return;
    if (mode === "child" && !selectedChild) return;
    setGenerating(true);

    try {
      let targetChildren: Child[] = [];
      if (mode === "child") {
        const c = children.find((c) => c.id === selectedChild);
        if (c) targetChildren = [c];
      } else {
        targetChildren = children;
      }

      if (targetChildren.length === 0) {
        toast({ title: "אין ילדים", variant: "destructive" });
        return;
      }

      const childIds = targetChildren.map((c) => c.id);
      const { data: obs } = await supabase
        .from("pedagogical_logs" as any)
        .select("*")
        .in("child_id", childIds)
        .order("observation_date", { ascending: true });

      if (!obs || obs.length === 0) {
        toast({ title: "אין תצפיות", description: "אין תצפיות ליצירת דוח", variant: "destructive" });
        return;
      }

      const title =
        mode === "class"
          ? "דוח כיתתי: כל הילדים"
          : `דוח התפתחות: ${maskName(targetChildren[0].first_name, targetChildren[0].last_name)}`;

      const htmlContent = `
        <!DOCTYPE html>
        <html lang="he" dir="rtl">
        <head>
          <meta charset="UTF-8">
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Heebo:wght@300;400;500;700&display=swap');
            body { font-family: 'Heebo', sans-serif; padding: 40px; color: #333; max-width: 800px; margin: 0 auto; }
            h1 { color: #2563a8; border-bottom: 2px solid #2563a8; padding-bottom: 8px; }
            h2 { color: #2563a8; margin-top: 32px; border-bottom: 1px solid #ccc; padding-bottom: 4px; }
            h3 { color: #4a7fb5; margin-top: 16px; }
            .meta { color: #666; margin-bottom: 16px; }
            .obs { background: #f8f9fa; padding: 12px; border-radius: 8px; margin: 8px 0; border-right: 3px solid #2563a8; }
            .obs-date { color: #888; font-size: 12px; }
            .child-section { page-break-before: always; }
            .child-section:first-of-type { page-break-before: avoid; }
            .footer { margin-top: 40px; border-top: 1px solid #ddd; padding-top: 16px; color: #888; font-size: 12px; text-align: center; }
            @media print { body { padding: 20px; } }
          </style>
        </head>
        <body>
          <h1>${title}</h1>
          <div class="meta">
            <p>תאריך הפקה: ${new Date().toLocaleDateString("he-IL")}</p>
            <p>סה"כ ילדים: ${targetChildren.length} | סה"כ תצפיות: ${obs.length}</p>
          </div>
          ${targetChildren
            .map((child) => {
              const childObs = (obs as any[]).filter((o: any) => o.child_id === child.id);
              return generateChildHTML(child, childObs);
            })
            .join("")}
          <div class="footer">נוצר על ידי Gananote</div>
        </body>
        </html>
      `;

      const printWindow = window.open("", "_blank");
      if (printWindow) {
        printWindow.document.write(htmlContent);
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => printWindow.print(), 500);
      }
      toast({ title: "הדוח נוצר!", description: "אפשר לבחור 'שמירה כ-PDF' בתפריט ההדפסה" });
    } catch (e: any) {
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const aiChild = children.find((c) => c.id === selectedAIChild);

  return (
    <AppLayout>
      <div className="md:mr-56 space-y-6">
        <div className="flex items-center gap-3">
          <FileText className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-heading font-bold">דוחות</h1>
        </div>

        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle className="text-base">דוח ילד/ה בודד/ת</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">בחרי ילד/ה ליצירת דוח PDF עם סיכום כל התצפיות לפי קטגוריות.</p>
            <div className="flex flex-wrap gap-3">
              <Select value={selectedChild} onValueChange={setSelectedChild}>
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
              <Button onClick={() => generateReport("child")} disabled={!selectedChild || generating} className="gap-2">
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {generating ? "מייצר..." : "צור דוח PDF"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="animate-fade-in">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4" />
              דוח כיתתי
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">דוח PDF לכל הכיתה, עם כל התצפיות של כל ילד/ה, מסווגות ומתוארכות.</p>
            <Button onClick={() => generateReport("class")} disabled={children.length === 0 || generating} className="gap-2">
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {generating ? "מייצר..." : `צור דוח כיתתי (${children.length} ילדים)`}
            </Button>
          </CardContent>
        </Card>

        <Card className="animate-fade-in border-primary/20">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              דוח חכם
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              מכתב מעבר לכיתה א', מכתב אישי לסוף שנה, או דוח מובנה לשיחת הורים.
            </p>
            <div className="flex flex-wrap gap-3">
              <Select value={selectedAIChild} onValueChange={setSelectedAIChild}>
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
              <Button onClick={() => setAIReportOpen(true)} disabled={!selectedAIChild} className="gap-2">
                <Sparkles className="h-4 w-4" />
                יצירת דוח
              </Button>
            </div>
          </CardContent>
        </Card>

        {selectedAIChild && (
          <AIReportGeneratorModal
            open={aiReportOpen}
            onOpenChange={setAIReportOpen}
            childId={selectedAIChild}
            childName={maskName(aiChild?.first_name || "", aiChild?.last_name)}
          />
        )}
      </div>
    </AppLayout>
  );
};

export default Reports;
