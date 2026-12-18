/** Reine Logik der Vault-Übersicht (Wissen, rechte Spalte ohne Auswahl). */
export interface OvNote { path: string; title: string; mtime: number; type: string | null; status: string | null; prioritaet: string | null }
export interface OvEdge { source: string; target: string }
export interface Overview {
  total: number; today: number; week: number;
  offen: OvNote[]; offenTotal: number;
  verwaist: OvNote[]; verwaistTotal: number;
  ohneType: OvNote[]; ohneTypeTotal: number;
}

const DAY = 86_400_000;
const PRIO: Record<string, number> = { hoch: 0, high: 0, mittel: 1, medium: 1, niedrig: 2, low: 2 };
const prioRank = (p: string | null) => (p == null ? 9 : PRIO[p.toLowerCase()] ?? 5);

export function startOfDay(now: number): number { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); }

export function buildOverview(notes: OvNote[], edges: OvEdge[], now: number, limits = { offen: 6, beispiele: 5 }): Overview {
  const linked = new Set<string>();
  for (const e of edges) if (e.source !== e.target) linked.add(e.target);
  const day0 = startOfDay(now);
  const byNew = (a: OvNote, b: OvNote) => b.mtime - a.mtime;
  const offen = notes.filter((n) => n.status?.toLowerCase() === "aktiv").sort((a, b) => prioRank(a.prioritaet) - prioRank(b.prioritaet) || byNew(a, b));
  const verwaist = notes.filter((n) => !linked.has(n.path) && !n.path.toLowerCase().split("/").includes("daily")).sort(byNew);
  const ohneType = notes.filter((n) => !n.type).sort(byNew);
  return {
    total: notes.length,
    today: notes.filter((n) => n.mtime >= day0).length,
    week: notes.filter((n) => n.mtime >= now - 7 * DAY).length,
    offen: offen.slice(0, limits.offen), offenTotal: offen.length,
    verwaist: verwaist.slice(0, limits.beispiele), verwaistTotal: verwaist.length,
    ohneType: ohneType.slice(0, limits.beispiele), ohneTypeTotal: ohneType.length,
  };
}

/** Frontmatter-Wert → kurzer String oder null (leer/Objekt zählt als fehlend). */
export function propStr(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return null;
}
