// Auftragsbuch (Aufgaben): Lanes, Karten, Filter und Vorlagen. Rein und ohne DOM (getestet in server/src/auftragsbuch.test.ts).
import type { Task, TaskStep, TaskWork } from "./types";
import type { Prio } from "./task-order";

/** Spalten des Tabs Arbeit. Blockiert und Fehler sind Markierungen auf der Karte, keine eigenen Spalten. */
export type Lane = "offen" | "arbeit" | "pruefen" | "erledigt";
export const LANES: { id: Lane; label: string }[] = [
  { id: "offen", label: "Offen" }, { id: "arbeit", label: "Läuft" }, { id: "pruefen", label: "Prüfen" }, { id: "erledigt", label: "Erledigt" },
];

/** Spalte einer lokalen Aufgabe: Erledigt > lokaler Lauf (wartet/läuft → Läuft, fertig → Prüfen, Fehler/Abbruch → Offen) > VM-Issue > Status. */
export function taskLane(t: Pick<Task, "status" | "work">, issueStatus: string | null): Lane {
  if (t.status === "erledigt") return "erledigt";
  const w = t.work?.state;
  if (w === "wartet" || w === "läuft") return "arbeit";
  if (w === "fertig") return "pruefen";
  if (w === "fehler" || w === "abgebrochen") return "offen";
  if (issueStatus === "in_review") return "pruefen";
  if (issueStatus === "blocked" || issueStatus === "in_progress" || t.status === "in Arbeit") return "arbeit";
  return "offen";
}
/** Kurzname eines Ordners für Karten ("C:/ai/nexus" → "nexus"). */
export const folderName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
/** Statuszeile eines lokalen Laufs in Klartext. */
export function workLine(w: TaskWork): string {
  if (w.state === "wartet") return w.queuePos ? `wartet · Platz ${w.queuePos}` : "wartet";
  if (w.state === "läuft") { const l = w.log?.[w.log.length - 1]; return l ? `${l.tool} ${l.target}`.trim() : "startet …"; }
  if (w.state === "fertig") return "fertig · prüfen";
  if (w.state === "abgebrochen") return w.error || "abgebrochen";
  return w.error || "Fehler";
}
export type Filter = "alle" | "agents" | "blockiert" | "erledigt";
export const FILTERS: { id: Filter; label: string }[] = [
  { id: "alle", label: "Alle" }, { id: "agents", label: "Bei Agents" }, { id: "blockiert", label: "Blockiert" }, { id: "erledigt", label: "Erledigt" },
];

export interface IssueLike { id: string; identifier: string; title: string; status: string; assigneeAgentId: string | null; createdAt?: string | null; startedAt?: string | null; completedAt?: string | null }
export interface AgentLike { id: string; name: string; model: string | null }
export interface RunLike { id: string; status: string; startedAt: string | null; finishedAt: string | null; issueId: string | null; model?: string | null }
export interface PcLike { issues?: IssueLike[]; agents?: AgentLike[]; runs?: RunLike[] }

/** Paperclip-Issue-Status in Klartext. */
export const ISSUE_STATUS: Record<string, string> = { backlog: "Rückstand", todo: "offen", in_progress: "in Arbeit", in_review: "in Prüfung", blocked: "blockiert", done: "erledigt", cancelled: "abgebrochen" };
export const RUN_STATUS: Record<string, string> = {
  running: "läuft", queued: "wartet", succeeded: "erfolgreich", failed: "fehlgeschlagen", cancelled: "abgebrochen", timed_out: "Zeitüberschreitung",
  // NEXUS-Protokoll (/api/runs)
  waiting: "wartet", done: "fertig",
};

/** Eine Zeile der Timeline: zugehöriger Lauf einer Karte, Zeitpunkte in ms. `src` sagt, woher der Lauf stammt. */
export interface RunRow { id: string; src: "paperclip" | "protokoll"; status: string; startedAt: number | null; finishedAt: number | null; model: string | null; error: string | null }

/** Ursprungs-Lauf einer lokalen Aufgabe aus /api/runs (RunSummary, `finished` optional in ms). */
export interface NexusRunLike { id: string; status: string; created: number; finished?: number }

export interface Card {
  key: string; kind: "task" | "issue"; id: string; title: string; lane: Lane; status: string;
  /** Agent kommt nicht weiter (Paperclip-Issue blocked): Markierung, keine eigene Spalte. */
  blocked: boolean;
  /** Lokaler Lauf der Aufgabe (nur lokale Aufgaben). */
  work: TaskWork | null;
  /** Revisionsstand: A = angelegt, jeder Nachtrag eine Stufe weiter (nur lokale Nachträge sind bekannt). */
  rev: string; revN: number;
  ident: string | null; issueId: string | null; agent: string | null; model: string | null; atAgent: boolean;
  created: number; updated: number; evidence: string | null; run: RunRow | null;
  /** Priorität, Fälligkeit und Schritte der lokalen Aufgabe (fehlt bei Paperclip-Issues). */
  prio?: Prio; due?: string; steps?: TaskStep[]; repeat?: string;
  /** Alle zugehörigen Läufe chronologisch (ältester zuerst): Paperclip-Läufe zum Issue plus der Ursprungs-Lauf aus dem Protokoll. */
  runs: RunRow[];
}

/** Lane eines Paperclip-Issues; abgeschlossene (done/cancelled) gehören nicht ins Buch. */
export function issueLane(status: string): Lane | null {
  if (status === "in_review") return "pruefen";
  if (status === "blocked" || status === "in_progress") return "arbeit";
  if (status === "todo" || status === "backlog") return "offen";
  return null;
}

const ms = (t?: string | number | null) => {
  const n = typeof t === "number" ? t : t ? Date.parse(t) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const revOf = (n: number) => String.fromCharCode(65 + Math.min(25, n));

/** Neuester Lauf zu einem Issue (Paperclip liefert die Läufe nach Start absteigend; hier zur Sicherheit erneut sortiert). */
export function lastRun(runs: RunLike[] | undefined, issueId: string | null): RunLike | null {
  if (!issueId) return null;
  return (runs ?? []).filter((r) => r.issueId === issueId).sort((a, b) => ms(b.startedAt) - ms(a.startedAt))[0] ?? null;
}

/** Alle Paperclip-Läufe zu einem Issue chronologisch (ältester zuerst) als Timeline-Zeilen. */
export function pcRunRows(runs: RunLike[] | undefined, issueId: string | null): RunRow[] {
  if (!issueId) return [];
  return (runs ?? [])
    .filter((r) => r.issueId === issueId)
    .map((r) => ({ id: r.id, src: "paperclip" as const, status: r.status, startedAt: ms(r.startedAt) || null, finishedAt: ms(r.finishedAt) || null, model: r.model ?? null, error: (r as { error?: string | null }).error ?? null }))
    .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
}

/**
 * Timeline einer Karte: Paperclip-Läufe zum Issue plus, bei lokalen Aufgaben, der Ursprungs-Lauf aus dem Protokoll
 * (/api/runs). Chronologisch nach Start, Läufe ohne Zeitpunkt hinten.
 */
export function cardRuns(pcRuns: RunLike[] | undefined, issueId: string | null, nexus: NexusRunLike | null): RunRow[] {
  const rows = [...pcRunRows(pcRuns, issueId)];
  if (nexus) {
    rows.push({ id: nexus.id, src: "protokoll", status: nexus.status, startedAt: nexus.created || null, finishedAt: nexus.finished ?? null, model: null, error: null });
  }
  return rows.sort((a, b) => (a.startedAt ?? Number.MAX_SAFE_INTEGER) - (b.startedAt ?? Number.MAX_SAFE_INTEGER));
}

/** Dauer kurz: „45 s“, „3 min“, „2 h“. */
export function dur(ms2: number): string {
  if (ms2 < 60000) return `${Math.max(1, Math.round(ms2 / 1000))} s`;
  if (ms2 < 3600000) return `${Math.round(ms2 / 60000)} min`;
  return `${Math.round(ms2 / 3600000)} h`;
}

/**
 * Karten aus lokalen Aufgaben und offenen Paperclip-Issues, die keine NEXUS-Aufgabe sind.
 * Blockiert = Issue-Status „blocked“ (live aus Paperclip, sonst der zuletzt vom Server-Sync gemerkte).
 * `protokoll` liefert die /api/runs-Zeilen, damit lokale Aufgaben ihren Ursprungs-Lauf in der Timeline zeigen.
 */
export function buildCards(tasks: Task[], pc?: PcLike | null, protokoll?: NexusRunLike[]): Card[] {
  const issues = new Map((pc?.issues ?? []).map((i) => [i.id, i]));
  const agents = new Map((pc?.agents ?? []).map((a) => [a.id, a]));
  const nexusRuns = new Map((protokoll ?? []).map((r) => [r.id, r]));
  const linked = new Set<string>();
  const out: Card[] = [];
  for (const t of tasks) {
    const issueId = t.delegation?.issueId ?? null;
    if (issueId) linked.add(issueId);
    const iss = issueId ? issues.get(issueId) : undefined;
    const issueStatus = iss?.status ?? t.issueStatus ?? null;
    const ag = iss?.assigneeAgentId ? agents.get(iss.assigneeAgentId) : undefined;
    const runs = cardRuns(pc?.runs, issueId, nexusRuns.get(t.origin.runId) ?? null);
    const run = runs[runs.length - 1] ?? null;
    const lane = taskLane(t, issueStatus);
    const blocked = lane !== "erledigt" && issueStatus === "blocked" && !t.work;
    const n = t.comments?.length ?? 0;
    out.push({
      key: `t:${t.id}`, kind: "task", id: t.id, title: t.title, lane,
      status: blocked ? "blockiert" : lane === "pruefen" ? "prüfen" : t.work && lane === "arbeit" ? "läuft" : t.status, rev: revOf(n), revN: n, blocked, work: t.work ?? null,
      ident: t.delegation?.identifier ?? null, issueId,
      agent: issueId ? ag?.name ?? "Agent" : t.work?.agent ?? null, model: ag?.model ?? run?.model ?? null, atAgent: !!issueId || !!t.work,
      created: t.created, updated: t.updated ?? t.created, evidence: t.evidence?.trim() ? t.evidence : null, run, runs,
      ...(t.prio ? { prio: t.prio } : {}), ...(t.due ? { due: t.due } : {}), ...(t.repeat ? { repeat: t.repeat } : {}), ...(t.steps?.length ? { steps: t.steps } : {}),
    });
  }
  for (const i of pc?.issues ?? []) {
    const lane = issueLane(i.status);
    if (!lane || linked.has(i.id)) continue;
    const ag = i.assigneeAgentId ? agents.get(i.assigneeAgentId) : undefined;
    const runs = cardRuns(pc?.runs, i.id, null);
    const run = runs[runs.length - 1] ?? null;
    const created = ms(i.createdAt);
    out.push({
      key: `i:${i.id}`, kind: "issue", id: i.id, title: i.title, lane, status: ISSUE_STATUS[i.status] ?? i.status, rev: "A", revN: 0, blocked: i.status === "blocked", work: null,
      ident: i.identifier, issueId: i.id, agent: ag?.name ?? (i.assigneeAgentId ? "Agent" : null), model: ag?.model ?? run?.model ?? null, atAgent: true,
      created, updated: Math.max(created, ms(i.startedAt), ms(run?.startedAt), ms(run?.finishedAt)), evidence: null, run, runs,
    });
  }
  return out.sort((a, b) => b.updated - a.updated);
}

/** Filter (Alle · Bei Agents · Blockiert · Erledigt) und Suche über Titel, Kennung und Agent. „Bei Agents“ = delegiert und nicht erledigt. */
export function filterCards(cards: Card[], f: Filter, q: string): Card[] {
  const s = q.trim().toLowerCase();
  return cards.filter((c) =>
    (f === "alle" || (f === "agents" && c.atAgent && c.lane !== "erledigt") || (f === "blockiert" && c.blocked) || (f === "erledigt" && c.lane === "erledigt"))
    && (!s || [c.title, c.ident ?? "", c.agent ?? ""].some((x) => x.toLowerCase().includes(s))));
}

export function counts(cards: Card[]): Record<Lane, number> & { agents: number; blockiert: number } {
  const r = { offen: 0, arbeit: 0, pruefen: 0, erledigt: 0, agents: 0, blockiert: 0 };
  for (const c of cards) { r[c.lane]++; if (c.atAgent && c.lane !== "erledigt") r.agents++; if (c.blocked) r.blockiert++; }
  return r;
}

/** Vorlagen: Titel tragen das Routing-Stichwort aus dispatch.ts, damit die automatische Verteilung den passenden Agent wählt. */
export interface Template { id: string; label: string; title: string; description: string }
export const TEMPLATES: Template[] = [
  { id: "recherche", label: "Recherche", title: "Recherche: ", description: "Quellen suchen und vergleichen; Ergebnis mit Quellenangaben als Notiz im Vault ablegen." },
  { id: "review", label: "Code-Review", title: "Code-Review: ", description: "Änderungen prüfen: echte Bugs, Sicherheitslücken, fehlende Tests. Befunde mit Datei und Zeile als Kommentar." },
  { id: "vault", label: "Vault aufräumen", title: "Vault aufräumen: Inbox verarbeiten", description: "Inbox sichten, Notizen verlinken und verschlagworten, Duplikate melden. Nichts löschen ohne Rückfrage." },
  { id: "bug", label: "Bug untersuchen", title: "Bugfix untersuchen: ", description: "Fehler reproduzieren, Ursache finden, Fix mit Test vorschlagen. Fehlermeldung und Schritte ergänzen." },
];

/** Titel ist nur der Vorlagen-Anfang („Recherche: “) ohne eigenen Inhalt: noch nicht anlegbar. */
export const templateOnly = (title: string) => TEMPLATES.some((t) => t.title.endsWith(": ") && title.trim() === t.title.trim());
export const canCreate = (title: string) => title.trim().length >= 3 && title.trim().length <= 300 && !templateOnly(title);

/** Alter kurz: „3 min“, „5 h“, „2 d“. */
export function age(fromMs: number, nowMs: number): string {
  const m = Math.max(1, Math.round((nowMs - fromMs) / 60000));
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
}

/** Sekunden seit der letzten Berührung des Laufs (läuft/wartet = 0) fürs Nachleuchten; null ohne Zeitpunkt. */
export function runAgeSeconds(r: RunLike | RunRow, nowMs: number): number | null {
  if (r.status === "running" || r.status === "queued" || r.status === "waiting") return 0;
  const t = ms(r.finishedAt) || ms(r.startedAt);
  return t ? Math.max(0, (nowMs - t) / 1000) : null;
}
