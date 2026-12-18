// Board-Wächter: erkennt Aufgaben, die „in Arbeit" sind, aber keinen laufenden oder geplanten
// Lauf mehr haben (erschöpfte Retry-Ketten nach Fehlern wie max_turns oder Zeitüberschreitung),
// und stößt sie über den Paperclip-Retry-Endpunkt wieder an — aber erst nach ausdrücklicher
// Freigabe. Muster und Freigabe-Schritte wie der Zombie-Wächter (zombie-watch.ts).
// Die Schwellen-Logik ist eine reine Funktion (testbar ohne HTTP); jede Erkenntnis und jeder
// Anstoß landet im Protokoll (<dir>/log.jsonl), schreibende Anstöße im Audit.
import fs from "node:fs";
import path from "node:path";
import type { AuditInput } from "./audit.ts";

/** Auszug aus dem Issue-Bestand, soweit der Wächter ihn liest. */
export interface WatchIssue {
  id?: string;
  identifier?: string | null;
  status?: string | null;
  assigneeAgentId?: string | null;
  updatedAt?: string | null;
}

/** Auszug aus der Lauf-Liste, soweit der Wächter ihn liest. */
export interface WatchRun {
  issueId?: string | null;
  status?: string | null;
}

export interface WatchOpts { now: number; graceMs: number }

export interface StuckIssue {
  issueId: string;
  identifier: string | null;
  agentId: string | null;
  staleMs: number;
}

const ts = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/** Laufstatus, die die Aufgabe in Arbeit halten (auch ein geplanter Retry zählt). */
export const ACTIVE_RUN_STATUSES = ["queued", "running", "scheduled_retry"];

/** Reine Schwellen-Logik: „in Arbeit" + zugewiesen + kein aktiver Lauf + letzter Fortschritt
 * älter als die Schonfrist. Läuft ohne bewertbaren Zeitstempel werden nie gemeldet — nichts erfinden. */
export function findStuck(issues: WatchIssue[] | null, runs: WatchRun[] | null, o: WatchOpts): StuckIssue[] {
  const out: StuckIssue[] = [];
  const active = new Set((runs ?? []).filter((r) => ACTIVE_RUN_STATUSES.includes(String(r.status ?? ""))).map((r) => r.issueId));
  for (const i of issues ?? []) {
    if (!i?.id || String(i.status ?? "") !== "in_progress" || !i.assigneeAgentId) continue;
    if (active.has(i.id)) continue;
    const upd = ts(i.updatedAt);
    if (upd === null) continue;
    const staleMs = o.now - upd;
    if (staleMs < o.graceMs) continue;
    out.push({ issueId: i.id, identifier: i.identifier ?? null, agentId: i.assigneeAgentId, staleMs });
  }
  return out.sort((a, b) => b.staleMs - a.staleMs);
}

export type WatchMode = "observe" | "once" | "auto";
export type LogType = "befund" | "anstoss" | "anstoss-fehler" | "wartet-auf-nutzer" | "modus" | "verbindungsfehler";
export interface WatchLogEntry { t: number; type: LogType; issueId?: string; detail: string }
export interface WatchState { mode: WatchMode; decidedAt?: number; decidedBy?: string }
export interface TickResult { mode: WatchMode; connected: boolean; stuck: StuckIssue[]; nudged: string[]; waiting: string[]; failed: string[] }

export interface WatchDeps {
  fetchBoard(): Promise<{ issues: WatchIssue[]; runs: WatchRun[] } | null>; // null = Paperclip nicht erreichbar
  retry(issueId: string): Promise<{ ok: boolean; state?: string; error?: string }>;
  dir: string; // Protokoll: <dir>/log.jsonl, Modus: <dir>/state.json
  opts: { graceMs: number; cooldownMs: number };
  audit?(e: AuditInput): void;
}

const MODES: WatchMode[] = ["observe", "once", "auto"];
const MINUTE = 60_000;
const BEFUND_THROTTLE_MS = 60 * MINUTE; // denselben Befund höchstens einmal pro Stunde wiederholen
const UNREACHABLE_THROTTLE_MS = 10 * MINUTE;
const MAX_LOG = 200;

export class BoardWatch {
  private state: WatchState = { mode: "observe" };
  private log: WatchLogEntry[] = [];
  private lastTick = 0;
  private lastBefund = new Map<string, number>();
  private lastNudge = new Map<string, number>();
  private lastUnreachable = 0;
  private lastStuck: WatchIssue[] = [];

  constructor(private d: WatchDeps) {
    fs.mkdirSync(d.dir, { recursive: true });
    try {
      const s = JSON.parse(fs.readFileSync(path.join(d.dir, "state.json"), "utf8")) as WatchState;
      if (MODES.includes(s.mode)) this.state = s;
    } catch { this.persist(); /* noch kein Zustand — observe als Startzustand sichern */ }
    try {
      const raw = fs.readFileSync(path.join(d.dir, "log.jsonl"), "utf8");
      for (const line of raw.split("\n")) {
        if (!line.trim()) continue;
        try { this.log.push(JSON.parse(line) as WatchLogEntry); } catch { /* unvollständige Zeile */ }
      }
      this.log = this.log.slice(-MAX_LOG);
    } catch { /* noch kein Protokoll */ }
  }

  mode(): WatchMode { return this.state.mode; }

  /** Freigabe-Schritt: „once“ stößt genau den aktuellen Befund-Durchgang an, „always“ dauerhaft. */
  approve(scope: "once" | "always", by = "bediener"): WatchState {
    this.setMode(scope === "always" ? "auto" : "once", by);
    return { ...this.state };
  }

  revoke(by = "bediener"): WatchState {
    this.setMode("observe", by);
    return { ...this.state };
  }

  status() {
    const now = Date.now();
    const stuck = findStuck(this.lastStuck.length ? this.lastStuck : null, [], { now, graceMs: this.d.opts.graceMs });
    return { mode: this.state.mode, decidedAt: this.state.decidedAt ?? null, decidedBy: this.state.decidedBy ?? null, lastTick: this.lastTick || null, stuck, log: this.log.slice(-40).reverse() };
  }

  async tick(now = Date.now()): Promise<TickResult> {
    this.lastTick = now;
    let board: { issues: WatchIssue[]; runs: WatchRun[] } | null;
    try { board = await this.d.fetchBoard(); } catch { board = null; }
    if (board === null) {
      if (now - this.lastUnreachable >= UNREACHABLE_THROTTLE_MS) {
        this.lastUnreachable = now;
        this.add({ t: now, type: "verbindungsfehler", detail: "Paperclip nicht erreichbar — dieser Tick übersprungen." });
      }
      return { mode: this.state.mode, connected: false, stuck: [], nudged: [], waiting: [], failed: [] };
    }
    this.lastStuck = board.issues;
    const stuck = findStuck(board.issues, board.runs, { now, graceMs: this.d.opts.graceMs });
    const nudged: string[] = [];
    const waiting: string[] = [];
    const failed: string[] = [];
    const act = this.state.mode !== "observe";
    for (const s of stuck) {
      if (now - (this.lastBefund.get(s.issueId) ?? 0) >= BEFUND_THROTTLE_MS) {
        this.lastBefund.set(s.issueId, now);
        this.add({ t: now, type: "befund", issueId: s.issueId, detail: `Aufgabe ohne Lauf: ${s.identifier ?? s.issueId} — seit ${Math.round(s.staleMs / MINUTE)} min kein Fortschritt.` });
      }
      const cooled = now - (this.lastNudge.get(s.issueId) ?? 0) < this.d.opts.cooldownMs;
      if (!act || cooled) continue;
      this.lastNudge.set(s.issueId, now);
      let r: { ok: boolean; state?: string; error?: string };
      try { r = await this.d.retry(s.issueId); } catch (e) { r = { ok: false, error: String((e as Error).message) }; }
      if (r.ok) {
        nudged.push(s.issueId);
        this.add({ t: now, type: "anstoss", issueId: s.issueId, detail: `Automatisch angestoßen: ${s.identifier ?? s.issueId} (Modus ${this.state.mode}, Freigabe ${this.state.decidedBy ?? "?"}).` });
        this.d.audit?.({ kind: "aufgabe", what: "Hängende Aufgabe automatisch angestoßen (Board-Wächter)", target: s.identifier ?? s.issueId, approved: true });
      } else if (r.state === "waiting_for_user" || r.state === "waiting_for_approval") {
        // Der Agent fragt etwas oder die Sitzung braucht einen Reconnect — Wiederholung hilft nicht.
        this.lastNudge.set(s.issueId, now + 6 * 60 * MINUTE); // lange Abklingzeit statt Dauerschleife
        waiting.push(s.issueId);
        this.add({ t: now, type: "wartet-auf-nutzer", issueId: s.issueId, detail: `${s.identifier ?? s.issueId} wartet auf eine Antwort — kein automatischer Anstoß möglich.` });
      } else {
        failed.push(s.issueId);
        this.add({ t: now, type: "anstoss-fehler", issueId: s.issueId, detail: `Anstoß fehlgeschlagen: ${r.error ?? "unbekannter Fehler"}` });
      }
    }
    if (this.state.mode === "once") this.setMode("observe", "system"); // „once“ = genau dieser Durchgang
    return { mode: this.state.mode, connected: true, stuck, nudged, waiting, failed };
  }

  private persist() {
    try { fs.writeFileSync(path.join(this.d.dir, "state.json"), JSON.stringify(this.state), "utf8"); } catch { /* Protokoll darf den Wächter nicht blockieren */ }
  }

  private setMode(mode: WatchMode, by: string) {
    this.state = mode === "observe" && by === "system" ? { mode } : { mode, decidedAt: Date.now(), decidedBy: by };
    this.persist();
    this.add({ t: Date.now(), type: "modus", detail: `Modus jetzt: ${mode}${by !== "system" ? ` (durch ${by})` : ""}` });
    if (mode !== "observe") this.d.audit?.({ kind: "freigabe", what: `Board-Wächter: Auto-Anstoß freigegeben (${mode === "auto" ? "dauerhaft" : "ein Durchgang"})`, approved: true, detail: by });
  }

  private add(e: WatchLogEntry) {
    this.log.push(e);
    this.log = this.log.slice(-MAX_LOG);
    try { fs.appendFileSync(path.join(this.d.dir, "log.jsonl"), `${JSON.stringify(e)}\n`, "utf8"); } catch { /* Protokoll darf den Wächter nicht blockieren */ }
  }
}
