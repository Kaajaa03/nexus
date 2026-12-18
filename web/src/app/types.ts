export interface Source { path: string; title: string; mtime: number }
export interface Proposal { title: string; quote: string; source: string; taskId?: string }
export interface Step { id: string; label: string; status: "pending" | "active" | "done" | "skipped" | "failed" | "waiting"; detail?: string }
export interface Run {
  id: string; request: string; executor: string; status: "running" | "waiting" | "done" | "failed" | "cancelled";
  created: number; finished?: number; hits?: { path: string; score: number }[]; steps: Step[]; result?: string; sources?: Source[]; proposals?: Proposal[];
  verification?: { verified: number; failed: number }; error?: string;
}
export interface RunSummary { id: string; request: string; status: Run["status"]; created: number; executor: string; sourceCount: number }
export interface Task {
  id: string; title: string; status: "offen" | "in Arbeit" | "erledigt"; created: number;
  updated?: number; evidence?: string; comments?: { at: number; text: string }[];
  delegation?: { issueId: string; identifier: string; at: number };
  origin: { runId: string; source: string; quote: string }; assignee: "Nutzer" | "Agent";
  description?: string;
  /** Skill für den lokalen Lauf (Name) und warum; null = keiner. */
  skill?: string | null; skillWhy?: string;
  /** Projekt (Vault-Projektnotiz) und Grund der automatischen Zuordnung. */
  project?: string; projectWhy?: string;
  /** Letzter Paperclip-Issue-Status der Delegation (z. B. "blocked"), vom Server-Sync. */
  issueStatus?: string;
  /** Lokaler Agent-Lauf (Tab Arbeit, server/src/work-runner.ts). */
  work?: TaskWork;
  /** Priorität (fehlt = mittel) und Fälligkeit YYYY-MM-DD. */
  prio?: "hoch" | "mittel" | "niedrig"; due?: string;
  /** Wiederholung; beim Erledigen legt der Server die Folgeaufgabe an (repeatNext = deren Fälligkeit). */
  repeat?: "täglich" | "werktags" | "wöchentlich" | "monatlich"; repeatNext?: string;
  /** Checkliste; `taskId` = als Unteraufgabe angelegt. */
  steps?: TaskStep[]; parentId?: string;
}
export interface TaskStep { id: string; title: string; done: boolean; taskId?: string }
export type WorkState = "wartet" | "läuft" | "fertig" | "fehler" | "abgebrochen";
export interface TaskWork {
  agent: string | null; cwd: string; why: { agent: string; cwd: string }; state: WorkState; queuePos?: number;
  sessionId?: string; started?: number; finished?: number; result?: string; error?: string; files?: string[]; stats?: { turns?: number; ms?: number; costUsd?: number };
  log?: { ts: number; tool: string; target: string }[];
  attempts: { sessionId?: string; started: number; finished?: number; state: string }[];
}
export interface ExecutorInfo { id: string; name: string; kind: "lokal" | "ki"; status: string; detail: string }
export type AttentionKind = "Freigabe" | "Fehler" | "Aufgabe";
/** `since` steuert die Blinkgeschwindigkeit im Meldetableau, `at` ist der Zeitpunkt der Ursache (ms), falls bekannt. */
export interface AttentionItem { since?: number; at?: number; id: string; kind: AttentionKind; title: string; meta: string; action: { type: "run"; id: string } | { type: "note"; path: string; quote?: string } | { type: "url"; url: string } | { type: "view"; view: "agents" | "wissen" | "aufgaben" | "coach" | "automationen" | "halle"; task?: string } }

export type ApprovalSource = "run" | "paperclip" | "automation" | "coach";
/** Eine Entscheidung über einen vorhandenen Endpoint. `pick`: Run-Vorschläge, der Body bekommt `indexes` aus der Auswahl. */
export interface ApprovalAction { kind: "approve" | "reject"; label: string; method: "POST" | "DELETE"; url: string; body?: Record<string, unknown>; pick?: boolean; done: string }
/**
 * Eine echte wartende Freigabe aus einer der Quellen (Aggregator `approvals.ts`). `ref` ist die ID in der Quelle,
 * `createdAt` null = Alter unbekannt (gilt nie als veraltet).
 */
export interface Approval {
  id: string; source: ApprovalSource; title: string; detail: string; createdAt: number | null; actions: ApprovalAction[];
  ref: string; type?: string; by?: string; name?: string;
}
