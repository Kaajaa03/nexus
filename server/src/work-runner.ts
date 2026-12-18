/** Läufer für lokale Arbeit: startet `claude -p` je Aufgabe, liest stream-json, pflegt Task.work. FIFO-Schlange mit maxParallel. */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { maskSecrets } from "./live.ts";
import type { Engine, Task, TaskWork } from "./runs.ts";
import type { ChatIn, WorkChat } from "./work-chat.ts";

import { PERMISSION_MODES } from "./config.ts";
import { skillPromptLine } from "./skills.ts";
const NAME_RE = /^[A-Za-z0-9_-]+$/;
const FILE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const LOG_MAX = 30;

export interface ParsedLine {
  sessionId?: string;
  /** Erstes Werkzeug der Zeile (Vertrag); `tools` enthält alle (eine Nachricht kann mehrere haben). */
  tool?: { tool: string; target: string; file?: string };
  tools?: { tool: string; target: string; file?: string }[];
  /** Chat-Ereignisse der Zeile in Reihenfolge (Agent-Text, Werkzeuge, Werkzeugergebnisse). */
  chat?: Omit<ChatIn, "ts">[];
  result?: { text: string; isError: boolean; stats?: { turns?: number; ms?: number; costUsd?: number } };
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

const rel = (file: string, cwd: string): string => {
  const r = path.relative(cwd, file);
  return (r && !r.startsWith("..") && !path.isAbsolute(r) ? r : file).split(path.sep).join("/");
};

export function parseStreamLine(line: string, cwd: string): ParsedLine | null {
  if (!line.trim()) return null;
  let j: any;
  try { j = JSON.parse(line); } catch { return null; }
  if (!j || typeof j !== "object") return null;
  if (j.type === "system" && j.subtype === "init" && typeof j.session_id === "string") return { sessionId: j.session_id };
  if (j.type === "result") {
    const isError = j.is_error === true || (typeof j.subtype === "string" && j.subtype.startsWith("error"));
    const stats = { turns: num(j.num_turns), ms: num(j.duration_ms), costUsd: num(j.total_cost_usd) };
    const has = Object.values(stats).some((v) => v !== undefined);
    return { result: { text: typeof j.result === "string" ? j.result : "", isError, ...(has ? { stats } : {}) } };
  }
  if (j.type === "user" && Array.isArray(j.message?.content)) {
    const chat: NonNullable<ParsedLine["chat"]> = [];
    for (const b of j.message.content) {
      if (b?.type !== "tool_result") continue;
      const raw = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((x: any) => (typeof x?.text === "string" ? x.text : "")).join(" ") : "";
      chat.push({ role: "tool", text: maskSecrets(raw.replace(/\s+/g, " ").trim()).slice(0, 300), ...(b.is_error === true ? { isError: true } : {}) });
    }
    return chat.length ? { chat } : null;
  }
  if (j.type === "assistant" && Array.isArray(j.message?.content)) {
    const tools: NonNullable<ParsedLine["tools"]> = [];
    const chat: NonNullable<ParsedLine["chat"]> = [];
    for (const b of j.message.content) {
      if (b?.type === "text" && typeof b.text === "string" && b.text.trim()) { chat.push({ role: "agent", text: b.text.trim() }); continue; }
      if (b?.type !== "tool_use" || !b.name) continue;
      const i = b.input ?? {};
      const fp: unknown = i.file_path ?? i.notebook_path;
      const file = FILE_TOOLS.has(b.name) && typeof fp === "string" && fp ? rel(fp, cwd) : undefined;
      const raw = typeof i.file_path === "string" ? rel(i.file_path, cwd) : String(i.path ?? i.command ?? i.pattern ?? i.description ?? "");
      const x = { tool: String(b.name), target: maskSecrets(raw.replace(/\s+/g, " ")).slice(0, 90), ...(file ? { file } : {}) };
      tools.push(x);
      chat.push({ role: "tool", text: "", tool: x.tool, target: x.target });
    }
    if (tools.length || chat.length) return { ...(tools.length ? { tool: tools[0], tools } : {}), ...(chat.length ? { chat } : {}) };
  }
  return null;
}

export function buildPrompt(t: { title: string; description?: string; skill?: string | null; steps?: { title: string; done: boolean }[] }, cwd: string, feedback?: string, resume = false, notes: string[] = []): string {
  const extra = notes.map((n) => `Nachricht vom Nutzer: ${n}`);
  if (resume && feedback) return [`Rückmeldung vom Nutzer: ${feedback}`, ...extra].join("\n");
  const skill = skillPromptLine(t.skill);
  const open = (t.steps ?? []).filter((s) => !s.done);
  return [
    ...(skill ? [skill] : []),
    `Aufgabe aus NEXUS: ${t.title}`,
    ...(t.description ? [t.description] : []),
    ...(open.length ? ["", "Offene Schritte (der Reihe nach abarbeiten):", ...open.map((s, i) => `${i + 1}. ${s.title}`)] : []),
    ...(feedback ? [`Rückmeldung vom Nutzer: ${feedback}`] : []),
    "",
    `Arbeite im Ordner ${cwd}. Nicht committen, nicht pushen, nichts außerhalb dieses Ordners ändern.`,
    "Prüfe dein Ergebnis (Tests, falls vorhanden). Antworte zum Schluss kurz auf Deutsch:",
    "was geändert (Dateien), wie geprüft, was offen ist.",
    ...(extra.length ? ["", ...extra] : []),
  ].join("\n");
}

export interface StartArgs { agent: string | null; cwd: string; why: { agent: string; cwd: string }; feedback?: string; resume?: boolean }
/** Bekannte CLI-Fehler in eine Handlungsanweisung übersetzen. */
export const explainError = (text: string): string =>
  /not logged in|please run \/login/i.test(text) ? "Claude CLI ist nicht angemeldet. Im Terminal einmal `claude` starten und /login ausführen."
    : text.trim() || "Lauf meldete einen Fehler";

export interface RunnerOpts { exe: string | null; permissionMode: string; timeoutMin: number; maxParallel: () => number; spawnFn?: typeof spawn; onEnd?: (t: Task, state: "fertig" | "fehler" | "abgebrochen") => void; chat?: WorkChat }

interface Job {
  taskId: string; a: StartArgs; resume: boolean; sessionId?: string;
  child?: ChildProcess; timer?: NodeJS.Timeout;
  buf: string; stderr: string; log: NonNullable<TaskWork["log"]>; files: string[];
  result?: ParsedLine["result"];
  done: boolean; timedOut: boolean; slot: boolean;
  /** Offene Durchgänge: gesendete Nachrichten ohne result; bei 0 wird stdin geschlossen. */
  pending: number; stdinClosed: boolean;
  /** Nachrichten, die nach result kamen, bevor der Prozess beendet war: werden nach dem Ende als Resume gestartet. */
  followUp?: string[];
}

const quote = (s: string) => `"${s.replace(/"/g, "")}"`;

export class WorkRunner {
  private jobs = new Map<string, Job>();
  private queue: Job[] = [];
  private live = new Set<Job>();
  constructor(private engine: Engine, private o: RunnerOpts) {}

  get running(): number { return this.live.size; }
  get queued(): number { return this.queue.length; }

  private task(id: string): Task | undefined { return this.engine.tasks.find((t) => t.id === id); }

  start(taskId: string, a: StartArgs): Task | string {
    if (!this.o.exe) return "Claude CLI nicht gefunden";
    if (!PERMISSION_MODES.includes(this.o.permissionMode)) return "ungültiger Rechte-Modus";
    const t = this.task(taskId);
    if (!t) return "Aufgabe nicht gefunden";
    if (this.jobs.has(taskId) || t.work?.state === "wartet" || t.work?.state === "läuft") return "läuft bereits";
    if (a.agent !== null && !NAME_RE.test(a.agent)) return "ungültiger Agent";
    try { if (!fs.statSync(a.cwd).isDirectory()) return "Ordner fehlt"; } catch { return "Ordner fehlt"; }
    const resume = a.resume === true && !!t.work?.sessionId;
    const job: Job = { taskId, a, resume, sessionId: resume ? t.work!.sessionId : undefined, buf: "", stderr: "", log: [], files: [], done: false, timedOut: false, slot: false, pending: 0, stdinClosed: false };
    this.jobs.set(taskId, job);
    const max = this.o.maxParallel();
    const queued = max > 0 && this.live.size >= max;
    const prev = t.work?.attempts ?? [];
    const out = this.engine.setWork(taskId, {
      agent: a.agent, cwd: a.cwd, why: a.why, state: queued ? "wartet" : "läuft", queuePos: queued ? this.queue.length + 1 : undefined,
      sessionId: job.sessionId, pid: undefined, started: queued ? undefined : Date.now(), finished: undefined,
      result: undefined, error: undefined, files: undefined, log: undefined, stats: undefined,
      attempts: [...prev, { sessionId: job.sessionId, started: Date.now(), state: queued ? "wartet" : "läuft" }].slice(-20),
    }, { status: "in Arbeit", assignee: "Agent" });
    if (!out) { this.jobs.delete(taskId); return "Aufgabe nicht gefunden"; }
    if (!resume) this.chat(taskId, { role: "user", text: [t.title, t.description].filter(Boolean).join("\n\n") });
    this.chat(taskId, { role: "system", text: queued ? `Wartet in der Schlange (Platz ${this.queue.length + 1})` : `Gestartet: ${a.agent ?? "ohne Agent"} in ${a.cwd}${resume ? " (Session fortgesetzt)" : ""}` });
    if (queued) this.queue.push(job); else this.launch(job);
    return out;
  }

  private chat(taskId: string, e: ChatIn) { try { this.o.chat?.append(taskId, e); } catch { /* Chat ist Beiwerk */ } }

  /** Nachricht in den laufenden Prozess (stdin). false, wenn nichts läuft oder stdin schon zu ist. */
  say(taskId: string, text: string): boolean {
    const job = this.jobs.get(taskId);
    if (!job || job.done || !job.slot || !text.trim()) return false;
    if (job.stdinClosed) { // Lauf schließt gerade: nicht abweisen, sondern nach dem Ende fortsetzen
      if (!job.result || job.result.isError || !this.task(taskId)?.work?.sessionId && !job.sessionId) return false;
      job.followUp = [...(job.followUp ?? []), text].slice(-20);
      return true;
    }
    if (!job.child?.stdin) return false;
    job.pending++;
    this.send(job, text);
    return true;
  }

  private send(job: Job, text: string) {
    try { job.child?.stdin?.write(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text }] } }) + "\n"); } catch { /* Prozess beendet */ }
  }

  private launch(job: Job) {
    const { a } = job;
    const base = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--permission-mode", this.o.permissionMode];
    if (a.agent) base.push("--agent", a.agent);
    if (job.resume && job.sessionId) base.push("--resume", job.sessionId);
    const exe = this.o.exe!;
    const sp = this.o.spawnFn ?? spawn;
    const shell = /\.(cmd|bat)$/i.test(exe);
    job.slot = true; this.live.add(job);
    let child: ChildProcess;
    try {
      child = shell
        ? sp(`${quote(exe)} ${base.map((x) => (/^[A-Za-z0-9_.-]+$/.test(x) ? x : quote(x))).join(" ")}`, [], { cwd: a.cwd, shell: true, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
        : sp(exe, base, { cwd: a.cwd, shell: false, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    } catch (e) {
      this.release(job);
      this.finish(job, "fehler", { error: `Start fehlgeschlagen: ${(e as Error).message}` });
      return;
    }
    job.child = child;
    const t = this.task(job.taskId);
    this.write(job, { pid: child.pid });
    if (job.done) return; // Aufgabe während des Starts gelöscht: write hat schon beendet
    job.timer = setTimeout(() => { job.timedOut = true; this.kill(job); this.finish(job, "fehler", { error: `Zeitüberschreitung nach ${this.o.timeoutMin} min` }); }, Math.max(1, this.o.timeoutMin * 60000));
    child.stdout?.on("data", (d) => this.onData(job, String(d)));
    child.stderr?.on("data", (d) => { job.stderr = (job.stderr + d).slice(-2000); });
    child.on("error", (e) => { this.release(job); this.finish(job, "fehler", { error: `Start fehlgeschlagen: ${e.message}` }); });
    child.on("close", (code) => {
      if (job.buf.trim()) this.onLine(job, job.buf);
      job.buf = "";
      this.release(job);
      if (job.done) return;
      if (job.result) this.finish(job, job.result.isError ? "fehler" : "fertig", job.result.isError ? { error: explainError(job.result.text), result: job.result.text } : { result: job.result.text });
      else {
        const tail = job.stderr.trim().slice(-300);
        this.finish(job, "fehler", { error: tail ? `Prozess endete ohne Ergebnis (Code ${code}): ${tail}` : `Prozess endete ohne Ergebnis (Code ${code})` });
      }
    });
    child.stdin?.on("error", () => { /* Prozess beendet vor dem Schreiben */ });
    const notes = t?.work?.pendingNotes;
    if (notes?.length) this.write(job, { pendingNotes: undefined });
    job.pending = 1;
    this.send(job, buildPrompt({ title: t?.title ?? "", description: t?.description, skill: t?.skill, steps: t?.steps }, a.cwd, a.feedback, job.resume, notes));
  }

  private onData(job: Job, s: string) {
    job.buf += s;
    if (job.buf.length > 2_000_000) job.buf = job.buf.slice(-2_000_000); // Ausgabe ohne Zeilenende nicht unbegrenzt puffern
    let i: number;
    while ((i = job.buf.indexOf("\n")) >= 0) {
      const line = job.buf.slice(0, i); job.buf = job.buf.slice(i + 1);
      this.onLine(job, line);
    }
  }

  private onLine(job: Job, line: string) {
    if (job.done) return;
    const p = parseStreamLine(line, job.a.cwd);
    if (!p) return;
    const patch: Partial<TaskWork> = {};
    if (p.sessionId) {
      if (/^[A-Za-z0-9-]{1,64}$/.test(p.sessionId)) { job.sessionId = p.sessionId; patch.sessionId = p.sessionId; } // geht später in die Kommandozeile (--resume)
      const at = this.task(job.taskId)?.work?.attempts;
      if (at?.length) patch.attempts = at.map((x, k) => (k === at.length - 1 ? { ...x, sessionId: p.sessionId } : x));
    }
    for (const x of p.tools ?? []) {
      job.log.push({ ts: Date.now(), tool: x.tool, target: x.target });
      if (x.file && !job.files.includes(x.file)) job.files.push(x.file);
    }
    if (p.tools) { job.log = job.log.slice(-LOG_MAX); patch.log = job.log; patch.files = job.files; }
    for (const c of p.chat ?? []) this.chat(job.taskId, c);
    if (p.result) {
      job.result = p.result;
      this.chat(job.taskId, { role: "result", text: p.result.text, ...(p.result.isError ? { isError: true } : {}) });
      job.pending = Math.max(0, job.pending - 1);
      if (job.pending === 0 && !job.stdinClosed) { job.stdinClosed = true; try { job.child?.stdin?.end(); } catch { /* egal */ } }
    }
    if (Object.keys(patch).length) this.write(job, patch);
  }

  /** Schreibt in die eigene Aufgabe; ist sie weg (gelöscht), wird der Prozess beendet und nichts mehr geschrieben. */
  private write(job: Job, patch: Partial<TaskWork>, extra?: Parameters<Engine["setWork"]>[2]) {
    if (job.done) return;
    if (!this.engine.setWork(job.taskId, patch, extra)) { job.done = true; this.jobs.delete(job.taskId); this.dequeue(job); this.kill(job); }
  }

  private finish(job: Job, state: "fertig" | "fehler" | "abgebrochen", p0: { result?: string; error?: string }) {
    const p = job.result?.stats ? { ...p0, stats: job.result.stats } : p0;
    if (job.done) return;
    job.done = true; this.jobs.delete(job.taskId);
    if (job.timer) clearTimeout(job.timer);
    const t = this.task(job.taskId);
    if (!t?.work) return;
    if (state === "abgebrochen") this.chat(job.taskId, { role: "system", text: p0.error ?? "Abgebrochen" });
    else if (state === "fehler" && !job.result) this.chat(job.taskId, { role: "system", text: p0.error ?? "Fehler", isError: true });
    const at = t.work.attempts;
    const attempts = at.map((x, k) => (k === at.length - 1 ? { ...x, finished: Date.now(), state } : x));
    this.engine.setWork(job.taskId, { state, finished: Date.now(), queuePos: undefined, pid: undefined, attempts, ...p },
      state === "fertig" ? undefined : { status: "offen", assignee: "Nutzer" });
    const after = this.task(job.taskId);
    if (after) try { this.o.onEnd?.(after, state); } catch (e) { console.error("[nexus] work onEnd:", e); }
    if (job.followUp?.length && state === "fertig") {
      const r = this.start(job.taskId, { ...job.a, feedback: job.followUp.join("\n"), resume: true });
      if (typeof r === "string") this.chat(job.taskId, { role: "system", text: `Nachricht konnte nicht gesendet werden: ${r}`, isError: true });
    }
  }

  private kill(job: Job) {
    const c = job.child;
    if (!c) return;
    if (job.timer) clearTimeout(job.timer);
    try {
      if (process.platform === "win32" && c.pid) spawnSync("taskkill", ["/T", "/F", "/PID", String(c.pid)], { windowsHide: true, stdio: "ignore" });
      c.kill();
    } catch { /* schon beendet */ }
  }

  private release(job: Job) {
    if (!job.slot) return;
    job.slot = false; this.live.delete(job);
    this.pump();
  }

  private dequeue(job: Job) {
    const i = this.queue.indexOf(job);
    if (i >= 0) { this.queue.splice(i, 1); this.renumber(); }
  }

  private renumber() {
    this.queue.forEach((j, k) => { const w = this.task(j.taskId)?.work; if (w && w.queuePos !== k + 1) this.write(j, { queuePos: k + 1 }); });
  }

  private pump() {
    const max = this.o.maxParallel();
    while (this.queue.length && (max <= 0 || this.live.size < max)) {
      const j = this.queue.shift()!;
      if (j.done) continue;
      const at = this.task(j.taskId)?.work?.attempts;
      this.chat(j.taskId, { role: "system", text: `Gestartet: ${j.a.agent ?? "ohne Agent"} in ${j.a.cwd}` });
      this.write(j, { state: "läuft", queuePos: undefined, started: Date.now(), ...(at?.length ? { attempts: at.map((x, k) => (k === at.length - 1 ? { ...x, state: "läuft" } : x)) } : {}) });
      if (!j.done) this.launch(j);
    }
    this.renumber();
  }

  cancel(taskId: string): boolean {
    const job = this.jobs.get(taskId);
    if (!job || job.done) return false;
    this.dequeue(job);
    this.finish(job, "abgebrochen", {});
    this.kill(job);
    this.pump();
    return true;
  }

  onBoot(): void {
    for (const t of [...this.engine.tasks]) {
      const w = t.work;
      if (!w || (w.state !== "wartet" && w.state !== "läuft")) continue;
      const at = w.attempts.map((x, k) => (k === w.attempts.length - 1 ? { ...x, finished: Date.now(), state: "abgebrochen" } : x));
      this.engine.setWork(t.id, { state: "abgebrochen", error: "abgebrochen (NEXUS neu gestartet)", queuePos: undefined, pid: undefined, finished: Date.now(), attempts: at }, { status: "offen", assignee: "Nutzer" });
    }
  }

  stopAll(): void {
    for (const job of [...this.jobs.values()]) {
      if (job.done) continue;
      this.dequeue(job);
      this.finish(job, "abgebrochen", { error: "abgebrochen (NEXUS beendet)" });
      this.kill(job);
    }
    this.queue = [];
  }
}
