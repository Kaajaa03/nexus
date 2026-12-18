// Mannschaft: reine Logik der Stückliste (Zeilen, Alter, Laufweg). Ohne DOM, getestet in server/src/mannschaft.test.ts.
import { decayFactor, mixHex } from "./nachleuchten";
import type { PcAgent, PcIssue, PcOverview, PcRun } from "./pc";

export interface CrewRun { id: string; ts: number; durationMs: number | null; description: string; model: string; session: string; project: string; outTokens: number }
export interface CrewNow { id: string; description: string; model: string; status: "arbeitet" | "wartet"; lastTs: number; session: string; project: string }
export interface CrewHint { agent: string; count: number; evidence: string; last: number }
export interface CrewAgent {
  name: string; defined: boolean; description: string; model: string | null; tools: string[];
  uses: number; lastTs: number | null; medianDurationMs: number | null; outTokens: number; inTokens: number;
  models: { model: string; uses: number }[]; runs: CrewRun[]; now: CrewNow[]; opusUses: number; hint: CrewHint | null;
}
export interface CrewReport {
  generatedAt: number; windowDays: number;
  dir: { path: string; exists: boolean; note: string | null };
  agents: CrewAgent[]; totals: { defined: number; uses: number; running: number }; hints: CrewHint[];
}

export type RowStatus = "arbeitet" | "bereit" | "pausiert" | "Fehler";
export interface Row {
  key: string; group: "local" | "pc"; pos: string; name: string; depth: number; role: string; model: string;
  status: RowStatus; uses: number; lastTs: number | null; hint: boolean;
}
export interface Way { key: string; ts: number; title: string; sub: string }

const DAY = 86400000;

/** Alter kompakt: s, min, h, d. */
export function fmtAlter(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} d`;
}
export function fmtDauer(ms: number | null): string {
  if (ms === null) return "–";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1).replace(".", ",")} h`;
}
export const shortProject = (p: string): string => p.replace(/^[A-Za-z]--/, "").replace(/^-+/, "") || p;

const PC_STATUS: Record<string, RowStatus> = { running: "arbeitet", idle: "bereit", active: "bereit", paused: "pausiert", error: "Fehler" };
export const pcStatus = (s: string): RowStatus => PC_STATUS[s] ?? "bereit";

export function localRows(crew: CrewReport | null): Row[] {
  return (crew?.agents ?? []).map((a, i) => ({
    key: `l:${a.name}`, group: "local", pos: String(i + 1), name: a.name, depth: 0,
    role: a.defined ? a.description || "ohne Beschreibung" : "ohne Definitionsdatei (eingebaut oder entfernt)",
    model: a.model ?? a.models[0]?.model.toLowerCase() ?? "–",
    status: a.now.length ? "arbeitet" : "bereit", uses: a.uses, lastTs: a.lastTs, hint: !!a.hint,
  }));
}

/** Paperclip-Org als Baum nach Berichtslinie (Pos. 1, 1.1 …), flach in Zeilenreihenfolge. Einsätze = Läufe der letzten 30 Tage aus der Übersicht. */
export function pcRows(ov: PcOverview | null, now: number): Row[] {
  const agents = ov?.agents ?? [];
  const kids = new Map<string | null, PcAgent[]>();
  for (const a of agents) { const k = a.reportsTo && agents.some((x) => x.id === a.reportsTo) ? a.reportsTo : null; (kids.get(k) ?? kids.set(k, []).get(k)!).push(a); }
  const out: Row[] = [];
  const walk = (a: PcAgent, depth: number, pos: string) => {
    const runs = (ov?.runs ?? []).filter((r) => r.agentId === a.id && r.startedAt && now - Date.parse(r.startedAt) < 30 * DAY);
    const last = a.lastHeartbeatAt ? Date.parse(a.lastHeartbeatAt) : NaN;
    out.push({ key: `p:${a.id}`, group: "pc", pos: `P${pos}`, name: a.name, depth, role: a.title ?? a.role, model: a.model ?? "–", status: pcStatus(a.status), uses: runs.length, lastTs: Number.isFinite(last) ? last : null, hint: false });
    (kids.get(a.id) ?? []).forEach((c, i) => walk(c, depth + 1, `${pos}.${i + 1}`));
  };
  (kids.get(null) ?? []).forEach((a, i) => walk(a, 0, String(i + 1)));
  return out;
}

/** Laufweg eines lokalen Agents: letzte Einsätze, neueste zuerst. */
export function localWay(a: CrewAgent): Way[] {
  return a.runs.map((r) => ({
    key: r.id, ts: r.ts, title: r.description || "(ohne Auftragstext)",
    sub: [r.model, fmtDauer(r.durationMs), `${shortProject(r.project)} · ${r.session.slice(0, 8)}`].join(" · "),
  }));
}

const RUN_DE: Record<string, string> = { succeeded: "erfolgreich", failed: "fehlgeschlagen", running: "läuft", queued: "wartet", cancelled: "abgebrochen" };
/** Laufweg eines Paperclip-Agents: Läufe (mit Titel der Aufgabe) und Aufgaben ohne Lauf, neueste zuerst. */
export function pcWay(agentId: string, ov: PcOverview | null, createdAt: (i: PcIssue) => number): Way[] {
  const issues = ov?.issues ?? [];
  const title = new Map(issues.map((i) => [i.id, `${i.identifier} ${i.title}`]));
  const runs = (ov?.runs ?? []).filter((r: PcRun) => r.agentId === agentId && r.startedAt);
  const withRun = new Set(runs.map((r) => r.issueId).filter(Boolean));
  const w: Way[] = runs.map((r) => ({ key: r.id, ts: Date.parse(r.startedAt!), title: (r.issueId && title.get(r.issueId)) || "Lauf ohne Aufgabe", sub: [RUN_DE[r.status] ?? r.status, r.model ?? "–", r.error ?? ""].filter(Boolean).join(" · ") }));
  for (const i of issues) if (i.assigneeAgentId === agentId && !withRun.has(i.id)) w.push({ key: `i:${i.id}`, ts: createdAt(i), title: `${i.identifier} ${i.title}`, sub: `Aufgabe · ${i.status}` });
  return w.filter((x) => Number.isFinite(x.ts)).sort((a, b) => b.ts - a.ts).slice(0, 12);
}

/** Zeilenbalken: Anteil an der größten Einsatzzahl der Gruppe (0 bis 1). */
export const barFrac = (uses: number, max: number): number => (max > 0 ? Math.min(1, uses / max) : 0);

/** Textfarbe für „zuletzt“: flach von Text2 (alt, Kontrast bleibt) nach frisch (Nachleuchten, 15 min). */
export const lastColor = (ageSec: number | null, tx2: string, lit: string): string => (ageSec === null ? tx2 : mixHex(tx2, lit, decayFactor(ageSec)));

/** Fertiger Auftragstext für die Zwischenablage (Leerraum zusammengezogen, ein Absatz). */
export const orderText = (agent: string, task: string): string => `Nutze den Agent ${agent}: ${task.replace(/\s+/g, " ").trim()}`;
