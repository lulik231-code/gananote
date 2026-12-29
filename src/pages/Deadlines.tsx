import { useEffect, useState, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { CalendarClock, Plus, Trash2, Info, Mail, Clock, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format, differenceInDays, parseISO } from "date-fns";
import { he } from "date-fns/locale";
import { cn } from "@/lib/utils";
import type { Tables } from "@/integrations/supabase/types";

type SchoolYear = Tables<"school_years">;

interface Deadline {
  id: string;
  user_id: string;
  school_year_id: string;
  title: string;
  deadline_date: string | null;
  is_predefined: boolean;
  predefined_key: string | null;
  reminder_time: string;
  email_reminders_enabled: boolean;
  created_at: string;
  updated_at: string;
}

const PREDEFINED_DEADLINES = [
  { key: "shefach", title: "טפסי מוכנות שפ״ח (שירות פסיכולוגי)" },
  { key: "supervisor", title: "מועדי חתימת מפקחת" },
  { key: "eligibility", title: "ועדת זכאות ואפיון" },
  { key: "multipro", title: "ועדה רב מקצועית" },
];

const Deadlines = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [activeYear, setActiveYear] = useState<SchoolYear | null>(null);
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [loading, setLoading] = useState(true);
  const [customTitle, setCustomTitle] = useState("");
  const [reminderTime, setReminderTime] = useState("14:00");
  const [emailReminders, setEmailReminders] = useState(true);

  useEffect(() => {
    if (!user) return;
    const loadYear = async () => {
      const { data } = await supabase
        .from("school_years")
        .select("*")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .maybeSingle();
      setActiveYear(data);
    };
    loadYear();
  }, [user]);

  useEffect(() => {
    if (!user || !activeYear) {
      setLoading(false);
      return;
    }
    const load = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("deadlines")
        .select("*")
        .eq("user_id", user.id)
        .eq("school_year_id", activeYear.id)
        .order("deadline_date", { ascending: true, nullsFirst: false });

      if (error) {
        console.error(error);
        setLoading(false);
        return;
      }

      let existing = (data || []) as Deadline[];

      const missingPredefined = PREDEFINED_DEADLINES.filter((p) => !existing.find((d) => d.predefined_key === p.key));

      if (missingPredefined.length > 0) {
        const inserts = missingPredefined.map((p) => ({
          user_id: user.id,
          school_year_id: activeYear.id,
          title: p.title,
          is_predefined: true,
          predefined_key: p.key,
        }));
        const { data: newData } = await supabase.from("deadlines").insert(inserts).select("*");
        if (newData) existing = [...existing, ...(newData as Deadline[])];
      }

      if (existing.length > 0) {
        setReminderTime(existing[0].reminder_time || "14:00");
        setEmailReminders(existing[0].email_reminders_enabled);
      }

      setDeadlines(existing);
      setLoading(false);
    };
    load();
  }, [user, activeYear]);

  const updateDeadlineDate = async (id: string, date: Date | undefined) => {
    const dateStr = date ? format(date, "yyyy-MM-dd") : null;
    const { error } = await supabase.from("deadlines").update({ deadline_date: dateStr }).eq("id", id);
    if (error) {
      toast({ title: "שגיאה", description: "לא ניתן לעדכן תאריך", variant: "destructive" });
      return;
    }
    setDeadlines((prev) => prev.map((d) => (d.id === id ? { ...d, deadline_date: dateStr } : d)));
    toast({ title: "תאריך עודכן" });
  };

  const addCustomDeadline = async () => {
    if (!customTitle.trim() || !user || !activeYear) return;
    const { data, error } = await supabase
      .from("deadlines")
      .insert({ user_id: user.id, school_year_id: activeYear.id, title: customTitle.trim(), is_predefined: false })
      .select("*")
      .single();
    if (error) {
      toast({ title: "שגיאה", description: "לא ניתן להוסיף", variant: "destructive" });
      return;
    }
    setDeadlines((prev) => [...prev, data as Deadline]);
    setCustomTitle("");
    toast({ title: "מועד חדש נוסף" });
  };

  const deleteDeadline = async (id: string) => {
    await supabase.from("deadlines").delete().eq("id", id);
    setDeadlines((prev) => prev.filter((d) => d.id !== id));
    toast({ title: "מועד נמחק" });
  };

  const updateReminderSettings = async () => {
    if (!user || deadlines.length === 0) return;
    const ids = deadlines.map((d) => d.id);
    await supabase
      .from("deadlines")
      .update({ reminder_time: reminderTime, email_reminders_enabled: emailReminders })
      .in("id", ids);
    setDeadlines((prev) => prev.map((d) => ({ ...d, reminder_time: reminderTime, email_reminders_enabled: emailReminders })));
    toast({ title: "הגדרות תזכורות עודכנו" });
  };

  const timelineDeadlines = useMemo(
    () =>
      deadlines
        .filter((d) => d.deadline_date)
        .sort((a, b) => new Date(a.deadline_date!).getTime() - new Date(b.deadline_date!).getTime()),
    [deadlines]
  );

  const getUrgencyInfo = (dateStr: string) => {
    const days = differenceInDays(parseISO(dateStr), new Date());
    if (days < 0) return { label: "עבר", color: "bg-muted text-muted-foreground", dotClass: "bg-muted-foreground", pulse: false };
    if (days <= 7) return { label: `${days} ימים`, color: "bg-destructive/10 text-destructive", dotClass: "bg-destructive", pulse: true };
    if (days <= 30) return { label: `${days} ימים`, color: "bg-warning/10 text-warning-foreground", dotClass: "bg-warning", pulse: false };
    return { label: `${days} ימים`, color: "bg-muted text-muted-foreground", dotClass: "bg-muted-foreground", pulse: false };
  };

  if (!activeYear) {
    return (
      <AppLayout>
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <CalendarClock className="h-16 w-16 text-muted-foreground mb-4" />
          <h1 className="text-2xl font-heading font-bold mb-2">מועדים וועדות שנתיים</h1>
          <p className="text-muted-foreground">יש ליצור שנת לימודים פעילה תחילה, בדף הילדים.</p>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-heading font-bold flex items-center gap-2">
            <CalendarClock className="h-6 w-6" strokeWidth={1.5} />
            יומן: מועדים וועדות שנתיים
          </h1>
          <p className="text-muted-foreground text-sm mt-1">{activeYear.name}: ניהול מועדי יעד, ועדות ותזכורות</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">מועדי יעד קבועים</CardTitle>
                <CardDescription>הגדירו תאריכים לאירועי השנה הקבועים</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {deadlines
                  .filter((d) => d.is_predefined)
                  .map((deadline) => (
                    <DeadlineRow key={deadline.id} deadline={deadline} onDateChange={updateDeadlineDate} onDelete={null} />
                  ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">מועדים מותאמים אישית</CardTitle>
                <CardDescription>הוסיפו מועדים נוספים לפי הצורך</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {deadlines
                  .filter((d) => !d.is_predefined)
                  .map((deadline) => (
                    <DeadlineRow key={deadline.id} deadline={deadline} onDateChange={updateDeadlineDate} onDelete={deleteDeadline} />
                  ))}
                <div className="flex gap-2 pt-2">
                  <Input
                    placeholder="שם המועד החדש..."
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addCustomDeadline()}
                    className="flex-1"
                  />
                  <Button onClick={addCustomDeadline} disabled={!customTitle.trim()}>
                    <Plus className="h-4 w-4 ml-1" />
                    הוספה
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <Mail className="h-5 w-5 text-primary" />
                  התראות ותזכורות
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-2 flex-1">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <Label htmlFor="reminder-time">שעה מועדפת לתזכורות</Label>
                  </div>
                  <Input
                    id="reminder-time"
                    type="time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    className="w-32 text-center"
                    dir="ltr"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-muted-foreground" />
                    <Label htmlFor="email-toggle">שליחת תזכורות לכתובת המייל הרשומה</Label>
                  </div>
                  <Switch id="email-toggle" checked={emailReminders} onCheckedChange={setEmailReminders} />
                </div>

                <Button variant="outline" className="w-full" onClick={updateReminderSettings}>
                  שמור הגדרות תזכורות
                </Button>

                <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 p-3">
                  <Info className="h-4 w-4 text-primary mt-0.5 shrink-0" />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    תזכורות שבועיות נשלחות מרגע הגדרת התאריך. תזכורות יומיות מופעלות 7 ימים לפני מועד היעד.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-1">
            <Card className="sticky top-20">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5 text-warning" />
                  ציר זמן: מועדים קרובים
                </CardTitle>
              </CardHeader>
              <CardContent>
                {timelineDeadlines.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">טרם הוגדרו תאריכים למועדי יעד</p>
                ) : (
                  <div className="relative space-y-0">
                    <div className="absolute right-3 top-2 bottom-2 w-0.5 bg-border" />
                    {timelineDeadlines.map((d) => {
                      const urgency = getUrgencyInfo(d.deadline_date!);
                      return (
                        <div key={d.id} className="relative flex items-start gap-3 py-3">
                          <div
                            className={cn(
                              "relative z-10 h-6 w-6 rounded-full border-2 border-background flex items-center justify-center shrink-0",
                              urgency.dotClass
                            )}
                          >
                            {urgency.pulse && <span className="absolute inset-0 rounded-full bg-destructive animate-ping opacity-40" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{d.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {format(parseISO(d.deadline_date!), "dd MMMM yyyy", { locale: he })}
                            </p>
                            <Badge variant="outline" className={cn("mt-1 text-xs", urgency.color)}>
                              {urgency.label}
                            </Badge>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </AppLayout>
  );
};

const DeadlineRow = ({
  deadline,
  onDateChange,
  onDelete,
}: {
  deadline: Deadline;
  onDateChange: (id: string, date: Date | undefined) => void;
  onDelete: ((id: string) => void) | null;
}) => {
  const selectedDate = deadline.deadline_date ? parseISO(deadline.deadline_date) : undefined;

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium truncate">{deadline.title}</p>
      </div>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={cn("min-w-[140px] justify-start text-right", !selectedDate && "text-muted-foreground")}
          >
            <CalendarClock className="h-4 w-4 ml-1" />
            {selectedDate ? format(selectedDate, "dd/MM/yyyy") : "בחרו תאריך"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selectedDate}
            onSelect={(date) => onDateChange(deadline.id, date)}
            initialFocus
            className={cn("p-3 pointer-events-auto")}
          />
        </PopoverContent>
      </Popover>
      {onDelete && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-destructive hover:text-destructive"
              onClick={() => onDelete(deadline.id)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>מחיקה</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
};

export default Deadlines;
