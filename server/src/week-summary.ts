// Wochenrückblick (Tab Verlauf): reine Funktion über Aufgaben und Notizen. Woche = Montag 00:00 lokal bis jetzt,
// Vergleich = Vorwoche bis zur gleichen Wochenstunde (fairer Vergleich, nicht die volle Vorwoche).
export interface WeekTask {
  status: string; created: number; updated?: number; doneAt?: number; due?: string;
  work?: { finished?: number; stats?: { costUsd?: number }; attempts?: { started: number; finished?: number; state: string }[] };
}
export interface WeekNote { path: string; mtime: number }
export interface WeekCounts { done: number; created: number; runsOk: number; runsFail: number; costUsd: number; notes: number }
export interface WeekSummary extends WeekCounts {
  /** offene Aufgaben mit Frist vor heute (Momentaufnahme, kein Vorwochenwert) */
  overdue: number;
  since: number;
  prev: WeekCounts;
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayStr = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/** Montag 00:00 lokal der Woche von `now` */
export function weekStart(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

function count(tasks: WeekTask[], notes: WeekNote[], from: number, to: number): WeekCounts {
  const inw = (t?: number) => t !== undefined && t >= from && t < to;
  let done = 0, created = 0, runsOk = 0, runsFail = 0, cost = 0;
  for (const t of tasks) {
    if (t.status === "erledigt" && inw(t.doneAt ?? t.updated ?? t.created)) done++; // alte Aufgaben ohne doneAt: bestmögliche Näherung
    if (inw(t.created)) created++;
    for (const a of t.work?.attempts ?? []) {
      if (!inw(a.finished)) continue;
      if (a.state === "fertig") runsOk++; else if (a.state === "fehler") runsFail++;
    }
    const c = t.work?.stats?.costUsd;
    if (typeof c === "number" && Number.isFinite(c) && inw(t.work?.finished)) cost += c;
  }
  const paths = new Set<string>();
  for (const n of notes) if (inw(n.mtime)) paths.add(n.path);
  return { done, created, runsOk, runsFail, costUsd: cost, notes: paths.size };
}

export function weekSummary(tasks: WeekTask[], notes: WeekNote[], now: number): WeekSummary {
  const since = weekStart(now);
  const ps = new Date(since); ps.setDate(ps.getDate() - 7);
  const prevFrom = ps.getTime();
  const today = dayStr(now);
  const overdue = tasks.filter((t) => t.status !== "erledigt" && !!t.due && t.due < today).length;
  return {
    ...count(tasks, notes, since, now + 1),
    overdue, since,
    prev: count(tasks, notes, prevFrom, Math.min(since, prevFrom + (now - since) + 1)),
  };
}
