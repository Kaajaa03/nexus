import type { OvNote } from "./app/wissen/vault-overview";
export interface TreeNode { name: string; path: string; type: "dir" | "file"; children?: TreeNode[] }
export interface GraphData { nodes: { id: string; label: string; folder: string; tags: string[]; mtime: number; unres: number }[]; edges: { source: string; target: string }[]; unresolved: number }
export interface Recent { path: string; title: string; mtime: number }
export interface Health { ok: boolean; vault: { notes: number; files: number; writable: boolean } }
export interface Note {
  path: string; content: string; mtime: number; props: Record<string, unknown>; tags: string[];
  outgoing: { target: string; resolved: string | null }[]; backlinks: string[];
}
export interface Hit { path: string; title: string; snippet: string; score: number }
// NEX-49: Ordnerfarben und gespeicherte Graph-Ansichten (Server-Speicher in server/data)
export interface Farb { key: string; name: string; hex: string }
export interface GraphView { id: string; name: string; created: number; mode: "global" | "lokal"; q: string; tags: string[]; folders: string[]; focus: string | null }
export interface WissenSettings { folders: Record<string, string>; views: GraphView[]; palette: Farb[] }
export type ViewFilter = Pick<GraphView, "mode" | "q" | "tags" | "folders" | "focus">

async function get<T>(u: string): Promise<T> {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u} → ${r.status}`);
  return r.json() as Promise<T>;
}

export const api = {
  health: () => get<Health>("/api/health"),
  tree: () => get<TreeNode[]>("/api/tree"),
  recent: (n = 30) => get<Recent[]>(`/api/recent?n=${n}`),
  overview: () => get<OvNote[]>("/api/overview"),
  tags: () => get<{ tag: string; count: number }[]>("/api/tags"),
  graph: () => get<GraphData>("/api/graph"),
  note: (p: string) => get<Note>(`/api/note?path=${encodeURIComponent(p)}`),
  search: (q: string) => get<Hit[]>(`/api/search?q=${encodeURIComponent(q)}`),
  resolve: (target: string, from?: string) =>
    get<{ path: string }>(`/api/resolve?target=${encodeURIComponent(target)}&from=${encodeURIComponent(from ?? "")}`),
};

// NEX-49: Wissen-Einstellungen (Ordnerfarben, gespeicherte Graph-Ansichten) — reine NEXUS-Daten in server/data.
async function senden<T>(u: string, init: RequestInit): Promise<T> {
  const r = await fetch(u, init);
  if (!r.ok) throw new Error(`${u} → ${r.status}`);
  return r.json() as Promise<T>;
}
const jsonInit = (methode: string, body: unknown): RequestInit =>
  ({ method: methode, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
export const wissenApi = {
  settings: () => get<WissenSettings>("/api/wissen/settings"),
  setFolderColor: (folder: string, color: string | null) =>
    senden<WissenSettings>("/api/wissen/farben", jsonInit("PUT", { folder, color })),
  saveView: (name: string, view: ViewFilter) =>
    senden<GraphView>("/api/wissen/ansichten", jsonInit("POST", { name, view })),
  deleteView: (id: string) =>
    senden<{ ok: true }>(`/api/wissen/ansichten/${encodeURIComponent(id)}`, jsonInit("DELETE", undefined)),
};

export const base = (p: string) => p.split("/").pop()!.replace(/\.md$/, "");
export const ago = (ms: number) => {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60000));
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} d`;
};

export type SaveResult = { ok: true; mtime: number } | { ok: false; kind: "conflict" | "readonly" | "error"; message: string; mtime?: number };
export async function saveNote(path: string, content: string, mtime: number): Promise<SaveResult> {
  const r = await fetch("/api/note", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ path, content, mtime }) });
  const j = (await r.json().catch(() => ({}))) as { mtime?: number; error?: string };
  if (r.ok && j.mtime) return { ok: true, mtime: j.mtime };
  if (r.status === 409) return { ok: false, kind: "conflict", message: "Die Datei wurde außerhalb von NEXUS geändert.", mtime: j.mtime };
  if (r.status === 403) return { ok: false, kind: "readonly", message: "Vault ist schreibgeschützt (Server ohne NEXUS_VAULT_WRITE=1)." };
  return { ok: false, kind: "error", message: j.error ?? `Fehler ${r.status}` };
}

export type StepStatus = "pending" | "active" | "done" | "skipped" | "failed" | "waiting";
export interface Step { id: string; label: string; status: StepStatus; detail?: string; t?: number }
export interface ToolCall { name: string; input: string; output: string; ok: boolean; t: number }
export interface Proposal { title: string; quote: string; source: string; taskId?: string }
export interface Run {
  id: string; request: string; executor: string; status: "running" | "waiting" | "done" | "failed" | "cancelled";
  created: number; finished?: number; steps: Step[]; tools: ToolCall[]; plan?: string; result?: string;
  sources?: { path: string; title: string; mtime: number }[]; proposals?: Proposal[]; verification?: { verified: number; failed: number }; error?: string;
  hits?: { path: string; score: number; why: string[] }[];
}
export interface RunRow { id: string; request: string; status: Run["status"]; created: number; finished?: number; executor: string; sourceCount: number }
export interface Executor { id: string; name: string; kind: string; status: string; detail: string }

// NEX-56: Nachweis — append-only Audit-Log, nur lesend (GET /api/audit).
export type AuditKind = "aufgabe" | "verteilung" | "freigabe" | "automation" | "vault" | "agent" | "lauf" | "sitzung";
export interface SessionDetail {
  id: string; project: string; started: number; ended: number; durationMs: number;
  prompts: { t: number; text: string }[];
  tools: { name: string; count: number; failed: number }[];
  models: { model: string; out: number; in: number; cacheRead: number; cacheCreate: number; costUsd: number | null }[];
  costUsd: number | null; turns: number;
}
export interface AuditEntry { t: number; kind: AuditKind; what: string; target?: string; approved?: boolean; detail?: string; derived?: boolean }
export interface Task { id: string; title: string; status: "offen" | "in Arbeit" | "erledigt"; created: number; updated: number; origin: { runId: string; source: string; quote: string }; assignee: string; evidence?: string; delegation?: { issueId: string; identifier: string; at: number }; repeat?: "täglich" | "werktags" | "wöchentlich" | "monatlich"; repeatNext?: string }

const j = async <T,>(r: Response): Promise<T> => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error((b as { error?: string }).error ?? `Fehler ${r.status}`); return b as T; };
const post = (u: string, body?: unknown, method = "POST") => fetch(u, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
export const runsApi = {
  executors: () => get<Executor[]>("/api/executors"),
  list: () => get<RunRow[]>("/api/runs"),
  get: (id: string) => get<Run>("/api/runs/" + id),
  start: async (request: string, executor: string) => j<Run>(await post("/api/runs", { request, executor })),
  remove: async (id: string) => j<{ ok: true }>(await post(`/api/runs/${id}`, undefined, "DELETE")),
  cancel: async (id: string) => j<{ ok: true }>(await post(`/api/runs/${id}/cancel`)),
  approve: async (id: string, indexes: number[]) => j<Task[]>(await post(`/api/runs/${id}/approve`, { indexes })),
  tasks: () => get<Task[]>("/api/tasks"),
  /** Kommentar weckt eine delegierte Aufgabe (der Server leitet ihn an den Agent weiter, `hinweis` sagt was geschah). */
  patchTask: async (id: string, patch: Partial<Pick<Task, "status" | "evidence" | "title">> & { comment?: string; skill?: string; project?: string | null; prio?: "hoch" | "mittel" | "niedrig" | null; due?: string | null; repeat?: "täglich" | "werktags" | "wöchentlich" | "monatlich" | null; steps?: { id: string; title: string; done: boolean; taskId?: string }[] }) => j<Task & { hinweis?: string }>(await post("/api/tasks/" + id, patch, "PATCH")),
  /** `dispatch: false` = nicht automatisch an Paperclip verteilen (Tab Arbeit startet lokal per „Starten“). */
  addTask: async (title: string, description = "", dispatch = true, skill?: string, extra: { prio?: string; due?: string; repeat?: string; parentId?: string; project?: string } = {}) => j<Task & { hinweis?: string; verteilung?: { agent?: string; identifier?: string; error?: string } }>(await post("/api/tasks", { title, description, ...(dispatch ? {} : { dispatch: false }), ...(skill ? { skill } : {}), ...(extra.prio && extra.prio !== "mittel" ? { prio: extra.prio } : {}), ...(extra.due ? { due: extra.due } : {}), ...(extra.repeat ? { repeat: extra.repeat } : {}), ...(extra.parentId ? { parentId: extra.parentId } : {}), ...(extra.project ? { project: extra.project } : {}) })),
  /** Vorschlag für Schritte (speichert nichts). */
  planTask: async (id: string) => j<{ steps: { id: string; title: string; done: boolean }[]; source: "claude" | "lokal" }>(await post(`/api/tasks/${id}/plan`, {})),
  deleteTask: async (id: string) => j<{ ok: true }>(await post("/api/tasks/" + id, undefined, "DELETE")),
};

// Nachweis (NEX-56): nur lesend — es gibt keinen Schreib-Endpoint.
export const auditApi = {
  list: (n = 200) => get<{ items: AuditEntry[] }>(`/api/audit?n=${n}`),
  /** Tageschronik: Audit + abgeleitete Einträge (Vault, Sitzungen). */
  /** Detail einer vergangenen Claude-Code-Sitzung (nur Prompts, Werkzeuge, Tokens). */
  session: (id: string) => get<SessionDetail>(`/api/sessions/${encodeURIComponent(id)}`),
  verlaufWeek: () => get<WeekSummary>("/api/verlauf/week"),
  verlauf: (days = 7) => get<{ items: AuditEntry[] }>(`/api/verlauf?days=${days}`),
};

export interface WeekCounts { done: number; created: number; runsOk: number; runsFail: number; costUsd: number; notes: number }
export interface WeekSummary extends WeekCounts { overdue: number; since: number; prev: WeekCounts }
