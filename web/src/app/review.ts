// Tab Arbeit, Ergebnis-Review: Zusammenfassung, Prüf-Checkliste (Haken nur lokal) und Schnellknöpfe zum Nachbessern. Reine Logik.
import type { Task } from "./types";

/** Erster Absatz der letzten Agent-Antwort, auf `max` Zeichen gekürzt (am Wortende). Leer, wenn kein Text da ist. */
export function reviewSummary(text: string | undefined | null, max = 240): string {
  const first = (text ?? "").split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).find(Boolean) ?? "";
  if (first.length <= max) return first;
  const cut = first.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, "") + "…";
}

export interface CheckItem { id: string; label: string }
export const DEFAULT_CHECKS: CheckItem[] = [
  { id: "read", label: "Ergebnis gelesen" },
  { id: "diff", label: "Änderungen angesehen" },
  { id: "test", label: "Getestet/ausprobiert" },
];

/** Vorhandene Schritte der Aufgabe, sonst die Standard-Checkliste. */
export function reviewChecklist(task: Pick<Task, "steps">): CheckItem[] {
  const s = (task.steps ?? []).filter((x) => x.title.trim());
  return s.length ? s.map((x) => ({ id: `s:${x.id}`, label: x.title })) : DEFAULT_CHECKS;
}

export interface ReviewProgress { done: number; total: number; label: string; missing: number; hint: string | null }
export function reviewProgress(items: CheckItem[], checked: ReadonlySet<string>): ReviewProgress {
  const done = items.filter((i) => checked.has(i.id)).length;
  const missing = items.length - done;
  return {
    done, total: items.length, label: `${done}/${items.length} geprüft`, missing,
    hint: missing > 0 ? `${missing === 1 ? "Noch 1 Prüfpunkt" : `Noch ${missing} Prüfpunkte`} offen. „Erledigt“ geht trotzdem.` : null,
  };
}

/** Window-Event: Review → WorkBox öffnet „Änderungen ansehen“ (detail = Task-ID). */
export const SHOW_DIFF_EVENT = "nexus:show-diff";

/** Anzahl geänderter Dateien (laut Lauf). */
export const changedCount = (task: Pick<Task, "work">): number => task.work?.files?.length ?? 0;

export interface QuickFix { id: string; label: string; text: string }
export const QUICK_FIXES: QuickFix[] = [
  { id: "tests", label: "Tests ausführen und Fehler beheben", text: "Führe die Tests aus und behebe die gefundenen Fehler." },
  { id: "short", label: "Kürzer zusammenfassen", text: "Fasse dein Ergebnis kürzer zusammen: höchstens fünf Sätze." },
  { id: "explain", label: "Änderungen erklären", text: "Erkläre die Änderungen: was wurde pro Datei geändert und warum?" },
];

const KEY = (id: string) => `nexus.review.${id}`;
export function loadChecks(id: string, store: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): Set<string> {
  try {
    const v = JSON.parse(store?.getItem(KEY(id)) ?? "[]") as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch { return new Set(); }
}
export function saveChecks(id: string, checked: ReadonlySet<string>, store: Pick<Storage, "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage): void {
  try { store?.setItem(KEY(id), JSON.stringify([...checked])); } catch { /* Speicher voll oder gesperrt: Haken bleiben nur im Fenster */ }
}
