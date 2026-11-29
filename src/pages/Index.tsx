import { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { AppLayout } from "@/components/AppLayout";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Calendar, Users, Pencil, Trash2, Star, Mic, MicOff, Search } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { calculateAge, isMaturityCandidate } from "@/lib/child-utils";
import { usePrivacy } from "@/contexts/PrivacyContext";
import { getDeletionNotifications } from "@/lib/retention-utils";
import { RetentionNotifications } from "@/components/RetentionNotifications";
import { ExcelImport } from "@/components/ExcelImport";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import type { Tables } from "@/integrations/supabase/types";

type SchoolYear = Tables<"school_years">;
type Child = any; // children_identity view

const emptyForm = { first_name: "", last_name: "", birth_date: "", notes: "", gender: "" };

const Index = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { maskName } = usePrivacy();
  const [schoolYears, setSchoolYears] = useState<SchoolYear[]>([]);
  const [activeYear, setActiveYear] = useState<SchoolYear | null>(null);
  const [children, setChildren] = useState<Child[]>([]);
  const [newYearName, setNewYearName] = useState("");
  const [yearDialogOpen, setYearDialogOpen] = useState(false);
  const [childDialogOpen, setChildDialogOpen] = useState(false);
  const [editingChild, setEditingChild] = useState<Child | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [childForm, setChildForm] = useState(emptyForm);
  const [notesLiveTranscript, setNotesLiveTranscript] = useState("");

  const onNotesResult = useCallback((transcript: string) => {
    setNotesLiveTranscript(transcript);
  }, []);

  const { isListening: notesListening, isSupported: notesSupported, toggle: toggleNotesRecording } = useSpeechRecognition({
    lang: "he-IL",
    onResult: onNotesResult,
  });

  useEffect(() => {
    if (!notesListening && notesLiveTranscript) {
      setChildForm((prev) => ({ ...prev, notes: (prev.notes ? prev.notes + " " : "") + notesLiveTranscript }));
      setNotesLiveTranscript("");
    }
  }, [notesListening, notesLiveTranscript]);

  const fetchSchoolYears = async () => {
    if (!user) return;
    const { data } = await supabase.from("school_years").select("*").eq("user_id", user.id).order("created_at", { ascending: false });
    if (data) {
      setSchoolYears(data);
      const active = data.find((y) => y.is_active) || data[0] || null;
      setActiveYear(active);
    }
  };

  const fetchChildren = async () => {
    if (!user || !activeYear) return;
    const { data } = await supabase
      .from("children_identity" as any)
      .select("*")
      .eq("user_id", user.id)
      .eq("school_year_id", activeYear.id)
      .order("first_name");
    if (data) setChildren(data);
  };

  useEffect(() => {
    fetchSchoolYears();
  }, [user]);
  useEffect(() => {
    fetchChildren();
  }, [activeYear]);

  const retentionNotifications = getDeletionNotifications(schoolYears);

  const createSchoolYear = async () => {
    if (!user || !newYearName.trim()) return;
    await supabase.from("school_years").update({ is_active: false }).eq("user_id", user.id);
    const { error } = await supabase.from("school_years").insert({ user_id: user.id, name: newYearName.trim(), is_active: true });
    if (error) {
      toast({ title: "שגיאה", description: error.message, variant: "destructive" });
    } else {
      setNewYearName("");
      setYearDialogOpen(false);
      fetchSchoolYears();
    }
  };

  const switchYear = async (year: SchoolYear) => {
    if (!user) return;
    await supabase.from("school_years").update({ is_active: false }).eq("user_id", user.id);
    await supabase.from("school_years").update({ is_active: true }).eq("id", year.id);
    setActiveYear(year);
    fetchSchoolYears();
  };

  const saveChild = async () => {
    if (!user || !activeYear || !childForm.first_name.trim()) return;
    const payload = {
      first_name: childForm.first_name.trim(),
      last_name: childForm.last_name.trim() || null,
      birth_date: childForm.birth_date || null,
      notes: childForm.notes.trim() || null,
      gender: childForm.gender || null,
    };
    if (editingChild) {
      const { error } = await supabase.from("children_identity" as any).update(payload).eq("id", editingChild.id);
      if (error) toast({ title: "שגיאה", description: error.message, variant: "destructive" });
    } else {
      const { error } = await supabase
        .from("children_identity" as any)
        .insert({ user_id: user.id, school_year_id: activeYear.id, ...payload });
      if (error) toast({ title: "שגיאה", description: error.message, variant: "destructive" });
    }
    setChildForm(emptyForm);
    setEditingChild(null);
    setChildDialogOpen(false);
    fetchChildren();
  };

  const deleteChild = async (id: string) => {
    const { error } = await supabase.from("children_identity" as any).delete().eq("id", id);
    if (error) toast({ title: "שגיאה", description: error.message, variant: "destructive" });
    else fetchChildren();
  };

  const openEditChild = (child: Child) => {
    setEditingChild(child);
    setChildForm({
      first_name: child.first_name,
      last_name: child.last_name || "",
      birth_date: child.birth_date || "",
      notes: child.notes || "",
      gender: child.gender || "",
    });
    setChildDialogOpen(true);
  };

  const openNewChild = () => {
    setEditingChild(null);
    setChildForm(emptyForm);
    setChildDialogOpen(true);
  };

  const exportAllData = async () => {
    if (!user) return;
    toast({ title: "מייצא נתונים...", description: "אנא המתן" });

    const { data: allChildren } = await supabase.from("children_identity" as any).select("*").eq("user_id", user.id).order("first_name");
    const { data: allObs } = await supabase
      .from("pedagogical_logs" as any)
      .select("*")
      .eq("user_id", user.id)
      .order("observation_date", { ascending: true });

    const { categoryLabels } = await import("@/lib/categories");

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="he" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <style>
          @import url('https://fonts.googleapis.com/css2?family=Heebo:wght@300;400;500;700&display=swap');
          body { font-family: 'Heebo', sans-serif; padding: 40px; color: #333; max-width: 900px; margin: 0 auto; }
          h1 { color: #2563a8; border-bottom: 2px solid #2563a8; padding-bottom: 8px; }
          h2 { color: #4a7fb5; margin-top: 24px; page-break-before: always; }
          h2:first-of-type { page-break-before: avoid; }
          .meta { color: #666; margin-bottom: 16px; }
          .obs { background: #f8f9fa; padding: 12px; border-radius: 8px; margin: 8px 0; border-right: 3px solid #2563a8; }
          .obs-date { color: #888; font-size: 12px; }
          .cat { display: inline-block; background: #e0e7ff; color: #3b5cb8; padding: 2px 8px; border-radius: 4px; font-size: 12px; }
          .footer { margin-top: 40px; border-top: 1px solid #ddd; padding-top: 16px; color: #888; font-size: 12px; text-align: center; }
          @media print { body { padding: 20px; } h2 { page-break-before: always; } }
        </style>
      </head>
      <body>
        <h1>גיבוי מלא: Gananote</h1>
        <div class="meta">
          <p>תאריך הפקה: ${new Date().toLocaleDateString("he-IL")}</p>
          <p>סה"כ ילדים: ${allChildren?.length || 0} | סה"כ תצפיות: ${allObs?.length || 0}</p>
        </div>
        ${((allChildren || []) as any[])
          .map((child: any) => {
            const childObs = ((allObs || []) as any[]).filter((o: any) => o.child_id === child.id);
            return `
            <h2>${maskName(child.first_name, child.last_name)}</h2>
            ${child.birth_date ? `<p class="meta">תאריך לידה: ${new Date(child.birth_date).toLocaleDateString("he-IL")}</p>` : ""}
            ${
              childObs.length === 0
                ? '<p class="meta">אין תצפיות</p>'
                : childObs
                    .map(
                      (o: any) => `
              <div class="obs">
                <div class="obs-date">${new Date(o.observation_date).toLocaleDateString("he-IL")} <span class="cat">${categoryLabels[o.category] || o.category}</span></div>
                <div>${o.parsed_text || o.original_text}</div>
              </div>
            `
                    )
                    .join("")
            }
          `;
          })
          .join("")}
        <div class="footer">נוצר על ידי Gananote</div>
      </body>
      </html>
    `;

    const w = window.open("", "_blank");
    if (w) {
      w.document.write(htmlContent);
      w.document.close();
      w.focus();
      setTimeout(() => w.print(), 500);
    }
    toast({ title: "הדוח נוצר!", description: "השתמש ב'שמור כ-PDF' בתפריט ההדפסה" });
  };

  return (
    <AppLayout>
      <div className="md:mr-56 space-y-6">
        <RetentionNotifications notifications={retentionNotifications} />

        <div className="flex flex-wrap items-center gap-3">
          <Calendar className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-heading font-semibold">שנת לימודים:</h2>
          <div className="flex flex-wrap gap-2">
            {schoolYears.map((y) => (
              <Button key={y.id} variant={activeYear?.id === y.id ? "default" : "outline"} size="sm" onClick={() => switchYear(y)}>
                {y.name}
              </Button>
            ))}
          </div>
          <Dialog open={yearDialogOpen} onOpenChange={setYearDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm">
                <Plus className="h-4 w-4 ml-1" />
                שנה חדשה
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>שנת לימודים חדשה</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>שם השנה</Label>
                  <Input placeholder="לדוגמה: 2025-2026" value={newYearName} onChange={(e) => setNewYearName(e.target.value)} />
                </div>
                <Button onClick={createSchoolYear} className="w-full">
                  יצירה
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        {schoolYears.length > 0 && (
          <Button variant="outline" size="sm" onClick={exportAllData} className="gap-2">
            ייצוא כל הנתונים ל-PDF
          </Button>
        )}

        {!activeYear ? (
          <Card className="animate-fade-in">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <Calendar className="h-12 w-12 text-muted-foreground mb-4" />
              <p className="text-lg text-muted-foreground">צור שנת לימודים ראשונה כדי להתחיל</p>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-primary" />
                <h2 className="text-lg font-heading font-semibold">ילדים ({children.length})</h2>
              </div>
              <div className="flex gap-2">
                <ExcelImport userId={user!.id} schoolYearId={activeYear.id} onImported={fetchChildren} />
                <Dialog open={childDialogOpen} onOpenChange={setChildDialogOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm" onClick={openNewChild}>
                      <Plus className="h-4 w-4 ml-1" />
                      הוספת ילד/ה
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>{editingChild ? "עריכת ילד/ה" : "הוספת ילד/ה"}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>שם פרטי *</Label>
                        <Input value={childForm.first_name} onChange={(e) => setChildForm({ ...childForm, first_name: e.target.value })} />
                      </div>
                      <div className="space-y-2">
                        <Label>שם משפחה</Label>
                        <Input value={childForm.last_name} onChange={(e) => setChildForm({ ...childForm, last_name: e.target.value })} />
                      </div>
                      <div className="space-y-2">
                        <Label>תאריך לידה</Label>
                        <Input type="date" value={childForm.birth_date} onChange={(e) => setChildForm({ ...childForm, birth_date: e.target.value })} dir="ltr" />
                      </div>
                      <div className="space-y-2">
                        <Label>מין</Label>
                        <Select value={childForm.gender} onValueChange={(val) => setChildForm({ ...childForm, gender: val })}>
                          <SelectTrigger>
                            <SelectValue placeholder="בחר/י" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="boy">ילד</SelectItem>
                            <SelectItem value="girl">ילדה</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>הערות</Label>
                        <div className="relative">
                          <Input
                            value={notesListening ? childForm.notes + (notesLiveTranscript ? " " + notesLiveTranscript : "") : childForm.notes}
                            onChange={(e) => setChildForm({ ...childForm, notes: e.target.value })}
                            disabled={notesListening}
                          />
                          {notesSupported && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className={`absolute left-1 top-1/2 -translate-y-1/2 h-7 w-7 ${notesListening ? "text-destructive animate-pulse" : "text-muted-foreground"}`}
                              onClick={toggleNotesRecording}
                            >
                              {notesListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                            </Button>
                          )}
                        </div>
                        {notesListening && <p className="text-xs text-destructive animate-pulse">מקליט...</p>}
                      </div>
                      <Button onClick={saveChild} className="w-full">
                        {editingChild ? "עדכון" : "הוספה"}
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </div>

            {children.length > 0 && (
              <div className="relative">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input placeholder="חיפוש ילד/ה..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pr-9" />
              </div>
            )}

            {children.length === 0 ? (
              <Card className="animate-fade-in">
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <Users className="h-12 w-12 text-muted-foreground mb-4" />
                  <p className="text-muted-foreground">עדיין לא הוספת ילדים לשנה זו</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {children
                  .filter((child) => {
                    if (!searchQuery.trim()) return true;
                    const q = searchQuery.trim().toLowerCase();
                    const firstName = (child.first_name || "").toLowerCase();
                    const lastName = (child.last_name || "").toLowerCase();
                    const fullName = `${firstName} ${lastName}`.trim();
                    return fullName.includes(q) || firstName.includes(q) || lastName.includes(q);
                  })
                  .map((child) => {
                    const maturity = child.birth_date ? isMaturityCandidate(child.birth_date) : false;
                    const age = child.birth_date ? calculateAge(child.birth_date) : null;
                    const gender = child.gender as string | null;

                    return (
                      <Card
                        key={child.id}
                        className="animate-fade-in hover:shadow-md transition-shadow cursor-pointer"
                        onClick={() => navigate(`/children/${child.id}`)}
                      >
                        <CardHeader className="pb-2">
                          <div className="flex items-start justify-between">
                            <CardTitle className="text-lg flex items-center gap-1">
                              {maskName(child.first_name, child.last_name)}
                              {maturity && (
                                <span className="text-warning" title="ילד/ת בשלות">
                                  <Star className="h-4 w-4 fill-current inline" />*
                                </span>
                              )}
                            </CardTitle>
                            <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEditChild(child)}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => deleteChild(child.id)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                          {(child.birth_date || gender) && (
                            <CardDescription className="space-y-0.5">
                              {gender && <span>{gender === "boy" ? "ילד" : "ילדה"}</span>}
                              {child.birth_date && (
                                <span className={gender ? " block" : ""}>תאריך לידה: {new Date(child.birth_date).toLocaleDateString("he-IL")}</span>
                              )}
                              {age && <span className="block">גיל: {age}</span>}
                            </CardDescription>
                          )}
                        </CardHeader>
                        {(child.notes || maturity) && (
                          <CardContent className="pt-0 space-y-1">
                            {child.notes && <p className="text-sm text-muted-foreground">{child.notes}</p>}
                            {maturity && <p className="text-xs font-medium text-warning">ילד/ת בשלות</p>}
                          </CardContent>
                        )}
                      </Card>
                    );
                  })}
              </div>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
};

export default Index;
