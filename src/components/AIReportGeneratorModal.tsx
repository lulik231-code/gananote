import { useState, useRef, useEffect } from "react";
import { FileText, Loader2, Sparkles, AlertTriangle } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import ReactMarkdown from "react-markdown";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { deanonymizeText } from "@/lib/pii-anonymizer";

type ReportType = "transition" | "personal_note" | "parent_meeting";

const reportTypeLabels: Record<ReportType, string> = {
  transition: "מעבר לכיתה א'",
  personal_note: "סוף שנה: מכתב אישי",
  parent_meeting: "שיחת הורים",
};

const reportTypeDescriptions: Record<ReportType, string> = {
  transition: "מכתב המלצה מקצועי מנקודת מבט של גננת, כולל חתימה",
  personal_note: "מכתב אישי, חם וקליל המתמקד באופי הייחודי של הילד/ה",
  parent_meeting: "דוח מובנה עם סקירה התפתחותית, תחומים למעקב והפניות להערכה",
};

interface AIReportGeneratorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  childId: string;
  childName: string;
}

export const AIReportGeneratorModal = ({ open, onOpenChange, childId, childName }: AIReportGeneratorModalProps) => {
  const { toast } = useToast();
  const { profile } = useAuth();
  const [reportType, setReportType] = useState<ReportType>("transition");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [generated, setGenerated] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [content]);

  const generateReport = async () => {
    setLoading(true);
    setContent("");
    setGenerated(false);
    let soFar = "";

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("לא מחובר");

      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/generate-report`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        },
        body: JSON.stringify({
          child_id: childId,
          report_type: reportType,
          teacher_name: profile?.full_name || "הגננת",
        }),
      });

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || "שגיאה ביצירת הדוח");
      }
      if (!resp.body) throw new Error("No response body");

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let textBuffer = "";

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
            const c = parsed.choices?.[0]?.delta?.content;
            if (c) {
              soFar += c;
              setContent(deanonymizeText(soFar, childName.split(" ")[0]));
            }
          } catch {
            textBuffer = line + "\n" + textBuffer;
            break;
          }
        }
      }

      setGenerated(true);
    } catch (e: any) {
      toast({ title: "שגיאה", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    onOpenChange(false);
    setContent("");
    setGenerated(false);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    toast({ title: "הועתק!", description: "הדוח הועתק ללוח." });
  };

  const handlePrint = () => {
    const printWindow = window.open("", "_blank");
    if (printWindow) {
      printWindow.document.write(`
        <!DOCTYPE html>
        <html lang="he" dir="rtl">
        <head>
          <meta charset="UTF-8">
          <style>
            @import url('https://fonts.googleapis.com/css2?family=Heebo:wght@300;400;500;700&display=swap');
            body { font-family: 'Heebo', sans-serif; padding: 40px; color: #333; max-width: 800px; margin: 0 auto; line-height: 1.8; }
            h1, h2, h3 { color: #2563a8; }
            h2 { border-bottom: 1px solid #ddd; padding-bottom: 4px; margin-top: 24px; }
            @media print { body { padding: 20px; } }
          </style>
        </head>
        <body>${content.replace(/\n/g, "<br>")}</body>
        </html>
      `);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => printWindow.print(), 500);
    }
  };

  const renderContent = () => {
    if (!content) return null;

    if (reportType === "parent_meeting") {
      return (
        <div className="space-y-4">
          <div className="prose prose-sm max-w-none [&_p]:my-1.5 text-sm leading-relaxed">
            <ReactMarkdown
              components={{
                h2: ({ children, ...props }) => {
                  const text = String(children);
                  const isReferral = text.includes("הפניות") || text.includes("הערכה מקצועית");
                  const isMonitor = text.includes("מעקב");

                  if (isReferral) {
                    return (
                      <div className="mt-6 rounded-lg border-2 border-warning bg-warning/10 p-4">
                        <h2 className="flex items-center gap-2 text-base font-bold text-warning-foreground border-b border-warning/30 pb-1 mb-2" {...props}>
                          <AlertTriangle className="h-4 w-4 text-warning" />
                          {children}
                        </h2>
                      </div>
                    );
                  }
                  if (isMonitor) {
                    return (
                      <div className="mt-6 rounded-lg border border-muted-foreground/20 bg-muted/50 p-4">
                        <h2 className="text-base font-bold text-muted-foreground border-b border-muted-foreground/20 pb-1 mb-2" {...props}>
                          {children}
                        </h2>
                      </div>
                    );
                  }
                  return (
                    <h2 className="text-base font-bold text-primary border-b border-primary/30 pb-1 mt-6 mb-2" {...props}>
                      {children}
                    </h2>
                  );
                },
              }}
            >
              {content}
            </ReactMarkdown>
          </div>
        </div>
      );
    }

    return (
      <div className="prose prose-sm max-w-none [&_p]:my-1.5 text-sm leading-relaxed">
        <ReactMarkdown>{content}</ReactMarkdown>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            יצירת דוח AI: {childName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-2">
          <Label>סוג הדוח</Label>
          <Select value={reportType} onValueChange={(v) => setReportType(v as ReportType)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.entries(reportTypeLabels) as [ReportType, string][]).map(([key, label]) => (
                <SelectItem key={key} value={key}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{reportTypeDescriptions[reportType]}</p>
        </div>

        {!content && !loading && (
          <Button onClick={generateReport} className="gap-2">
            <Sparkles className="h-4 w-4" />
            יצירת דוח
          </Button>
        )}

        <ScrollArea className="flex-1 min-h-0 max-h-[50vh] px-1">
          {content ? (
            renderContent()
          ) : loading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>יוצר דוח...</span>
            </div>
          ) : null}
          <div ref={endRef} />
        </ScrollArea>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={handleClose}>סגור</Button>
          {generated && (
            <>
              <Button variant="outline" onClick={generateReport} disabled={loading}>יצירה מחדש</Button>
              <Button variant="outline" onClick={handlePrint}>
                <FileText className="h-4 w-4 ml-1" />
                הדפסה / PDF
              </Button>
              <Button onClick={handleCopy}>העתק דוח</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
