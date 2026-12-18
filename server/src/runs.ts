import { authStatus } from "./claude.ts";
import { askClaude, composeResult, parseCitations } from "./ai.ts";
import { config } from "./config-instance.ts";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import type { Vault } from "./vault.js";
import { report, retrieve, understand, type Proposal, type Report, type RunEvent, type Source, type StepId } from "./research.js";
import { readStore, writeStore } from "./store.ts";
import { SKILL_NAME_RE } from "./skills.ts";
import { isRepeat, nextDue, type Repeat } from "./repeat.ts";
import { isDue, isPrio, validSteps, type Prio, type TaskStep } from "./task-plan.ts";

export type StepStatus = "pending" | "active" | "done" | "skipped" | "failed" | "waiting";
export interface Step { id: StepId; label: string; status: StepStatus; detail?: string; t?: number }
export interface ToolCall { name: string; input: string; output: string; ok: boolean; t: number }
export interface Run {
  id: string; request: string; executor: string; contextPath: string | null;
  status: "running" | "waiting" | "done" | "failed" | "cancelled"; created: number; finished?: number;
  steps: Step[]; tools: ToolCall[]; understanding?: unknown; hits?: { path: string; score: number; why: string[] }[];
  plan?: string; result?: string; sources?: Source[]; proposals?: (Proposal & { taskId?: string })[]; verification?: { verified: number; failed: number }; error?: string;
}
export interface TaskComment { at: number; text: string }
export interface TaskWork {
  agent: string | null; cwd: string; why: { agent: string; cwd: string };
  state: "wartet" | "läuft" | "fertig" | "fehler" | "abgebrochen";
  queuePos?: number; sessionId?: string; pid?: number; started?: number; finished?: number;
  result?: string; error?: string; files?: string[];
  /** Kennzahlen des letzten Durchgangs aus der result-Zeile (Schritte, Dauer, Kosten in USD laut CLI). */
  stats?: { turns?: number; ms?: number; costUsd?: number };
  log?: { ts: number; tool: string; target: string }[];
  /** Nachrichten vom Nutzer an einen wartenden Lauf; werden beim Start an den Auftrag angehängt. */
  pendingNotes?: string[];
  attempts: { sessionId?: string; started: number; finished?: number; state: string }[];
}
export interface Task {
  id: string; title: string; status: "offen" | "in Arbeit" | "erledigt"; created: number; updated: number;
  origin: { runId: string; source: string; quote: string }; assignee: "Nutzer" | "Agent"; evidence?: string;
  comments?: TaskComment[];
  /** Beschreibung beim Anlegen (optional, z. B. aus einer Vorlage); geht mit in die Delegation. */
  description?: string;
  /** Skill für den lokalen Lauf (Name); null/fehlt = keiner. Wird dem Auftrag vorangestellt. */
  skill?: string | null;
  skillWhy?: string;
  /** Projekt (Name einer Vault-Projektnotiz) und warum (nur bei automatischer Zuordnung). */
  project?: string;
  projectWhy?: string;
  /** Priorität (fehlt = mittel) und Fälligkeit (YYYY-MM-DD). */
  prio?: Prio;
  due?: string;
  /** Wiederholung; beim Erledigen entsteht die Folgeaufgabe (`repeatNext` = deren ID). */
  repeat?: Repeat;
  repeatNext?: string;
  /** Schritte (Checkliste); `taskId` verknüpft einen Schritt mit einer Unteraufgabe. */
  steps?: TaskStep[];
  /** Übergeordnete Aufgabe, wenn diese als Unteraufgabe eines Schritts angelegt wurde. */
  parentId?: string;
  /** Zeitpunkt des Erledigens (für Wochenrückblick; Kommentare an erledigten Aufgaben zählen nicht neu). */
  doneAt?: number;
  delegation?: { issueId: string; identifier: string; at: number };
  /** Letzter gesehener Paperclip-Issue-Status (z. B. "blocked"); nur vom Sync gesetzt. */
  issueStatus?: string;
  /** Lokaler Lauf (claude -p); nur vom WorkRunner gesetzt. */
  work?: TaskWork;
}

const validProject = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim().length <= 100;

const LABELS: Record<StepId, string> = {
  request: "Anfrage", understand: "Verstehen", context: "Kontext holen", plan: "Plan", tools: "Werkzeuge wählen",
  execute: "Ausführen", verify: "Prüfen", result: "Ergebnis", approval: "Freigabe", history: "Verlauf",
};
const ORDER: StepId[] = ["request", "understand", "context", "plan", "tools", "execute", "verify", "result", "approval", "history"];

export interface ExecutorInfo { id: string; name: string; kind: "lokal" | "ki"; status: "bereit" | "nicht angemeldet" | "nicht verfügbar"; detail: string }

export class Engine {
  runs = new Map<string, Run>();
  tasks: Task[] = [];
  private subs = new Map<string, Set<(e: unknown) => void>>();
  private cancelled = new Set<string>();
  private dir: string;
  constructor(private vault: Vault, dir: string, private today: () => string = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; }) {
    this.dir = dir;
    fs.mkdirSync(this.dir, { recursive: true });
    this.load();
  }
  private file(n: string) { return path.join(this.dir, n); }
  private load() {
    for (const r of readStore<Run[]>(this.file("runs.json")) ?? []) {
      if (r.status === "running") { r.status = "failed"; r.error = "Server wurde während des Laufs beendet."; }
      this.runs.set(r.id, r);
    }
    this.tasks = readStore<Task[]>(this.file("tasks.json")) ?? [];
  }
  private persist() {
    writeStore(this.file("runs.json"), [...this.runs.values()].sort((a, b) => a.created - b.created).slice(-200));
    writeStore(this.file("tasks.json"), this.tasks);
  }

  private exCache: { t: number; v: ExecutorInfo[] } | null = null;
  executors(): ExecutorInfo[] {
    if (this.exCache && Date.now() - this.exCache.t < 60000) return this.exCache.v;
    const v = this.computeExecutors();
    this.exCache = { t: Date.now(), v };
    return v;
  }
  private computeExecutors(): ExecutorInfo[] {
    const cli = config.claudeExe;
    let ki: ExecutorInfo = { id: "claude-cli", name: `Claude (${config.claudeModel}, nur Auszüge)`, kind: "ki", status: "nicht verfügbar", detail: "Keine Claude-Code-Datei konfiguriert (NEXUS_CLAUDE_EXE)." };
    if (cli && fs.existsSync(cli)) {
      try {
        const j = authStatus(cli);
        ki = j.loggedIn
          ? { ...ki, status: "bereit", detail: "Angemeldet. Fasst die gefundenen Notizen zusammen und sendet dafür Auszüge an Claude (dein Konto). Antworten ohne gültigen Quellenbezug werden verworfen." }
          : { ...ki, status: "nicht angemeldet", detail: "claude auth status: loggedIn=false. Anmeldung durch den Nutzer nötig." };
      } catch { ki = { ...ki, detail: "claude auth status nicht lesbar." }; }
    }
    const list: ExecutorInfo[] = [{ id: "vault-research", name: "Vault-Recherche (extraktiv, ohne KI)", kind: "lokal", status: "bereit", detail: "Sucht, liest und zitiert Notizen. Interpretiert nichts; jedes Zitat wird gegen die Quelldatei geprüft." }];
    return [...list, ki];
  }

  list() { return [...this.runs.values()].sort((a, b) => b.created - a.created).map(({ id, request, status, created, finished, executor, sources }) => ({ id, request, status, created, finished, executor, sourceCount: sources?.length ?? 0 })); }
  get(id: string) { return this.runs.get(id); }
  subscribe(id: string, fn: (e: unknown) => void) { (this.subs.get(id) ?? this.subs.set(id, new Set()).get(id)!).add(fn); return () => this.subs.get(id)?.delete(fn); }
  private pub(id: string, e: unknown) { this.subs.get(id)?.forEach((f) => f(e)); }

  private step(run: Run, id: StepId, status: StepStatus, detail?: string) {
    const s = run.steps.find((x) => x.id === id)!;
    s.status = status; if (detail !== undefined) s.detail = detail; s.t = Date.now();
    this.pub(run.id, { type: "step", step: s });
  }

  deleteRun(id: string) {
    const r = this.runs.get(id);
    if (!r || r.status === "running") return false;
    this.runs.delete(id); this.persist(); return true;
  }

  cancel(id: string) {
    const r = this.runs.get(id);
    if (!r || r.status !== "running") return false;
    this.cancelled.add(id); return true;
  }

  start(request: string, executor: string, contextPath: string | null): Run {
    const ex = this.executors().find((e) => e.id === executor);
    const run: Run = { id: randomUUID(), request: request.trim().slice(0, 600), executor, contextPath, status: "running", created: Date.now(), steps: ORDER.map((id) => ({ id, label: LABELS[id], status: "pending" as StepStatus })), tools: [] };
    this.runs.set(run.id, run);
    if (!ex || ex.status !== "bereit" || !["vault-research", "claude-cli"].includes(executor)) {
      this.step(run, "request", "failed", ex ? `${ex.name}: ${ex.status}. ${ex.detail}` : "Unbekannter Executor.");
      run.status = "failed"; run.error = ex ? `${ex.name} ist ${ex.status}.` : "Unbekannter Executor."; run.finished = Date.now(); this.persist();
      return run;
    }
    void this.execute(run);
    return run;
  }

  private async execute(run: Run) {
    const tick = () => new Promise<void>((r) => setImmediate(r));
    const stop = async (at: StepId) => {
      await tick();
      if (!this.cancelled.has(run.id)) return false;
      this.step(run, at, "failed", "Vom Nutzer abgebrochen.");
      run.status = "cancelled"; run.finished = Date.now(); this.persist(); this.pub(run.id, { type: "end", status: run.status });
      return true;
    };
    try {
      this.step(run, "request", "done", run.request);
      if (await stop("understand")) return;
      this.step(run, "understand", "active");
      const u = understand(run.request, this.vault);
      run.understanding = u;
      this.step(run, "understand", "done", `Begriffe: ${u.tokens.join(", ") || "–"}${u.scope ? ` · Umfang: ${u.scope}` : ""}${u.decisions ? " · Entscheidungen" : ""}${u.open ? " · offene Punkte" : ""}`);
      if (await stop("context")) return;
      this.step(run, "context", "active");
      const hits = retrieve(u, this.vault, 8);
      run.hits = hits;
      this.step(run, "context", hits.length ? "done" : "failed", hits.length ? `${hits.length} Notizen gefunden` : "Keine passenden Notizen im Vault.");
      if (!hits.length) throw new Error("Keine passenden Notizen gefunden. Anfrage mit konkreteren Begriffen oder einem Projektnamen wiederholen.");
      if (await stop("plan")) return;
      run.plan = `Lese ${hits.length} Notizen (${hits.map((h) => path.posix.basename(h.path, ".md")).slice(0, 4).join(", ")}${hits.length > 4 ? " …" : ""}), extrahiere Kernaussagen, Entscheidungen und offene Punkte mit wörtlichem Zitat, prüfe jedes Zitat gegen die Quelldatei.`;
      this.step(run, "plan", "done", run.plan);
      this.step(run, "tools", "done", `Read × ${hits.length} (nur lesend; Schreiben nicht freigegeben)`);
      if (await stop("execute")) return;
      this.step(run, "execute", "active");
      const emit = (e: RunEvent) => { if (e.type === "tool") { const t = { name: e.name, input: e.input, output: e.output, ok: e.ok, t: Date.now() }; run.tools.push(t); this.pub(run.id, { type: "tool", tool: t }); } };
      const rep: Report = report(run.request, u, hits, this.vault, emit);
      let markdown = rep.markdown;
      if (run.executor === "claude-cli" && config.claudeExe) {
        const texts = rep.sources.map((s) => ({ path: s.path, text: this.vault.readRaw(s.path) }));
        try {
          const ans = await askClaude(config.claudeExe, config.claudeModel, run.request, texts);
          const c = parseCitations(ans, texts.length);
          markdown = composeResult(ans, c, rep.markdown, config.claudeModel);
          run.tools.push({ name: "claude", input: `${texts.length} Auszüge, Modell ${config.claudeModel}`, output: `${c.valid.length} gültige Quellenverweise${c.invalid.length ? `, ${c.invalid.length} ungültige` : ""}`, ok: c.valid.length > 0, t: Date.now() });
        } catch (e) {
          markdown = `> KI nicht verfügbar (${(e as Error).message}). Es gilt der geprüfte Auszug.

${rep.markdown}`;
          run.tools.push({ name: "claude", input: `${texts.length} Auszüge`, output: (e as Error).message, ok: false, t: Date.now() });
        }
      }
      this.step(run, "execute", "done", `${run.tools.length} Werkzeugaufrufe`);
      this.step(run, "verify", "active");
      run.verification = { verified: rep.verified, failed: rep.failed };
      this.step(run, "verify", rep.failed ? "failed" : "done", `${rep.verified} Zitate wörtlich in der Quelle gefunden, ${rep.failed} nicht`);
      run.result = markdown; run.sources = rep.sources; run.proposals = rep.proposals;
      this.step(run, "result", "done", `${rep.sources.length} Quellen`);
      if (rep.proposals.length) { this.step(run, "approval", "waiting", `${rep.proposals.length} Aufgaben vorgeschlagen — nichts wird ohne deine Freigabe angelegt`); run.status = "waiting"; }
      else { this.step(run, "approval", "skipped", "Keine Aktionen vorgeschlagen"); run.status = "done"; }
      this.step(run, "history", "done", "Lauf gespeichert");
      run.finished = Date.now();
    } catch (e) {
      run.status = "failed"; run.error = (e as Error).message; run.finished = Date.now();
      const active = run.steps.find((s) => s.status === "active"); if (active) this.step(run, active.id, "failed", run.error);
      else this.step(run, "context", "failed", run.error);
    }
    this.persist();
    this.pub(run.id, { type: "end", status: run.status });
  }

  /** Freigabe: legt genau die gewählten Vorschläge als Aufgaben an (mit Herkunft und Zitat). */
  approve(id: string, indexes: number[]): Task[] | string {
    const run = this.runs.get(id);
    if (!run?.proposals) return "Lauf oder Vorschläge nicht gefunden.";
    const made: Task[] = [];
    for (const i of indexes) {
      const p = run.proposals[i];
      if (!p || p.taskId) continue;
      const t: Task = { id: randomUUID(), title: p.title, status: "offen", created: Date.now(), updated: Date.now(), origin: { runId: id, source: p.source, quote: p.quote }, assignee: "Nutzer" };
      this.tasks.push(t); p.taskId = t.id; made.push(t);
    }
    if (run.proposals.every((p) => p.taskId)) { const s = run.steps.find((x) => x.id === "approval")!; s.status = "done"; s.detail = "Freigegeben"; if (run.status === "waiting") run.status = "done"; }
    this.persist();
    return made;
  }

  /** Manuelle Aufgabe ohne Recherche-Herkunft (Quelle optional). Erledigt gilt auch hier nur mit Nachweis. */
  addTask(title: string, source = "", description = "", skill?: { name: string; why: string } | null, extra: { prio?: unknown; due?: unknown; parentId?: unknown; repeat?: unknown; project?: unknown; projectWhy?: unknown } = {}): Task | string {
    const t = title.trim();
    if (t.length < 3 || t.length > 300) return "Titel muss 3–300 Zeichen lang sein.";
    if (extra.prio !== undefined && !isPrio(extra.prio)) return "Ungültige Priorität (hoch, mittel, niedrig).";
    if (extra.due !== undefined && extra.due !== "" && !isDue(extra.due)) return "Ungültiges Fälligkeitsdatum (YYYY-MM-DD).";
    if (extra.repeat !== undefined && !isRepeat(extra.repeat)) return "Ungültige Wiederholung (täglich, werktags, wöchentlich, monatlich).";
    if (extra.parentId !== undefined && (typeof extra.parentId !== "string" || !this.tasks.some((x) => x.id === extra.parentId))) return "Ungültige übergeordnete Aufgabe.";
    if (extra.project !== undefined && extra.project !== "" && !validProject(extra.project)) return "Ungültiges Projekt (Text bis 100 Zeichen).";
    const d = description.trim().slice(0, 2000);
    const task: Task = { id: randomUUID(), title: t, status: "offen", created: Date.now(), updated: Date.now(), origin: { runId: "manuell", source: source.slice(0, 300), quote: "" }, assignee: "Nutzer", ...(d ? { description: d } : {}), ...(skill ? { skill: skill.name, skillWhy: skill.why.slice(0, 300) } : {}), ...(extra.prio ? { prio: extra.prio as Prio } : {}), ...(extra.due ? { due: extra.due as string } : {}), ...(extra.parentId ? { parentId: extra.parentId as string } : {}), ...(extra.repeat ? { repeat: extra.repeat as Repeat } : {}), ...(extra.project ? { project: (extra.project as string).trim(), ...(typeof extra.projectWhy === "string" && extra.projectWhy ? { projectWhy: extra.projectWhy.slice(0, 200) } : {}) } : {}) };
    this.tasks.push(task); this.persist(); return task;
  }
  patchTask(id: string, patch: { status?: Task["status"]; evidence?: unknown; title?: unknown; comment?: unknown; skill?: unknown; prio?: unknown; due?: unknown; steps?: unknown; repeat?: unknown; project?: unknown }): Task | string {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return "Aufgabe nicht gefunden.";
    if (t.delegation && patch.status === "erledigt") return `Erledigt wird in Paperclip entschieden (${t.delegation.identifier}); eine delegierte Aufgabe lässt sich hier nicht abschließen.`;
    if (patch.status === "erledigt" && !(typeof patch.evidence === "string" ? patch.evidence : t.evidence ?? "").trim()) return "Erledigt nur mit Nachweis (Evidenz).";
    if (patch.prio !== undefined && patch.prio !== null && !isPrio(patch.prio)) return "Ungültige Priorität (hoch, mittel, niedrig).";
    if (patch.due !== undefined && patch.due !== null && patch.due !== "" && !isDue(patch.due)) return "Ungültiges Fälligkeitsdatum (YYYY-MM-DD).";
    if (patch.repeat !== undefined && patch.repeat !== null && !isRepeat(patch.repeat)) return "Ungültige Wiederholung (täglich, werktags, wöchentlich, monatlich).";
    if (patch.project !== undefined && patch.project !== null && patch.project !== "" && !validProject(patch.project)) return "Ungültiges Projekt (Text bis 100 Zeichen).";
    if (patch.status !== undefined && patch.status !== "offen" && patch.status !== "in Arbeit" && patch.status !== "erledigt") return "Ungültiger Status.";
    if (patch.evidence !== undefined && typeof patch.evidence !== "string") return "Ungültiger Nachweis.";
    if (patch.title !== undefined && typeof patch.title !== "string") return "Ungültiger Titel.";
    if (patch.skill !== undefined && typeof patch.skill !== "string") return "Ungültiger Skill-Name.";
    if (typeof patch.skill === "string" && patch.skill !== "" && !SKILL_NAME_RE.test(patch.skill)) return "Ungültiger Skill-Name.";
    let comment: string | undefined;
    if (patch.comment !== undefined) {
      if (typeof patch.comment !== "string") return "Ungültiger Kommentar.";
      comment = patch.comment.trim();
      if (!comment) return "Ungültiger Kommentar: darf nicht leer sein.";
    }
    let steps = patch.steps === undefined ? undefined : validSteps(patch.steps);
    if (typeof steps === "string") return steps;
    if (steps && t.steps) {
      // Vom Server gesetzte Erledigung (Unteraufgabe fertig) nicht durch veralteten Client-Stand zurücknehmen.
      const old = new Map(t.steps.map((x) => [x.id, x]));
      steps = steps.map((x) => {
        const o = old.get(x.id);
        return !x.done && o?.done && o.taskId && this.tasks.find((y) => y.id === o.taskId)?.status === "erledigt" ? { ...x, done: true } : x;
      });
    }
    if (patch.status) { if (patch.status === "erledigt" && t.status !== "erledigt") t.doneAt = Date.now(); else if (patch.status !== "erledigt") delete t.doneAt; t.status = patch.status; }
    if (patch.prio !== undefined) { if (patch.prio === null || patch.prio === "mittel") delete t.prio; else t.prio = patch.prio as Prio; }
    if (patch.due !== undefined) { if (!patch.due) delete t.due; else t.due = patch.due as string; }
    if (patch.repeat !== undefined) { if (patch.repeat === null) delete t.repeat; else t.repeat = patch.repeat as Repeat; }
    if (patch.project !== undefined) { if (!patch.project) { delete t.project; delete t.projectWhy; } else { t.project = (patch.project as string).trim(); delete t.projectWhy; } }
    if (steps !== undefined) { if (steps.length) t.steps = steps; else delete t.steps; }
    if (patch.evidence !== undefined) t.evidence = (patch.evidence as string).slice(0, 2000);
    if (patch.title) t.title = (patch.title as string).slice(0, 300);
    if (patch.skill !== undefined) {
      if (patch.skill === "") { t.skill = null; t.skillWhy = undefined; }
      else { t.skill = patch.skill as string; t.skillWhy = "Manuell gewählt"; }
    }
    if (comment !== undefined) t.comments = [...(t.comments ?? []), { at: Date.now(), text: comment.slice(0, 2000) }].slice(-100);
    if (patch.status === "erledigt") { this.syncParentStep(t); this.spawnRepeat(t); }
    t.updated = Date.now(); this.persist(); return t;
  }
  /** Wiederkehrende Aufgabe erledigt → genau eine Folgeaufgabe (offen, Nutzer), verlinkt über `repeatNext`. */
  private spawnRepeat(t: Task) {
    if (!t.repeat || t.repeatNext) return;
    const next: Task = {
      id: randomUUID(), title: t.title, status: "offen", created: Date.now(), updated: Date.now(),
      origin: { runId: "manuell", source: "Wiederholung", quote: "" }, assignee: "Nutzer",
      ...(t.description ? { description: t.description } : {}),
      ...(t.skill ? { skill: t.skill, skillWhy: t.skillWhy } : {}),
      ...(t.prio ? { prio: t.prio } : {}), ...(t.project ? { project: t.project } : {}), repeat: t.repeat,
      due: nextDue(t.due, t.repeat, this.today()),
      ...(t.steps?.length ? { steps: t.steps.map(({ taskId: _x, ...st }) => ({ ...st, done: false })) } : {}),
    };
    this.tasks.push(next); t.repeatNext = next.id;
  }
  /** Unteraufgabe erledigt → der verknüpfte Schritt der übergeordneten Aufgabe gilt als erledigt. */
  private syncParentStep(child: Task) {
    const p = child.parentId ? this.tasks.find((x) => x.id === child.parentId) : undefined;
    let hit = false;
    for (const s of p?.steps ?? []) if (s.taskId === child.id && !s.done) { s.done = true; hit = true; }
    if (hit && p) p.updated = Date.now();
  }
  /** Speichert nur die Verknuepfung zum Paperclip-Issue (Paperclip bleibt Eigentuemer von Titel/Status). */
  linkDelegation(taskId: string, issueId: string, identifier: string): Task | string {
    const t = this.tasks.find((x) => x.id === taskId);
    if (!t) return "Aufgabe nicht gefunden.";
    if (t.delegation) return "Aufgabe ist bereits delegiert.";
    t.delegation = { issueId, identifier, at: Date.now() };
    t.assignee = "Agent"; t.updated = Date.now(); this.persist(); return t;
  }
  /** Kanban folgt dem Paperclip-Issue-Status; nur vom Sync-Dienst aufgerufen, nicht per HTTP. */
  applyDelegationState(taskId: string, issueStatus: string, evidence?: string): Task | string {
    const t = this.tasks.find((x) => x.id === taskId);
    if (!t) return "Aufgabe nicht gefunden.";
    if (!t.delegation) return "Aufgabe ist nicht delegiert.";
    if (issueStatus === "done") { if (t.status !== "erledigt") t.doneAt = Date.now(); t.status = "erledigt"; t.evidence = (evidence ?? "").slice(0, 2000) || `Paperclip: ${t.delegation.identifier} auf erledigt gesetzt.`; }
    else if (issueStatus === "cancelled") { t.status = "offen"; t.evidence = (evidence ?? "").slice(0, 2000) || `Paperclip: ${t.delegation.identifier} abgebrochen.`; }
    else if (issueStatus === "in_progress") t.status = "in Arbeit";
    else if (issueStatus === "todo") t.status = "offen";
    if (t.status === "erledigt") this.syncParentStep(t);
    t.updated = Date.now(); this.persist(); return t;
  }
  /** Merkt den Paperclip-Issue-Status (Lane „Blockiert“, Halle-Attention); schreibt nur bei Änderung. */
  noteIssueStatus(taskId: string, issueStatus: string): boolean {
    const t = this.tasks.find((x) => x.id === taskId);
    if (!t?.delegation || t.issueStatus === issueStatus) return false;
    t.issueStatus = issueStatus; this.persist(); return true;
  }
  /** Setzt/ändert den lokalen Lauf einer Aufgabe (null = löschen). null als Ergebnis: Aufgabe unbekannt (z. B. gelöscht). */
  setWork(id: string, patch: Partial<TaskWork> | null, extra?: { status?: Task["status"]; assignee?: Task["assignee"] }): Task | null {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return null;
    if (patch === null) delete t.work;
    else {
      const next = { ...(t.work ?? {}), ...patch } as Record<string, unknown>;
      for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
      t.work = next as unknown as TaskWork;
    }
    if (extra?.status) t.status = extra.status;
    if (extra?.assignee) t.assignee = extra.assignee;
    t.updated = Date.now(); this.persist(); return t;
  }
  deleteTask(id: string) { const n = this.tasks.length; this.tasks = this.tasks.filter((t) => t.id !== id); this.persist(); return this.tasks.length < n; }
}
