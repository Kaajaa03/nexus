// Fahrplan-Band in der Heute-Leiste (NEX-53): heutige Automationen und Agenten-Läufe als Abfahrtstafel.
// Reine Logik ohne DOM (getestet in server/src/fahrplan.test.ts). Nur echte Daten: was heute nicht startete
// und keinen Zeitplan hat, steht nicht im Band; ohne Eintrag heißt es ehrlich „nichts geplant“. Kein Fake-Takt.

export type FahrplanStatus = "geplant" | "laeuft" | "fertig" | "fehler" | "verworfen";

export const STATUS_LABEL: Record<FahrplanStatus, string> = {
  geplant: "GEPLANT", laeuft: "LÄUFT", fertig: "FERTIG", fehler: "FEHLER", verworfen: "VERWORFEN",
};

/** Auslöser einer Automation, so wie /api/automations ihn liefert. */
export interface TriggerLite { type?: string; everyMinutes?: number; at?: string }
export interface AutoLiteFp { id: string; name: string; enabled?: boolean; trigger?: TriggerLite }
export interface AutoRunLiteFp { id?: string; automationId: string; name: string; status: string; started: number }
/** Zeile aus /api/runs (RunRow). */
export interface RunRowLite { id: string; request: string; status: string; created: number; executor: string }

export interface FahrplanEntry {
  id: string;
  art: "automation" | "lauf";
  name: string;
  status: FahrplanStatus;
  /** Start-Uhrzeit HH:MM (echter Start) oder geplante Tageszeit; ohne bekannte Zeit leer. */
  time: string;
  /** Zusatz zur Tafel: „alle 30 min“, „täglich“, Executor des Laufs. */
  note?: string;
}

/** Start des heutigen Tages (lokal, 00:00). */
export const dayStart = (now: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** Uhrzeit HH:MM aus einem Zeitstempel. */
export const fpTime = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** Lauf-Status (Automationen und Läufe) auf das Statusvokabular der Tafel abbilden; unbekannt = kein Eintrag. */
export const fahrplanStatus = (s: string): FahrplanStatus | null =>
  s === "running" || s === "waiting" ? "laeuft"
  : s === "done" ? "fertig"
  : s === "failed" ? "fehler"
  : s === "rejected" || s === "cancelled" ? "verworfen"
  : null;

const cmpTime = (a: string, b: string) => (a || "99:99").localeCompare(b || "99:99");

/**
 * Einträge für die Abfahrtstafel, sortiert nach Zeit (ohne bekannte Zeit ans Ende), höchstens `max` Stück.
 * - Automations-Läufe von heute: echter Start, echter Status.
 * - Aktive Automationen mit Zeitplan, die heute noch nicht liefen: GEPLANT (täglich mit Uhrzeit, Intervall mit Rhythmus).
 * - Agenten-Läufe (/api/runs) von heute: echter Start, echter Status.
 */
export function buildFahrplan(autos: AutoLiteFp[] | null, autoRuns: AutoRunLiteFp[] | null, runs: RunRowLite[] | null, now: number, max = 30): FahrplanEntry[] {
  const t0 = dayStart(now);
  const out: FahrplanEntry[] = [];
  const ranToday = new Set<string>();
  for (const r of autoRuns ?? []) {
    if (!(r.started >= t0)) continue;
    const st = fahrplanStatus(r.status);
    if (!st) continue;
    ranToday.add(r.automationId);
    out.push({ id: `ar-${r.id ?? `${r.automationId}-${r.started}`}`, art: "automation", name: r.name, status: st, time: fpTime(r.started) });
  }
  for (const a of autos ?? []) {
    if (!a.enabled || ranToday.has(a.id)) continue;
    const tr = a.trigger;
    if (tr?.type === "daily") {
      out.push({ id: `ap-${a.id}`, art: "automation", name: a.name, status: "geplant", time: /^([01]\d|2[0-3]):[0-5]\d$/.test(tr.at ?? "") ? tr.at!.padStart(5, "0") : "", note: "täglich" });
    } else if (tr?.type === "interval" && (tr.everyMinutes ?? 0) >= 5) {
      out.push({ id: `ap-${a.id}`, art: "automation", name: a.name, status: "geplant", time: "", note: `alle ${tr.everyMinutes} min` });
    }
  }
  for (const r of runs ?? []) {
    if (!(r.created >= t0)) continue;
    const st = fahrplanStatus(r.status);
    if (!st) continue;
    out.push({ id: `r-${r.id}`, art: "lauf", name: r.request, status: st, time: fpTime(r.created), note: r.executor });
  }
  return out.sort((a, b) => cmpTime(a.time, b.time) || a.name.localeCompare(b.name)).slice(0, max);
}
