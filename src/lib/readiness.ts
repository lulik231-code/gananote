/**
 * Readiness for first grade, computed from the teacher's own observations.
 *
 * Each observation carries a sentiment (positive / neutral / concern) assigned by AI.
 * A domain only gets a level once it has enough rated observations; otherwise it is
 * reported as "insufficient" instead of showing a made-up number.
 */

export type Sentiment = "positive" | "neutral" | "concern";
export type Level = "ready" | "on_track" | "needs_attention" | "insufficient";

export interface ReadinessObservation {
  category: string;
  sentiment?: Sentiment | null;
}

export const MIN_RATED_OBSERVATIONS = 3;

export const DOMAINS = [
  { key: "literacy", label: "אוריינות", categories: ["literacy", "language"] },
  { key: "math", label: "חשבון", categories: ["math"] },
  { key: "emotional", label: "בשלות רגשית", categories: ["emotional", "social"] },
] as const;

export const levelLabels: Record<Level, string> = {
  ready: "מוכן",
  on_track: "בדרך",
  needs_attention: "דורש תשומת לב",
  insufficient: "אין מספיק מידע",
};

export interface DomainResult {
  key: string;
  label: string;
  level: Level;
  /** Observations in this domain that have a sentiment. */
  rated: number;
  /** All observations in this domain. */
  total: number;
  /** 0..1 share of positive (and half of neutral) observations, null when insufficient. */
  ratio: number | null;
}

export interface ReadinessResult {
  domains: DomainResult[];
  overall: Level;
  /** Labels of domains that do not yet have enough rated observations. */
  missingDomains: string[];
  /** Observations (all domains) still waiting for an AI sentiment. */
  unrated: number;
}

const rank: Record<Exclude<Level, "insufficient">, number> = { ready: 2, on_track: 1, needs_attention: 0 };

export function assessDomain(
  obs: ReadinessObservation[],
  def: { key: string; label: string; categories: readonly string[] }
): DomainResult {
  const inDomain = obs.filter((o) => def.categories.includes(o.category));
  const rated = inDomain.filter((o) => o.sentiment === "positive" || o.sentiment === "neutral" || o.sentiment === "concern");

  if (rated.length < MIN_RATED_OBSERVATIONS) {
    return { key: def.key, label: def.label, level: "insufficient", rated: rated.length, total: inDomain.length, ratio: null };
  }

  const positive = rated.filter((o) => o.sentiment === "positive").length;
  const neutral = rated.filter((o) => o.sentiment === "neutral").length;
  const concern = rated.filter((o) => o.sentiment === "concern").length;
  const ratio = (positive + 0.5 * neutral) / rated.length;
  const concernShare = concern / rated.length;

  let level: Level;
  if (concernShare >= 0.34 || ratio < 0.5) level = "needs_attention";
  else if (ratio >= 0.75 && concernShare <= 0.15) level = "ready";
  else level = "on_track";

  return { key: def.key, label: def.label, level, rated: rated.length, total: inDomain.length, ratio };
}

export function assessReadiness(obs: ReadinessObservation[]): ReadinessResult {
  const domains = DOMAINS.map((d) => assessDomain(obs, d));
  const known = domains.filter((d) => d.level !== "insufficient") as (DomainResult & { level: Exclude<Level, "insufficient"> })[];
  const missingDomains = domains.filter((d) => d.level === "insufficient").map((d) => d.label);

  let overall: Level;
  if (known.length === 0) {
    overall = "insufficient";
  } else {
    const worst = known.reduce((a, b) => (rank[b.level] < rank[a.level] ? b : a)).level;
    // "Ready" is only claimed when every domain has enough information.
    overall = worst === "ready" && missingDomains.length > 0 ? "on_track" : worst;
  }

  const relevant = new Set<string>(DOMAINS.flatMap((d) => [...d.categories]));
  const unrated = obs.filter((o) => relevant.has(o.category) && !o.sentiment).length;

  return { domains, overall, missingDomains, unrated };
}
