import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { DOMAINS } from "@/lib/domains";

type Obs = { category: string; observation_date: string; sentiment?: string | null };

const MIN_RATED = 3;
const TONES = [
  { key: "positive", label: "חיובי", color: "hsl(145 55% 30%)" },
  { key: "neutral", label: "ניטרלי", color: "hsl(0 0% 55%)" },
  { key: "concern", label: "מעורר דאגה", color: "hsl(14 60% 45%)" },
  { key: "unrated", label: "ללא דירוג", color: "hsl(0 0% 82%)" },
] as const;

const monthKey = (iso: string) => iso.slice(0, 7);
const monthLabel = (key: string) =>
  new Date(`${key}-01T00:00:00`).toLocaleDateString("he-IL", { month: "short", year: "2-digit" });
const daysAgo = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);

/** Documentation and tone over time for one child. Shows what was documented, not a verdict on development. */
export const ChildProgress = ({ observations }: { observations: Obs[] }) => {
  const stats = useMemo(() => {
    const byMonth = new Map<string, Record<string, number>>();
    for (const o of observations) {
      const k = monthKey(o.observation_date);
      const row = byMonth.get(k) || { positive: 0, neutral: 0, concern: 0, unrated: 0 };
      const t = o.sentiment === "positive" || o.sentiment === "neutral" || o.sentiment === "concern" ? o.sentiment : "unrated";
      row[t] += 1;
      byMonth.set(k, row);
    }
    const months = [...byMonth.keys()].sort();
    // The chart is drawn left to right, so the order is reversed to put the oldest month on the right, like the table below
    const chart = months.map((k) => ({ month: monthLabel(k), ...byMonth.get(k)! })).reverse();

    const last30 = observations.filter((o) => daysAgo(o.observation_date) <= 30).length;
    const prev30 = observations.filter((o) => daysAgo(o.observation_date) > 30 && daysAgo(o.observation_date) <= 60).length;

    const rated = observations.filter((o) => o.sentiment === "positive" || o.sentiment === "neutral" || o.sentiment === "concern");
    const toneCounts = { positive: 0, neutral: 0, concern: 0 } as Record<string, number>;
    rated.forEach((o) => (toneCounts[o.sentiment as string] += 1));

    const recent = months.slice(-6);
    const grid = DOMAINS.filter((d) => d.categories.length > 0).map((d) => ({
      key: d.key,
      label: d.label,
      cells: recent.map((m) =>
        observations.filter((o) => monthKey(o.observation_date) === m && d.categories.includes(o.category)).length,
      ),
    }));
    return { months, chart, last30, prev30, ratedCount: rated.length, toneCounts, recent, grid };
  }, [observations]);

  if (observations.length === 0) {
    return (
      <section aria-labelledby="progress-title" className="space-y-3">
        <h2 id="progress-title" className="text-lg font-heading font-semibold">התקדמות לאורך זמן</h2>
        <Card className="border-foreground/30">
          <CardContent className="py-6 text-center text-muted-foreground">
            כשייכתבו תצפיות, יופיעו כאן מדדים לפי חודשים.
          </CardContent>
        </Card>
      </section>
    );
  }

  const trend =
    stats.last30 > stats.prev30 ? "יותר מהחודש הקודם" : stats.last30 < stats.prev30 ? "פחות מהחודש הקודם" : "כמו בחודש הקודם";
  const max = Math.max(1, ...stats.grid.flatMap((g) => g.cells));

  return (
    <section aria-labelledby="progress-title" className="space-y-3">
      <h2 id="progress-title" className="text-lg font-heading font-semibold">התקדמות לאורך זמן</h2>

      <div className="grid grid-cols-3 gap-3">
        <Card className="border-foreground/30">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">סך הכול תצפיות</p>
            <p className="text-3xl font-bold">{observations.length}</p>
          </CardContent>
        </Card>
        <Card className="border-foreground/30">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">ב־30 הימים האחרונים</p>
            <p className="text-3xl font-bold">{stats.last30}</p>
            <p className="text-xs text-muted-foreground">{trend}</p>
          </CardContent>
        </Card>
        <Card className="border-foreground/30">
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">חודשים עם תיעוד</p>
            <p className="text-3xl font-bold">{stats.months.length}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-foreground/30">
        <CardContent className="space-y-2 p-4">
          <p className="font-medium">תצפיות לפי חודש וטון</p>
          <div dir="ltr" className="h-56 w-full" role="img" aria-label="תרשים עמודות של מספר התצפיות בכל חודש, לפי טון">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.chart} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {TONES.map((t) => (
                  <Bar key={t.key} dataKey={t.key} name={t.label} stackId="tone" fill={t.color} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          {stats.ratedCount < MIN_RATED ? (
            <p className="text-sm text-muted-foreground">
              עוד אין מספיק תצפיות מדורגות כדי לתאר מגמה בטון ({stats.ratedCount} מתוך {MIN_RATED}).
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              מבין {stats.ratedCount} התצפיות המדורגות: {stats.toneCounts.positive} חיוביות, {stats.toneCounts.neutral} ניטרליות,{" "}
              {stats.toneCounts.concern} מעוררות דאגה.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="border-foreground/30">
        <CardContent className="space-y-2 p-4">
          <p className="font-medium">תיעוד לפי תחום וחודש</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[320px] text-sm">
              <thead>
                <tr>
                  <th className="p-2 text-start font-normal text-muted-foreground">תחום</th>
                  {stats.recent.map((m) => (
                    <th key={m} className="p-2 text-center font-normal text-muted-foreground">
                      {monthLabel(m)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.grid.map((g) => (
                  <tr key={g.key}>
                    <td className="p-2 font-medium">{g.label}</td>
                    {g.cells.map((n, i) => (
                      <td key={i} className="p-1 text-center">
                        <span
                          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-foreground/10"
                          style={{ backgroundColor: n === 0 ? "transparent" : `hsl(41 68% ${95 - Math.round((n / max) * 28)}%)` }}
                        >
                          {n === 0 ? "·" : n}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground">
        המדדים מראים כמה תועד ובאיזה טון, ולא מעריכים את ההתפתחות. הטון נקבע על ידי AI או על ידך, והוא אינו אבחנה. היעדר תיעוד אינו
        מעיד על קושי התפתחותי.
      </p>
    </section>
  );
};
