// Tab Arbeit: Client für die lokalen Agent-Läufe (server/src/work-routes.ts). Vertrag: docs/superpowers/plans/2026-12-05-arbeit-tab.md, Task 3.
import { folderName } from "./auftragsbuch";
import type { AttentionItem, Task } from "./types";

export interface WorkPreview { agent: string | null; agentWhy: string; cwd: string | null; cwdWhy: string; dirty: boolean }
export interface WorkAgent { name: string; model: string | null; description: string }
export interface WorkOptions { agents: WorkAgent[]; folders: string[]; maxParallel: number; running: number; queued: number; exe: boolean; permissionMode: string; loggedIn?: boolean | null }
/** Warum lokale Agents nicht starten können, oder null. */
export const workBlock = (o: WorkOptions | null): string | null =>
  !o ? null : !o.exe ? "Claude CLI nicht gefunden" : o.loggedIn === false ? "Claude CLI nicht angemeldet" : null;

/** Agent-Läufe, die Nutzer brauchen: fertig (prüfen) oder fehlgeschlagen. Die ID enthält das Ende, damit ein neuer Lauf wieder auftaucht, auch wenn der alte quittiert ist. */
export function workAttention(tasks: Task[]): AttentionItem[] {
  const out: AttentionItem[] = [];
  for (const t of tasks) {
    const w = t.work;
    if (!w || t.status === "erledigt" || (w.state !== "fertig" && w.state !== "fehler")) continue;
    const who = `${w.agent ?? "Claude"} in ${folderName(w.cwd)}`;
    const action = { type: "view" as const, view: "aufgaben" as const, task: t.id };
    out.push(w.state === "fertig"
      ? { id: `w-${t.id}-${w.finished ?? 0}`, kind: "Aufgabe", title: `Prüfen: ${t.title}`, meta: `${who} fertig · Ergebnis ansehen`, at: w.finished, action }
      : { id: `w-${t.id}-${w.finished ?? 0}`, kind: "Fehler", title: `Agent-Lauf fehlgeschlagen: ${t.title}`, meta: `${who} · ${(w.error ?? "Fehler").slice(0, 120)}`, at: w.finished, action });
  }
  return out;
}

/** Neu seit dem letzten Blick (für Desktop-Benachrichtigungen); beim ersten Laden (seen = null) nichts melden. */
export const newlyFinished = (seen: Set<string> | null, items: AttentionItem[]): AttentionItem[] => (seen ? items.filter((i) => !seen.has(i.id)) : []);

export const NOTIFY_KEY = "nexus.notify";
/** Meldet fertige/fehlgeschlagene Läufe als Desktop-Benachrichtigung, wenn eingeschaltet und erlaubt. */
export function notifyFinished(items: AttentionItem[]): void {
  if (!items.length || typeof Notification === "undefined" || Notification.permission !== "granted" || localStorage.getItem(NOTIFY_KEY) !== "1") return;
  for (const i of items.slice(0, 3)) {
    try {
      const n = new Notification(i.title, { body: i.meta, tag: i.id });
      n.onclick = () => { window.focus(); location.hash = "#arbeit"; n.close(); };
    } catch { /* Plattform ohne Notification-Konstruktor */ }
  }
}

/** Zahl der Aufgaben, deren Agent-Lauf fertig ist und auf Prüfung wartet. */
export const toReview = (tasks: Task[]): number => tasks.filter((t) => t.status !== "erledigt" && t.work?.state === "fertig").length;

export interface FileDiff { path: string; kind: "geändert" | "neu" | "gelöscht" | "unverändert"; lines: string[]; truncated: boolean }
export interface WorkDiff { git: boolean; files: FileDiff[] }

/** Kurzzeile zu einem Durchgang: „12 Schritte · 3 min · ≈ 0,42 $“ (nur vorhandene Werte). */
export function statsLine(s?: { turns?: number; ms?: number; costUsd?: number }): string {
  if (!s) return "";
  const out: string[] = [];
  if (s.turns !== undefined) out.push(s.turns === 1 ? "1 Schritt" : `${s.turns} Schritte`);
  if (s.ms !== undefined) out.push(s.ms < 60000 ? `${Math.max(1, Math.round(s.ms / 1000))} s` : `${Math.round(s.ms / 60000)} min`);
  if (s.costUsd !== undefined) out.push(`≈ ${s.costUsd.toFixed(2).replace(".", ",")} $`);
  return out.join(" · ");
}

export interface ChatEvent { n: number; ts: number; role: "user" | "agent" | "tool" | "result" | "system"; text: string; tool?: string; target?: string; isError?: boolean }
export interface ChatPage { items: ChatEvent[]; next: number; gone?: boolean }

/** Absätze eines Agent-Textes (Leerzeile trennt); leere fallen weg. */
export const paragraphs = (t: string): string[] => t.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

/** Placeholder des Eingabefelds je Zustand des Laufs. */
export function composerHint(state: string | undefined): string {
  return state === "läuft" ? "läuft: geht direkt an den Agent"
    : state === "wartet" ? "wartet: wird beim Start an den Auftrag angehängt"
    : state ? "setzt die Session fort" : "startet den Lauf";
}

export type WorkResult ={ ok: true; task: Task } | { ok: false; error: string; dirty?: boolean };

const post = async (url: string, body: unknown): Promise<WorkResult> => {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
    const j = (await r.json().catch(() => ({}))) as Task & { error?: string; dirty?: boolean };
    return r.ok ? { ok: true, task: j } : { ok: false, error: j.error ?? `Fehler ${r.status}`, dirty: !!j.dirty };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
};

/** Aufgaben, die gerade gelöscht werden: Chat-Polling fragt sie nicht mehr ab (sonst 404 nach dem Löschen). */
const gone = new Set<string>();
export const markGone = (id: string) => { gone.add(id); };
export const isGone = (id: string) => gone.has(id);

export const workApi = {
  async preview(text: string): Promise<WorkPreview | null> {
    try { const r = await fetch(`/api/work/preview?text=${encodeURIComponent(text)}`); return r.ok ? ((await r.json()) as WorkPreview) : null; } catch { return null; }
  },
  async options(): Promise<WorkOptions | null> {
    try { const r = await fetch("/api/work/options"); return r.ok ? ((await r.json()) as WorkOptions) : null; } catch { return null; }
  },
  start: (id: string, b: { agent?: string | null; cwd?: string; confirmDirty?: boolean }) => post(`/api/tasks/${id}/start`, b),
  async diff(id: string): Promise<WorkDiff | { error: string }> {
    try { const r = await fetch(`/api/tasks/${id}/diff`); const j = (await r.json()) as WorkDiff & { error?: string }; return r.ok ? j : { error: j.error ?? `Fehler ${r.status}` }; } catch (e) { return { error: e instanceof Error ? e.message : String(e) }; }
  },
  cancel: (id: string) => post(`/api/tasks/${id}/cancel`, {}),
  /** Chat-Verlauf ab Eintrag n (Server: work-chat.ts); bei Fehler null. */
  async chat(id: string, after = 0): Promise<ChatPage | null> {
    try { const r = await fetch(`/api/tasks/${id}/chat?after=${after}`); return r.ok ? ((await r.json()) as ChatPage) : null; } catch { return null; }
  },
  message: (id: string, text: string, confirmDirty = false) => post(`/api/tasks/${id}/message`, { text, ...(confirmDirty ? { confirmDirty: true } : {}) }),
  retry: (id: string, feedback?: string, confirmDirty = false) => post(`/api/tasks/${id}/retry`, { ...(feedback ? { feedback } : {}), ...(confirmDirty ? { confirmDirty: true } : {}) }),
  async setParallel(n: number): Promise<number | null> {
    try {
      const r = await fetch("/api/work/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ maxParallel: n }) });
      return r.ok ? ((await r.json()) as { maxParallel: number }).maxParallel : null;
    } catch { return null; }
  },
};

/** Wer arbeitet woran: je Agent die laufenden/wartenden Aufgaben (Läufe ohne Agent unter „ohne Agent“). Wartende nach Platz. */
export function crewNow(tasks: Task[]): Map<string, Task[]> {
  const m = new Map<string, Task[]>();
  for (const t of tasks) {
    const w = t.work;
    if (!w || (w.state !== "läuft" && w.state !== "wartet") || t.status === "erledigt") continue;
    const k = w.agent ?? "ohne Agent";
    (m.get(k) ?? m.set(k, []).get(k)!).push(t);
  }
  for (const l of m.values()) l.sort((a, b) => (a.work!.state === b.work!.state ? (a.work!.queuePos ?? 0) - (b.work!.queuePos ?? 0) : a.work!.state === "läuft" ? -1 : 1));
  return m;
}

/** Anzeige für die Parallel-Einstellung (0 = unbegrenzt). */
export const parallelLabel = (n: number) => (n === 0 ? "∞" : String(n));
export const PARALLEL_STEPS = [1, 2, 0] as const;
