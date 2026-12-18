// Tab Verlauf: Zeitleiste aller schreibenden/nach außen wirkenden Aktionen (Audit-Log, append-only).
// Reine Logik (getestet in server/src/verlauf.test.ts; Datei heißt -model wegen Verlauf.tsx (Windows ignoriert Groß/Klein)): Gruppierung nach Tag, Sprungziel je Eintrag.
import type { AuditEntry, AuditKind } from "../api";

export const KIND_LABEL: Record<AuditKind, string> = { aufgabe: "Aufgabe", verteilung: "Verteilt", freigabe: "Freigabe", automation: "Automation", vault: "Vault", agent: "Agent", lauf: "Frage", sitzung: "Sitzung" };

export type Jump = { type: "task"; id: string } | { type: "run"; id: string } | { type: "note"; path: string } | { type: "session"; id: string } | { type: "view"; view: "automationen" | "aufgaben" | "halle" };

const UUIDISH = /^[A-Za-z0-9-]{6,}$/;

/** Wohin ein Klick auf den Eintrag führt; null = nirgends (z. B. gelöschte Aufgabe). */
export function jumpOf(e: AuditEntry): Jump | null {
  const t = e.target?.trim() ?? "";
  if (e.kind === "vault" && t.endsWith(".md")) return { type: "note", path: t };
  if (e.kind === "lauf" && UUIDISH.test(t)) return { type: "run", id: t };
  if (e.kind === "aufgabe" && /^Aufgabe gelöscht/.test(e.what)) return null;
  if (e.kind === "aufgabe" && UUIDISH.test(t)) return { type: "task", id: t };
  if (e.kind === "sitzung") return /^[A-Za-z0-9_-]{1,100}$/.test(t) ? { type: "session", id: t } : { type: "view", view: "halle" };
  if (e.kind === "automation") return { type: "view", view: "automationen" };
  if (e.kind === "agent" || e.kind === "verteilung") return { type: "view", view: "aufgaben" };
  return null;
}

export const jumpLabel = (j: Jump): string =>
  j.type === "task" ? "Aufgabe öffnen" : j.type === "run" ? "Frage öffnen" : j.type === "note" ? "Notiz öffnen" : j.type === "session" ? "Öffnen" : j.view === "automationen" ? "Automationen" : j.view === "halle" ? "Halle" : "Arbeit";

const dayStart = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const DAY = 86400000;

/** Überschrift eines Tages relativ zu `now`: Heute, Gestern, sonst „Mi 03.12.“. */
export function dayLabel(ms: number, now: number): string {
  const diff = Math.round((dayStart(now) - dayStart(ms)) / DAY);
  if (diff === 0) return "Heute";
  if (diff === 1) return "Gestern";
  return new Date(ms).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
}

/** Neueste zuerst, nach Tag gruppiert. */
export function groupByDay(items: AuditEntry[], now: number): { day: string; items: AuditEntry[] }[] {
  const out: { day: string; key: number; items: AuditEntry[] }[] = [];
  for (const e of [...items].sort((a, b) => b.t - a.t)) {
    const key = dayStart(e.t);
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(e);
    else out.push({ day: dayLabel(e.t, now), key, items: [e] });
  }
  return out.map(({ day, items: xs }) => ({ day, items: xs }));
}

export type Range = "heute" | "woche" | "alle";
export const inRange = (e: AuditEntry, r: Range, now: number): boolean =>
  r === "alle" ? true : r === "heute" ? e.t >= dayStart(now) : e.t >= dayStart(now) - 6 * DAY;

export function filterEntries(items: AuditEntry[], o: { kind: "alle" | AuditKind; find: string; range: Range; now: number }): AuditEntry[] {
  const q = o.find.trim().toLowerCase();
  return items.filter((e) => (o.kind === "alle" || e.kind === o.kind) && inRange(e, o.range, o.now) && (!q || `${e.what} ${e.target ?? ""} ${e.detail ?? ""}`.toLowerCase().includes(q)));
}

export type VaultRow = { kind: "one"; entry: AuditEntry } | { kind: "bundle"; entries: AuditEntry[]; label: string };

/** Bündelt ≥3 aufeinanderfolgende Vault-Einträge (Reihenfolge wie übergeben, also je Tag) zu einer Zeile. */
export function groupVault(items: AuditEntry[], min = 3): VaultRow[] {
  const out: VaultRow[] = [];
  let run: AuditEntry[] = [];
  const flush = () => {
    if (run.length >= min) {
      const names = run.map((e) => e.what.replace(/^Notiz geändert:\s*/, ""));
      const shownNames = names.slice(0, 3).join(", ");
      out.push({ kind: "bundle", entries: run, label: `${run.length} Notizen geändert: ${shownNames}${names.length > 3 ? " …" : ""}` });
    } else for (const entry of run) out.push({ kind: "one", entry });
    run = [];
  };
  for (const e of items) {
    if (e.kind === "vault") run.push(e);
    else { flush(); out.push({ kind: "one", entry: e }); }
  }
  flush();
  return out;
}
