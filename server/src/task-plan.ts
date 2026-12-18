/** Aufgaben: Priorität/Fälligkeit/Schritte validieren und Schritte vorschlagen (Claude ohne Werkzeuge oder lokaler Fallback). */
import { randomUUID } from "node:crypto";
import { runCli, type Invocation } from "./ai.ts";

export const PRIOS = ["hoch", "mittel", "niedrig"] as const;
export type Prio = (typeof PRIOS)[number];
export interface TaskStep { id: string; title: string; done: boolean; taskId?: string }

export const STEPS_MAX = 20;
const STEP_TITLE_MAX = 200;

export const isPrio = (v: unknown): v is Prio => typeof v === "string" && (PRIOS as readonly string[]).includes(v);

/** YYYY-MM-DD und ein echtes Kalenderdatum (kein 2026-02-31). */
export function isDue(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Schritte aus einem PATCH-Body prüfen und bereinigen; Fehlertext beginnt mit „Ungültig“ (→ HTTP 400). */
export function validSteps(v: unknown): TaskStep[] | string {
  if (!Array.isArray(v)) return "Ungültige Schritte: Liste erwartet.";
  if (v.length > STEPS_MAX) return `Ungültige Schritte: höchstens ${STEPS_MAX}.`;
  const seen = new Set<string>();
  const out: TaskStep[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") return "Ungültiger Schritt.";
    const s = x as Record<string, unknown>;
    const title = typeof s.title === "string" ? s.title.trim() : "";
    if (!title || title.length > STEP_TITLE_MAX) return `Ungültiger Schritt: Titel 1–${STEP_TITLE_MAX} Zeichen.`;
    if (typeof s.done !== "boolean") return "Ungültiger Schritt: done muss true/false sein.";
    const id = typeof s.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(s.id) ? s.id : null;
    if (!id || seen.has(id)) return "Ungültiger Schritt: ID fehlt oder doppelt.";
    seen.add(id);
    if (s.taskId !== undefined && (typeof s.taskId !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(s.taskId))) return "Ungültiger Schritt: taskId.";
    out.push({ id, title, done: s.done, ...(typeof s.taskId === "string" ? { taskId: s.taskId } : {}) });
  }
  return out;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, STEP_TITLE_MAX);
const uniq = (l: string[]) => { const seen = new Set<string>(); return l.filter((x) => { const k = x.toLowerCase(); return seen.has(k) ? false : (seen.add(k), true); }); };
export const toSteps = (titles: string[]): TaskStep[] => titles.map((title) => ({ id: randomUUID(), title, done: false }));

/** Antwort von Claude lesen: JSON-Liste (auch im Codeblock oder mit Text drumherum), Strings oder {title}; 2–7 Einträge, sonst null. */
export function parseClaudeSteps(text: string): string[] | null {
  const cands: string[] = [];
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence) cands.push(fence[1]);
  cands.push(text);
  const a = text.indexOf("["), b = text.lastIndexOf("]");
  if (a >= 0 && b > a) cands.push(text.slice(a, b + 1));
  for (const c of cands) {
    let j: unknown;
    try { j = JSON.parse(c.trim()); } catch { continue; }
    const arr = Array.isArray(j) ? j : j && typeof j === "object" && Array.isArray((j as { steps?: unknown }).steps) ? (j as { steps: unknown[] }).steps : null;
    if (!arr) continue;
    const titles = uniq(arr.map((x) => (typeof x === "string" ? x : x && typeof x === "object" && typeof (x as { title?: unknown }).title === "string" ? (x as { title: string }).title : "")).map(clean).filter((x) => x.length >= 2)).slice(0, 7);
    if (titles.length >= 2) return titles;
  }
  return null;
}

/** Text an Zeilen-, Aufzählungs- und Satzgrenzen teilen. */
function splitText(text: string): string[] {
  const parts: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/^\s*(?:[-*•–]|\d{1,2}[.)])\s+/, "");
    for (const s of l.split(/(?<=[.!?;])\s+/)) parts.push(clean(s.replace(/[.;!?]$/, "")));
  }
  return uniq(parts.filter((x) => x.length >= 3));
}

/** Lokaler Vorschlag ohne KI: Beschreibung, sonst Titel teilen; unter 2 Teilen das Gerüst Verstehen / Umsetzen / Prüfen. */
export function fallbackSteps(title: string, description = ""): string[] {
  for (const src of [description, title]) {
    const p = splitText(src);
    if (p.length >= 2) return p.slice(0, 7);
  }
  return ["Verstehen: Ziel und Umfang klären", "Umsetzen: Änderung durchführen", "Prüfen: Ergebnis kontrollieren"];
}

export function planPrompt(title: string, description = ""): string {
  return [
    "Zerlege die folgende Aufgabe in 3 bis 7 konkrete, kurze Arbeitsschritte (Deutsch, je höchstens 100 Zeichen, in sinnvoller Reihenfolge).",
    "Antworte nur mit einer JSON-Liste von Strings, ohne weiteren Text. Du hast keine Werkzeuge und brauchst keine.",
    "",
    `Aufgabe: ${title}`,
    ...(description ? [`Beschreibung: ${description}`] : []),
  ].join("\n");
}

/** Einmaliger Aufruf ohne Werkzeuge (`--tools ""`), Prompt über stdin. Windows-Shims brauchen eine Shell. */
export function planInvocation(exe: string, model: string): Invocation {
  const base = ["-p", "--model", model, "--no-session-persistence", "--permission-mode", "default", "--tools", ""];
  if (/\.(cmd|bat)$/i.test(exe)) return { cmd: `"${exe}" ${base.map((x) => (/^[A-Za-z0-9_.-]+$/.test(x) ? x : `"${x.replace(/"/g, "")}"`)).join(" ")}`, args: [], shell: true };
  return { cmd: exe, args: base, shell: false };
}
export const askPlan = (exe: string, model: string, prompt: string, timeoutMs = 60000): Promise<string> => runCli(planInvocation(exe, model), prompt, timeoutMs);

/** Vorschlag erzeugen: Claude (falls bereit), sonst/bei Fehler lokal. Speichert nichts. */
export async function proposeSteps(t: { title: string; description?: string }, ask?: (prompt: string) => Promise<string>): Promise<{ steps: TaskStep[]; source: "claude" | "lokal" }> {
  if (ask) {
    try {
      const titles = parseClaudeSteps(await ask(planPrompt(t.title, t.description)));
      if (titles) return { steps: toSteps(titles), source: "claude" };
    } catch { /* Fallback */ }
  }
  return { steps: toSteps(fallbackSteps(t.title, t.description)), source: "lokal" };
}
