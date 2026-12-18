// Zombie-Wächter (NEX-64): erkennt stille Paperclip-Läufe (status=running, keine Ausgabe seit der
// Stille-Schwelle) und stoppt sie automatisch — aber erst nach ausdrücklicher Freigabe. Befund
// (NEX-63): ein hängender Lauf blockiert firmenweit den Herzschlag-Scheduler; der eingebaute
// Watchdog erkennt die Stille, stoppt aber nie selbst.
// Schwellen-Logik ist eine reine Funktion (testbar ohne HTTP). Erkennen ist read-only; jede
// Erkenntnis und jeder Stopp landet im Protokoll (<dir>/log.jsonl) und schreibende Stopps im Audit.
import fs from "node:fs";
import path from "node:path";
import type { AuditInput } from "./audit.ts";

/** Ausschnitt aus GET /api/companies/<id>/live-runs, soweit der Wächter ihn liest. */
export interface LiveRun {
  id?: string;
  agentId?: string | null;
  agentName?: string | null;
  status?: string | null;
  startedAt?: string | null;
  lastOutputAt?: string | null;
  issueId?: string | null;
  outputSilence?: { snoozedUntil?: string | null } | null;
}

export interface WatchOpts { now: number; silenceMs: number; minAgeMs: number }

export interface Zombie {
  runId: string;
  agentId: string | null;
  agentName: string | null;
  issueId: string | null;
  silenceMs: number;
  ageMs: number;
}

const ts = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/** Reine Schwellen-Logik: Zombie = running + Stille ≥ Schwelle + Schonfrist (Laufalter) nicht
 * unterschritten + nicht gesnoozt (der Paperclip-Watchdog oder der Mensch will es noch leiden lassen).
 * Läufe ohne bewertbaren Aktivitätszeiger (lastOutputAt) werden nie als Zombie gemeldet — nichts erfinden. */
export function findZombies(runs: LiveRun[] | null, o: WatchOpts): Zombie[] {
  const out: Zombie[] = [];
  for (const r of runs ?? []) {
    if (!r?.id || String(r.status ?? "") !== "running") continue;
    const last = ts(r.lastOutputAt);
    if (last === null) continue;
    const silenceMs = o.now - last;
    if (silenceMs < o.silenceMs) continue;
    const started = ts(r.startedAt);
    const ageMs = started === null ? Math.max(o.minAgeMs, silenceMs) : Math.max(0, o.now - started);
    if (ageMs < o.minAgeMs) continue;
    const snooze = ts(r.outputSilence?.snoozedUntil ?? null);
    if (snooze !== null && snooze > o.now) continue;
    out.push({ runId: r.id, agentId: r.agentId ?? null, agentName: r.agentName ?? null, issueId: r.issueId ?? null, silenceMs, ageMs });
  }
  return out.sort((a, b) => b.silenceMs - a.silenceMs);
}

export type WatchMode = "observe" | "once" | "auto";
export type LogType = "befund" | "stopp" | "stopp-fehler" | "modus" | "verbindungsfehler";
export interface WatchLogEntry { t: number; type: LogType; runId?: string; detail: string }
export interface WatchState { mode: WatchMode; decidedAt?: number; decidedBy?: string }
export interface TickResult { mode: WatchMode; connected: boolean; zombies: Zombie[]; stopped: string[]; failed: string[] }

export interface WatchDeps {
  fetchRuns(): Promise<LiveRun[] | null>; // null = Paperclip nicht erreichbar
  cancel(runId: string): Promise<{ ok: boolean; error?: string }>;
  dir: string; // Protokoll: <dir>/log.jsonl, Modus: <dir>/state.json
  opts: { silenceMs: number; minAgeMs: number };
  audit?(e: AuditInput): void;
}

const MODES: WatchMode[] = ["observe", "once", "auto"];
const MINUTE = 60_000;
const BEFUND_THROTTLE_MS = 60 * MINUTE; // denselben Befund höchstens einmal pro Stunde wiederholen
const UNREACHABLE_THROTTLE_MS = 10 * MINUTE;
const MAX_LOG = 200;

export class ZombieWatch {
  private state: WatchState = { mode: "observe" };
  private log: WatchLogEntry[] = [];
  private lastTick = 0;
  private lastBefund = new Map<string, number>();
  private lastUnreachable = 0;
  private lastZombies: LiveRun[] = [];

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

  /** Freigabe-Schritt (NEX-63): „once“ stoppt genau den aktuellen Befund-Durchgang, „always“ dauerhaft. */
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
    // Befunde altersaktuell anzeigen: die Schwellen rechnen ab jetzt, nicht ab dem letzten Tick.
    const zombies = findZombies(this.lastZombies.length ? this.lastZombies : null, { now, ...this.d.opts });
    return { mode: this.state.mode, decidedAt: this.state.decidedAt ?? null, decidedBy: this.state.decidedBy ?? null, lastTick: this.lastTick || null, zombies, log: this.log.slice(-40).reverse() };
  }

  async tick(now = Date.now()): Promise<TickResult> {
    this.lastTick = now;
    let runs: LiveRun[] | null;
    try { runs = await this.d.fetchRuns(); } catch { runs = null; }
    if (runs === null) {
      if (now - this.lastUnreachable >= UNREACHABLE_THROTTLE_MS) {
        this.lastUnreachable = now;
        this.add({ t: now, type: "verbindungsfehler", detail: "Paperclip nicht erreichbar — dieser Tick übersprungen." });
      }
      return { mode: this.state.mode, connected: false, zombies: [], stopped: [], failed: [] };
    }
    const zombies = findZombies(runs, { now, ...this.d.opts });
    this.lastZombies = runs.filter((r) => zombies.some((z) => z.runId === r.id));
    const stopped: string[] = [];
    const failed: string[] = [];
    const act = this.state.mode !== "observe";
    for (const z of zombies) {
      const min = Math.round(z.silenceMs / MINUTE);
      if (now - (this.lastBefund.get(z.runId) ?? 0) >= BEFUND_THROTTLE_MS) {
        this.lastBefund.set(z.runId, now);
        this.add({ t: now, type: "befund", runId: z.runId, detail: `Stiller Lauf: ${z.agentName ?? z.agentId ?? "?"} — ${min} min ohne Ausgabe (Laufalter ${Math.round(z.ageMs / MINUTE)} min).` });
      }
      if (!act) continue;
      let r: { ok: boolean; error?: string };
      try { r = await this.d.cancel(z.runId); } catch (e) { r = { ok: false, error: String((e as Error).message) }; }
      if (r.ok) {
        stopped.push(z.runId);
        this.add({ t: now, type: "stopp", runId: z.runId, detail: `Automatisch gestoppt: ${z.agentName ?? z.agentId ?? "?"} — ${min} min still (Modus ${this.state.mode}, Freigabe ${this.state.decidedBy ?? "?"}).` });
        this.d.audit?.({ kind: "lauf", what: "Zombie-Lauf automatisch gestoppt (Zombie-Wächter)", target: z.runId, approved: true, detail: `${z.agentName ?? z.agentId ?? "?"} — ${min} min ohne Ausgabe` });
      } else {
        failed.push(z.runId);
        this.add({ t: now, type: "stopp-fehler", runId: z.runId, detail: `Stopp fehlgeschlagen: ${r.error ?? "unbekannter Fehler"}` });
      }
    }
    if (this.state.mode === "once") this.setMode("observe", "system"); // „once“ = genau dieser Durchgang
    return { mode: this.state.mode, connected: true, zombies, stopped, failed };
  }

  private persist() {
    try { fs.writeFileSync(path.join(this.d.dir, "state.json"), JSON.stringify(this.state), "utf8"); } catch { /* Protokoll darf den Wächter nicht blockieren */ }
  }

  private setMode(mode: WatchMode, by: string) {
    // „observe“ nach einem „once“-Durchgang (by=system) ist kein Bediener-Entscheid und trägt keinen Entscheider.
    this.state = mode === "observe" && by === "system" ? { mode } : { mode, decidedAt: Date.now(), decidedBy: by };
    this.persist();
    this.add({ t: Date.now(), type: "modus", detail: `Modus jetzt: ${mode}${by !== "system" ? ` (durch ${by})` : ""}` });
    if (mode !== "observe") this.d.audit?.({ kind: "freigabe", what: `Zombie-Wächter: Auto-Stopp freigegeben (${mode === "auto" ? "dauerhaft" : "ein Durchgang"})`, approved: true, detail: by });
  }

  private add(e: WatchLogEntry) {
    this.log.push(e);
    this.log = this.log.slice(-MAX_LOG);
    try { fs.appendFileSync(path.join(this.d.dir, "log.jsonl"), `${JSON.stringify(e)}\n`, "utf8"); } catch { /* Protokoll darf den Wächter nicht blockieren */ }
  }
}
