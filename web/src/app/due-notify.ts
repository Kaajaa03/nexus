// Erinnerung bei Fälligkeit: einmal pro Tag und Aufgabe eine Desktop-Benachrichtigung (gleicher Schalter wie die Lauf-Meldung, work.ts).
import type { Task } from "./types";
import { dueInfo, todayStr } from "./task-order";
import { NOTIFY_KEY } from "./work";

export interface DueNote { id: string; title: string }
/** Offene Aufgaben mit Frist heute oder früher, die an diesem Tag noch nicht gemeldet wurden; überfällige zuerst. */
export function dueToNotify(tasks: Task[], now: number, already: string[]): DueNote[] {
  const out: (DueNote & { od: boolean })[] = [];
  for (const t of tasks) {
    if (t.status !== "offen" || t.assignee !== "Nutzer" || t.delegation || already.includes(t.id)) continue;
    const d = dueInfo(t.due, now);
    if (!d || (!d.today && !d.overdue)) continue;
    out.push({ id: t.id, title: `${d.overdue ? "Überfällig" : "Heute fällig"}: ${t.title}`, od: d.overdue });
  }
  return out.sort((a, b) => Number(b.od) - Number(a.od)).map(({ id, title }) => ({ id, title }));
}

/** Meldet fällige Aufgaben, wenn der Melden-Schalter an und die Erlaubnis erteilt ist; merkt sich pro Tag, was schon gemeldet wurde. */
export function notifyDue(tasks: Task[], now = Date.now()): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || localStorage.getItem(NOTIFY_KEY) !== "1") return;
  const key = `nexus.dueNotified.${todayStr(now)}`;
  let seen: string[] = [];
  try { const p = JSON.parse(localStorage.getItem(key) ?? "[]"); if (Array.isArray(p)) seen = p.filter((x) => typeof x === "string"); } catch { /* kaputter Eintrag: neu beginnen */ }
  const todo = dueToNotify(tasks, now, seen);
  if (!todo.length) return;
  const shown = todo.slice(0, 3); // Rest folgt beim nächsten Laden, nicht verschluckt
  for (const n of shown) {
    try {
      const x = new Notification(n.title, { tag: `due-${n.id}` });
      x.onclick = () => { window.focus(); location.hash = "#aufgaben"; x.close(); };
    } catch { /* Plattform ohne Notification-Konstruktor */ }
  }
  try {
    localStorage.setItem(key, JSON.stringify([...seen, ...shown.map((n) => n.id)]));
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith("nexus.dueNotified.") && k !== key) localStorage.removeItem(k); } // alte Tage aufräumen
  } catch { /* voll/gesperrt */ }
}
