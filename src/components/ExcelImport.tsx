import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Upload, FileSpreadsheet, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import * as XLSX from "xlsx";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 500;

interface ExcelImportProps {
  userId: string;
  schoolYearId: string;
  onImported: () => void;
}

interface ParsedChild {
  first_name: string;
  last_name: string;
  birth_date: string;
}

/**
 * Parse a birth date cell. Israeli files store dates as text in day/month/year
 * order, so text dates are read as D/M/Y first and never as M/D/Y.
 */
function parseBirthDate(val: unknown): string {
  if (!val) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return "";
    return `${val.getFullYear()}-${pad(val.getMonth() + 1)}-${pad(val.getDate())}`;
  }
  const s = String(val).trim();
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) return `${y}-${pad(m)}-${pad(d)}`;
    return "";
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  return "";
}

export const ExcelImport = ({ userId, schoolYearId, onImported }: ExcelImportProps) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [parsed, setParsed] = useState<ParsedChild[]>([]);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // The spreadsheet library has known issues with crafted files, so only small files are accepted.
    if (file.size > MAX_FILE_BYTES) {
      toast({ title: "הקובץ גדול מדי", description: "אפשר לייבא קובץ עד 2MB", variant: "destructive" });
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: "array", cellDates: true });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows: any[] = XLSX.utils.sheet_to_json(ws, { defval: "" });

        if (rows.length > MAX_ROWS) {
          toast({ title: "יותר מדי שורות", description: `אפשר לייבא עד ${MAX_ROWS} ילדים בכל פעם`, variant: "destructive" });
          return;
        }

        if (rows.length === 0) {
          toast({ title: "הקובץ ריק", variant: "destructive" });
          return;
        }

        const normalize = (s: string) =>
          s.replace(/[\s​‌‍﻿ ]/g, "").replace(/['"״׳]/g, "").toLowerCase();
        const findCol = (row: any, patterns: string[]): string | null => {
          const normalizedPatterns = patterns.map(normalize);
          for (const key of Object.keys(row)) {
            const k = normalize(key);
            if (normalizedPatterns.some((p) => k.includes(p) || p.includes(k))) return key;
          }
          return null;
        };

        const sample = rows[0];
        const fnCol = findCol(sample, ["שם פרטי", "first_name", "first name", "שם"]);
        const lnCol = findCol(sample, ["שם משפחה", "last_name", "last name", "משפחה"]);
        const bdCol = findCol(sample, ["תאריך לידה", "birth_date", "birth date", "date of birth", "לידה", "תאריך"]);

        if (!fnCol) {
          toast({
            title: "לא נמצאה עמודת שם פרטי",
            description: "ודא שיש עמודה בשם 'שם פרטי' או 'first_name'",
            variant: "destructive",
          });
          return;
        }

        const children: ParsedChild[] = rows
          .filter((r) => r[fnCol!]?.toString().trim())
          .map((r) => ({
            first_name: r[fnCol!]?.toString().trim() || "",
            last_name: lnCol ? r[lnCol]?.toString().trim() || "" : "",
            birth_date: bdCol ? parseBirthDate(r[bdCol]) : "",
          }))
          .filter((c) => c.first_name);

        setParsed(children);
      } catch (err: any) {
        console.error("Excel parse error:", err);
        toast({ title: "שגיאה בקריאת הקובץ", description: "ודאי שהקובץ תקין ונסי שוב", variant: "destructive" });
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const doImport = async () => {
    if (parsed.length === 0) return;
    setImporting(true);

    try {
      const rows = parsed.map((c) => ({
        user_id: userId,
        school_year_id: schoolYearId,
        first_name: c.first_name,
        last_name: c.last_name || null,
        birth_date: c.birth_date || null,
      }));

      const { error } = await supabase.from("children_identity" as any).insert(rows);
      if (error) throw error;

      toast({ title: "הייבוא הושלם!", description: `${parsed.length} ילדים נוספו בהצלחה` });
      setParsed([]);
      setOpen(false);
      onImported();
    } catch (err: any) {
      console.error("Import error:", err);
      toast({ title: "שגיאה בייבוא", description: "הייבוא לא הושלם. נסי שוב", variant: "destructive" });
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setParsed([]); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <Upload className="h-4 w-4" />
          ייבוא מ-Excel
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>ייבוא ילדים מקובץ Excel/CSV</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            העלה קובץ Excel או CSV עם עמודות: <strong>שם פרטי</strong>, <strong>שם משפחה</strong>, <strong>תאריך לידה</strong>
          </p>

          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleFile} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} className="gap-2 w-full">
            <FileSpreadsheet className="h-4 w-4" />
            בחר קובץ
          </Button>

          {parsed.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm font-medium">נמצאו {parsed.length} ילדים:</p>
              <div className="max-h-60 overflow-y-auto rounded border">
                <table className="w-full text-sm">
                  <thead className="bg-muted sticky top-0">
                    <tr>
                      <th className="p-2 text-right">שם פרטי</th>
                      <th className="p-2 text-right">שם משפחה</th>
                      <th className="p-2 text-right">תאריך לידה</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.map((c, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-2">{c.first_name}</td>
                        <td className="p-2">{c.last_name || "-"}</td>
                        <td className="p-2 dir-ltr">{c.birth_date || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Button onClick={doImport} disabled={importing} className="w-full gap-2">
                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {importing ? "מייבא..." : `ייבא ${parsed.length} ילדים`}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
