// Datenmodell der Halle: Typen der Live-Lage (/api/live) und kleine reine Helfer. Keine Fake-Daten, nur Ableitungen.
import type { AttentionItem, Task } from "./types";
import { dueInfo, orderCards, prioOf } from "./task-order";

export interface Ev { ts: number; tool: string; target: string }
export type SStatus = "arbeitet" | "wartet" | "ruhig";
export interface Sub { id: string; type: string; description: string; model: string; status: SStatus; finished: boolean; lastTs: number; events: Ev[]; activity: number[] }
export interface Session { id: string; project: string; title: string; /** Sessionname aus der App (custom-title), leer wenn keiner vergeben */ name?: string; model: string; status: SStatus; lastTs: number; outTokens: number; events: Ev[]; activity: number[]; profile: number[]; profileSpan: number; subs: Sub[] }
export interface Touch { path: string; ts: number; tool: string; by: string }
export interface Live { now: number; sessions: Session[]; touches: Touch[] }

export type Kind = "lesen" | "schreiben" | "shell" | "delegieren" | "sonst";
export const kindOf = (t: string): Kind => (/^(Read|Grep|Glob|WebFetch|WebSearch|NotebookRead)$/.test(t) ? "lesen" : /^(Edit|Write|NotebookEdit|MultiEdit)$/.test(t) ? "schreiben" : /^(Bash|PowerShell)$/.test(t) ? "shell" : /^(Agent|Task|Skill|SendMessage)$/.test(t) ? "delegieren" : "sonst");

export type ExitId = "bash" | "read" | "write";
export const EXITS: { id: ExitId; label: string; kind: Kind }[] = [
  { id: "bash", label: "BASH", kind: "shell" },
  { id: "read", label: "READ", kind: "lesen" },
  { id: "write", label: "WRITE", kind: "schreiben" },
];
export const exitOf = (t: string): ExitId | null => { const k = kindOf(t); return k === "shell" ? "bash" : k === "lesen" ? "read" : k === "schreiben" ? "write" : null; };

/** Kurz-Tag für die Werkzeugliste: BASH/READ/WRITE, sonst gekürzter Werkzeugname. */
export const tagOf = (t: string): string => {
  const e = exitOf(t);
  if (e) return e.toUpperCase();
  if (/^mcp__/.test(t)) return "MCP";
  return t.replace(/[^A-Za-z]/g, "").slice(0, 5).toUpperCase() || "–";
};

/** App-interne Werkzeuge (Claude-Desktop-App, `mcp__ccd_…`) sind Rauschen und erscheinen in keiner Werkzeugliste. */
export const isInternalTool = (t: string): boolean => /^mcp__ccd_/.test(t);
/** `mcp__server__tool` kurz als „server:tool“; andere Namen bleiben unverändert. */
export const mcpName = (t: string): string => { const m = /^mcp__(.+?)__(.+)$/.exec(t); return m ? `${m[1]}:${m[2]}` : t; };

export const fmtAge = (sec: number): string => { const s = Math.max(0, Math.floor(sec)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`; };
export const shortNum = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mio` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

/** Gleiche aufeinanderfolgende Aufrufe (gleiches Werkzeug + Ziel) zu einer Zeile mit Zähler bündeln; interne Werkzeuge fallen weg. */
export function groupEv(ev: Ev[]): (Ev & { n: number })[] {
  const out: (Ev & { n: number })[] = [];
  for (const e of ev) { if (isInternalTool(e.tool)) continue; const l = out[out.length - 1]; if (l && l.tool === e.tool && l.target === e.target) l.n++; else out.push({ ...e, n: 1 }); }
  return out;
}

/** Takt: Werkzeugaufrufe aller Sessions in den letzten 60 s (12 Buckets à 5 s). */
export const taktOf = (sessions: Session[]): number => sessions.reduce((t, s) => t + s.activity.slice(-12).reduce((a, b) => a + b, 0), 0);
export const sessionTakt = (s: Session): number => s.activity.slice(-12).reduce((a, b) => a + b, 0);

/** Nächste „glatte“ Skalenobergrenze ≥ v (1-2-5-Reihe), mindestens min. */
export function niceMax(v: number, min = 1): number {
  const x = Math.max(v, min);
  const p = 10 ** Math.floor(Math.log10(x));
  for (const m of [1, 2, 5, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}

/** Subagent: angekommen = fertig gemeldet, sonst unterwegs (Sammelplatz-Zählung). */
export const subCounts = (subs: Sub[]) => ({ angekommen: subs.filter((s) => s.finished).length, unterwegs: subs.filter((s) => !s.finished).length });

/** Das Alter jedes Eintrags in Sekunden gegen eine (Server-)Uhr. */
export const ageSec = (nowMs: number, ts: number) => Math.max(0, (nowMs - ts) / 1000);

/** Höchstens drei Sessions für Detail A/B/C: arbeitend zuerst, dann nach letzter Aktivität. */
export function topSessions(sessions: Session[], n = 3): Session[] {
  const rank = { arbeitet: 0, wartet: 1, ruhig: 2 } as const;
  return [...sessions].sort((a, b) => rank[a.status] - rank[b.status] || b.lastTs - a.lastTs).slice(0, n);
}

/** Anzeigename einer Session: vergebener Name, sonst der Projektordner ohne Laufwerks-Präfix ("C--ai-nexus" → "ai-nexus"). */
export const sessionLabel = (s: { name?: string; project: string }): string => s.name?.trim() || s.project.replace(/^[A-Za-z]--/, "").replace(/^-+/, "") || s.project;

/** „Braucht dich“: offene Aufgaben, die heute oder früher fällig sind. Die ID enthält das Datum, damit eine verschobene Frist wieder auftaucht. */
export function dueAttention(tasks: Task[], now: number): AttentionItem[] {
  const out: AttentionItem[] = [];
  for (const t of tasks) {
    if (t.status !== "offen" || !t.due) continue;
    const d = dueInfo(t.due, now);
    if (!d || (!d.today && !d.overdue)) continue;
    out.push({
      id: `due-${t.id}-${t.due}`, kind: "Aufgabe", title: `${d.overdue ? "Überfällig" : "Heute fällig"}: ${t.title}`,
      meta: `Aufgabe · ${d.overdue ? d.text : "fällig heute"}${t.prio && t.prio !== "mittel" ? ` · Priorität ${t.prio}` : ""}`,
      at: t.updated ?? t.created, action: { type: "view", view: "aufgaben", task: t.id },
    });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

export interface NextUpItem { id: string; title: string; mark: string; overdue: boolean; today: boolean; prio: "hoch" | "mittel" | "niedrig" }
/** „Als Nächstes“: bis zu `limit` offene eigene, nicht delegierte Aufgaben in der Reihenfolge des Boards (überfällig → Priorität → Fälligkeit). */
export function nextUp(tasks: Task[], now: number, limit = 3): NextUpItem[] {
  const mine = tasks.filter((t) => t.status === "offen" && t.assignee === "Nutzer" && !t.delegation).map((t) => ({ t, prio: t.prio, due: t.due, updated: t.updated ?? t.created }));
  return orderCards(mine, now).slice(0, limit).map(({ t }) => {
    const d = dueInfo(t.due, now);
    return { id: t.id, title: t.title, mark: !d ? "" : d.today ? "heute fällig" : d.overdue ? "überfällig" : d.text, overdue: !!d?.overdue, today: !!d?.today, prio: prioOf(t.prio) };
  });
}
