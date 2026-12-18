// Arbeit-Board: Priorität, Fälligkeit, Schritte. Reine Logik (Test: server/src/task-order.test.ts), Zeit immer als Parameter.
import type { TaskStep } from "./types";

export type Prio = "hoch" | "mittel" | "niedrig";
export const PRIOS: Prio[] = ["hoch", "mittel", "niedrig"];
const RANK: Record<Prio, number> = { hoch: 0, mittel: 1, niedrig: 2 };
export const prioOf = (p?: Prio | null): Prio => p ?? "mittel";

const DAY = 86400000;
const pad = (n: number) => String(n).padStart(2, "0");
/** Lokales Datum von `now` als YYYY-MM-DD. */
export const todayStr = (now: number): string => { const d = new Date(now); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayNo = (s: string): number => { const [y, m, d] = s.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
/** Tage bis zur Fälligkeit (negativ = überfällig). */
export const daysUntil = (due: string, now: number): number => dayNo(due) - dayNo(todayStr(now));

export interface DueInfo { text: string; overdue: boolean; today: boolean }
/** „heute“, „morgen“, „überfällig seit 2 Tagen“, sonst Datum (TT.MM.JJJJ). */
export function dueInfo(due: string | undefined, now: number): DueInfo | null {
  if (!due) return null;
  const n = daysUntil(due, now);
  if (n === 0) return { text: "heute", overdue: false, today: true };
  if (n === 1) return { text: "morgen", overdue: false, today: false };
  if (n < 0) return { text: `überfällig seit ${-n} ${-n === 1 ? "Tag" : "Tagen"}`, overdue: true, today: false };
  const [y, m, d] = due.split("-");
  return { text: `${d}.${m}.${y}`, overdue: false, today: false };
}

export interface Orderable { prio?: Prio; due?: string; updated: number; lane?: string }
const overdue = (c: Orderable, now: number) => !!c.due && c.lane !== "erledigt" && daysUntil(c.due, now) < 0;
/** Reihenfolge in einer Lane: überfällig → Priorität → Fälligkeit (früh zuerst, ohne zuletzt) → neueste. */
export function orderCards<T extends Orderable>(cards: T[], now: number): T[] {
  return [...cards].sort((a, b) =>
    Number(overdue(b, now)) - Number(overdue(a, now))
    || RANK[prioOf(a.prio)] - RANK[prioOf(b.prio)]
    || (a.due && b.due ? dayNo(a.due) - dayNo(b.due) : a.due ? -1 : b.due ? 1 : 0)
    || b.updated - a.updated);
}

/** Fortschritt der Schritte: „2/5“ plus Anteil 0–1; null ohne Schritte. */
export function stepProgress(steps?: TaskStep[]): { done: number; total: number; label: string; ratio: number } | null {
  if (!steps?.length) return null;
  const done = steps.filter((s) => s.done).length;
  return { done, total: steps.length, label: `${done}/${steps.length}`, ratio: done / steps.length };
}
