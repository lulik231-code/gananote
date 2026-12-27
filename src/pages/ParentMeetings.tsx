import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowRight, Loader2, Pencil, ShieldCheck, Trash2, Save } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { anonymizeText, deanonymizeText } from "@/lib/pii-anonymizer";
import { Illustration } from "@/components/Illustration";
import { useIsArchiveYear } from "@/hooks/use-archive";
import { ArchiveNotice } from "@/components/ArchiveNotice";

type Child = { id: string; first_name: string; last_name: string | null; school_year_id?: string };
type Note = { id: string; meeting_date: string; summary: string; follow_up: string | null };

const MAX_SUMMARY = 8000;
const MAX_FOLLOW_UP = 4000;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fmt = (iso: string) => new Date(iso).toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });
// The table appears only after the database change is applied
const isMissingTable = (e: any) => e?.code === "42P01" || e?.code === "PGRST205" || /does not exist|schema cache/i.test(e?.message || "");

const ParentMeetings = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { toast } = useToast();
  const { maskName } = usePrivacy();
  const [child, setChild] = useState<Child | null>(null);
  const isArchive = useIsArchiveYear(child?.school_year_id);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [failed, setFailed] = useState(false);

  const [date, setDate] = useState(today());
  const [summary, setSummary] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [saving, setSaving] = useState(false);

  const [editId, setEditId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [editFollowUp, setEditFollowUp] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setFailed(false);
    const { data: kid } = await supabase.from("children_identity" as any).select("id, first_name, last_name, school_year_id").eq("id", id).single();
    if (kid) setChild(kid as unknown as Child);
    const { data, error } = await supabase
      .from("parent_meeting_notes" as any)
      .select("id, meeting_date, summary, follow_up")
      .eq("child_id", id)
      .order("meeting_date", { ascending: false });
    if (error) {
      if (isMissingTable(error)) setUnavailable(true);
      else {
        console.error("Load meeting notes error:", error);
        setFailed(true);
      }
    } else {
      setNotes((data || []) as unknown as Note[]);
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const show = (text: string | null) => (text && child ? deanonymizeText(text, child.first_name) : text || "");
  const hide = (text: string) => (child ? anonymizeText(text.trim(), child.first_name, child.last_name) : text.trim());

  const add = async () => {
    if (!child || !user || !summary.trim() || saving) return;
    setSaving(true);
    const { error } = await supabase.from("parent_meeting_notes" as any).insert({
      child_id: child.id,
      meeting_date: date,
      summary: hide(summary),
      follow_up: followUp.trim() ? hide(followUp) : null,
    });
    setSaving(false);
    if (error) {
      console.error("Save meeting note error:", error);
      toast({ title: "הרישום לא נשמר", description: "נסי שוב בעוד רגע. הטקסט שכתבת נשאר במקומו.", variant: "destructive" });
      return;
    }
    toast({ title: "נשמר", description: "הרשמים משיחת ההורים נשמרו" });
    setSummary("");
    setFollowUp("");
    setDate(today());
    load();
  };

  const startEdit = (n: Note) => {
    setEditId(n.id);
    setEditDate(n.meeting_date);
    setEditSummary(show(n.summary));
    setEditFollowUp(show(n.follow_up));
  };

  const saveEdit = async () => {
    if (!editId || !editSummary.trim() || saving) return;
    setSaving(true);
    const { error } = await supabase
      .from("parent_meeting_notes" as any)
      .update({
        meeting_date: editDate,
        summary: hide(editSummary),
        follow_up: editFollowUp.trim() ? hide(editFollowUp) : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", editId);
    setSaving(false);
    if (error) {
      console.error("Update meeting note error:", error);
      toast({ title: "השינוי לא נשמר", description: "נסי שוב בעוד רגע.", variant: "destructive" });
      return;
    }
    setEditId(null);
    load();
  };

  const confirmDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from("parent_meeting_notes" as any).delete().eq("id", deleteId);
    setDeleteId(null);
    if (error) {
      console.error("Delete meeting note error:", error);
      toast({ title: "לא הצלחנו למחוק", description: "נסי שוב בעוד רגע.", variant: "destructive" });
      return;
    }
    load();
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center gap-3">
          <Link to={`/children/${id}`} aria-label="חזרה לכרטיס הילד">
            <Button variant="ghost" size="icon" className="h-11 w-11">
              <ArrowRight className="h-5 w-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-heading font-bold">שיחות הורים</h1>
            {child && <p className="text-muted-foreground">{maskName(child.first_name, child.last_name)}</p>}
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-foreground/20 p-3 text-sm">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            הרשמים נשמרים רק אצלך ואינם נשלחים לשירות הבינה המלאכותית. שם הילד/ה מוסתר בעת השמירה. כדאי לא לכתוב כאן פרטים מזהים
            של ההורים.
          </p>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-muted-foreground" role="status">
            <Loader2 className="h-5 w-5 animate-spin" />
            טוענת...
          </div>
        ) : unavailable ? (
          <Card className="border-gold">
            <CardContent className="p-6">
              <p className="font-medium">העמוד הזה עוד לא הופעל במסד הנתונים.</p>
              <p className="text-sm text-muted-foreground">אחרי שהשינוי במסד יאושר ויופעל, אפשר יהיה לכתוב כאן.</p>
            </CardContent>
          </Card>
        ) : failed ? (
          <Card className="border-foreground/30">
            <CardContent className="space-y-3 p-6">
              <p>לא הצלחנו לטעון את הרשמים כרגע.</p>
              <Button variant="outline" className="h-11" onClick={() => { setLoading(true); load(); }}>
                נסי שוב
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {isArchive && <ArchiveNotice />}
            {!isArchive && (
            <Card className="border-foreground/30">
              <CardHeader>
                <CardTitle className="text-lg">רשמים משיחה חדשה</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1">
                  <Label htmlFor="meet-date">תאריך השיחה</Label>
                  <Input id="meet-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-11 max-w-[12rem]" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="meet-summary">מה סוכם בשיחה</Label>
                  <Textarea
                    id="meet-summary"
                    rows={5}
                    maxLength={MAX_SUMMARY}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    className="text-base"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="meet-follow">המשך ומשימות (לא חובה)</Label>
                  <Textarea
                    id="meet-follow"
                    rows={3}
                    maxLength={MAX_FOLLOW_UP}
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                    placeholder="למשל: לעקוב אחרי הקשב בעוד חודש, לשלוח להורים סיכום"
                    className="text-base"
                  />
                </div>
                <Button onClick={add} disabled={!summary.trim() || saving} className="h-12 gap-2">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  שמירת הרשמים
                </Button>
              </CardContent>
            </Card>
            )}

            <section className="space-y-3" aria-label="שיחות קודמות">
              <h2 className="text-lg font-heading font-semibold">שיחות קודמות</h2>
              {notes.length === 0 ? (
                <Card className="border-foreground/30">
                  <CardContent className="py-6 text-center text-muted-foreground">
                    <Illustration name="empty-journal" className="mx-auto mb-2 h-28 w-auto" />
                    עדיין לא נכתבו רשמים משיחות הורים.
                  </CardContent>
                </Card>
              ) : (
                notes.map((n) => (
                  <Card key={n.id} className="border-foreground/30">
                    <CardContent className="space-y-2 p-4">
                      {editId === n.id ? (
                        <div className="space-y-3">
                          <Input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="h-11 max-w-[12rem]" aria-label="תאריך השיחה" />
                          <Textarea rows={5} maxLength={MAX_SUMMARY} value={editSummary} onChange={(e) => setEditSummary(e.target.value)} className="text-base" aria-label="מה סוכם" />
                          <Textarea rows={3} maxLength={MAX_FOLLOW_UP} value={editFollowUp} onChange={(e) => setEditFollowUp(e.target.value)} className="text-base" aria-label="המשך ומשימות" />
                          <div className="flex gap-2">
                            <Button onClick={saveEdit} disabled={!editSummary.trim() || saving} className="h-11">שמירה</Button>
                            <Button variant="outline" onClick={() => setEditId(null)} className="h-11">ביטול</Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium">{fmt(n.meeting_date)}</p>
                            <div className="flex">
                              <Button variant="ghost" size="icon" className="h-11 w-11" aria-label="עריכה" disabled={isArchive} onClick={() => startEdit(n)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive" aria-label="מחיקה" disabled={isArchive} onClick={() => setDeleteId(n.id)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                          <p className="whitespace-pre-wrap text-base">{show(n.summary)}</p>
                          {n.follow_up && (
                            <div className="rounded-md bg-accent/50 p-3 text-sm">
                              <span className="font-medium">המשך: </span>
                              <span className="whitespace-pre-wrap">{show(n.follow_up)}</span>
                            </div>
                          )}
                        </>
                      )}
                    </CardContent>
                  </Card>
                ))
              )}
            </section>
          </>
        )}

        <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>למחוק את הרשמים משיחה זו?</AlertDialogTitle>
              <AlertDialogDescription>המחיקה סופית ואי אפשר לשחזר.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-11">ביטול</AlertDialogCancel>
              <AlertDialogAction className="h-11" onClick={confirmDelete}>מחיקה</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AppLayout>
  );
};

export default ParentMeetings;
