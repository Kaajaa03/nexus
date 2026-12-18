/** Routen für den Tab „Arbeit“: Vorschau/Optionen, Start/Abbrechen/Nochmal, Parallelität. Agent nur aus gelesenen Definitionen. */
import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { readDefs } from "./crew.ts";
import { readStore, writeStore } from "./store.ts";
import { workDiff } from "./work-diff.ts";
import { isDirty, listFolders, pickAgent, pickFolder } from "./work-pick.ts";
import type { Engine, Task } from "./runs.ts";
import type { StartArgs, WorkRunner } from "./work-runner.ts";
import type { WorkChat } from "./work-chat.ts";
import { pickTaskSkill, type SkillInfo } from "./skills.ts";
import { proposeSteps } from "./task-plan.ts";
import { activeProjects, matchProject } from "./projects.ts";

const NAME_RE = /^[A-Za-z0-9_-]+$/;

/** work-settings.json: Parallelität (überschreibt den Config-Standard) und zuletzt benutzter Ordner. */
export class WorkSettings {
  private data: { maxParallel?: number; lastCwd?: string };
  constructor(private file: string, private fallback: number) {
    const j = readStore<{ maxParallel?: unknown; lastCwd?: unknown }>(file) ?? {};
    this.data = {
      ...(Number.isInteger(j.maxParallel) && (j.maxParallel as number) >= 0 && (j.maxParallel as number) <= 8 ? { maxParallel: j.maxParallel as number } : {}),
      ...(typeof j.lastCwd === "string" ? { lastCwd: j.lastCwd } : {}),
    };
  }
  get maxParallel(): number { return this.data.maxParallel ?? this.fallback; }
  get lastCwd(): string | null { return this.data.lastCwd ?? null; }
  private save() { writeStore(this.file, this.data); }
  setMaxParallel(n: number) { this.data.maxParallel = n; this.save(); }
  setLastCwd(p: string) { if (this.data.lastCwd !== p) { this.data.lastCwd = p; this.save(); } }
}

export interface WorkDeps {
  engine: Engine; runner: WorkRunner; settings: WorkSettings;
  agentsDir: string; transcriptsDir: string; vault: string;
  defaultAgent: string | null; exe: boolean; permissionMode: string;
  /** true/false aus `claude auth status`, null = unbekannt */
  loggedIn?: () => boolean | null;
  audit?: (what: string, target?: string) => void;
  chat?: WorkChat;
  /** Einmaliger Claude-Aufruf ohne Werkzeuge für „In Schritte zerlegen“ (Prompt → Text); fehlt = nur lokaler Vorschlag. */
  planAsk?: (prompt: string) => Promise<string>;
  /** Skill-Katalog für die automatische Skill-Wahl (Automation „Lokaler Agent“). */
  skills?: () => SkillInfo[];
}

export const workEndAudit = (t: Task, state: string): string => `Agent ${state === "fertig" ? "fertig" : state === "abgebrochen" ? "abgebrochen" : "fehlgeschlagen"}: ${t.work?.agent ?? "ohne Agent"} in ${t.work?.cwd ?? "?"}: ${t.title}`;

export const NOT_LOGGED_IN = "Claude CLI ist nicht angemeldet. Im Terminal einmal `claude` starten und /login ausführen.";

const sameDir = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

export interface WorkController {
  startNew(title: string, description: string, agent: string | null, cwd: string | null): Promise<{ ok: boolean; taskId?: string; agent?: string | null; cwd?: string; error?: string }>;
}

const PLAN_MAX_PARALLEL = 2;
export function registerWork(app: Hono, d: WorkDeps): WorkController {
  const agents = () => readDefs(d.agentsDir).defs;
  const folders = () => listFolders({ transcriptsDir: d.transcriptsDir, vault: d.vault });
  const task = (id: string): Task | undefined => d.engine.tasks.find((t) => t.id === id);
  const busyElsewhere = (cwd: string, except?: string) => d.engine.tasks.some((t) => t.id !== except && (t.work?.state === "wartet" || t.work?.state === "läuft") && sameDir(t.work.cwd, cwd));
  const textOf = (t: Task) => `${t.title} ${t.description ?? ""}`;

  app.get("/api/work/preview", (c) => {
    const text = (c.req.query("text") ?? "").slice(0, 2400);
    const a = pickAgent(text, agents().map((x) => x.name), d.defaultAgent);
    const f = pickFolder(text, folders(), d.settings.lastCwd);
    return c.json({ agent: a.agent, agentWhy: a.why, cwd: f.cwd, cwdWhy: f.why, dirty: f.cwd ? isDirty(f.cwd) || busyElsewhere(f.cwd) : false });
  });

  app.get("/api/work/options", (c) => c.json({
    agents: agents().map((x) => ({ name: x.name, model: x.model, description: x.description })),
    folders: folders(), maxParallel: d.settings.maxParallel, running: d.runner.running, queued: d.runner.queued,
    exe: d.exe, permissionMode: d.permissionMode, loggedIn: d.loggedIn ? d.loggedIn() : null,
  }));

  app.put("/api/work/settings", async (c) => {
    const b = await c.req.json<{ maxParallel?: unknown }>().catch(() => ({} as { maxParallel?: unknown }));
    const n = b.maxParallel;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 8) return c.json({ error: "maxParallel muss eine ganze Zahl von 0 bis 8 sein (0 = unbegrenzt)." }, 400);
    d.settings.setMaxParallel(n);
    return c.json({ maxParallel: n });
  });

  type Reply = { status: 200; task: Task } | { status: 400 | 404 | 409; body: { error: string; dirty?: true } };
  const begin = (t: Task, a: StartArgs, confirmDirty: boolean): Reply => {
    if (t.status === "erledigt") return { status: 400, body: { error: "Aufgabe ist schon erledigt." } };
    if (d.loggedIn?.() === false) return { status: 400, body: { error: NOT_LOGGED_IN } };
    if (t.delegation && t.status === "in Arbeit") return { status: 400, body: { error: `Aufgabe läuft in Paperclip (${t.delegation.identifier}).` } };
    if (!confirmDirty && ((!a.resume && isDirty(a.cwd)) || busyElsewhere(a.cwd, t.id)))
      return { status: 409, body: { error: "Ordner hat offene Änderungen oder wird gerade von einer anderen Aufgabe benutzt.", dirty: true } };
    const r = d.runner.start(t.id, a);
    if (typeof r === "string") return { status: r === "läuft bereits" ? 409 : r === "Aufgabe nicht gefunden" ? 404 : 400, body: { error: r } };
    d.settings.setLastCwd(a.cwd);
    d.audit?.(`Agent gestartet: ${a.agent ?? "ohne Agent"} in ${a.cwd}: ${t.title}`, t.id);
    return { status: 200, task: r };
  };

  app.post("/api/tasks/:id/start", async (c) => {
    const t = task(c.req.param("id"));
    if (!t) return c.json({ error: "Aufgabe nicht gefunden" }, 404);
    const b = await c.req.json<{ agent?: unknown; cwd?: unknown; confirmDirty?: unknown }>().catch(() => ({} as { agent?: unknown; cwd?: unknown; confirmDirty?: unknown }));
    const names = agents().map((x) => x.name);
    const list = folders();
    const text = textOf(t);
    let agent: string | null; let agentWhy: string;
    if (b.agent === undefined) ({ agent, why: agentWhy } = pickAgent(text, names, d.defaultAgent));
    else if (b.agent === null) { agent = null; agentWhy = "Ohne Agent gewählt"; }
    else if (typeof b.agent === "string" && NAME_RE.test(b.agent) && names.includes(b.agent)) { agent = b.agent; agentWhy = "Manuell gewählt"; }
    else return c.json({ error: "Unbekannter Agent" }, 400);
    let cwd: string | null; let cwdWhy: string;
    if (b.cwd === undefined) ({ cwd, why: cwdWhy } = pickFolder(text, list, d.settings.lastCwd));
    else if (typeof b.cwd === "string" && b.cwd) {
      const given = b.cwd;
      try { if (!fs.statSync(given).isDirectory()) return c.json({ error: "Ordner fehlt" }, 400); } catch { return c.json({ error: "Ordner fehlt" }, 400); }
      const known = list.find((x) => sameDir(x, given));
      if (!known) return c.json({ error: "Ordner ist nicht in der Liste bekannter Ordner" }, 400);
      cwd = known; cwdWhy = "Manuell gewählt";
    } else return c.json({ error: "Ungültiger Ordner" }, 400);
    if (!cwd) return c.json({ error: "Kein Ordner gewählt" }, 400);
    const r = begin(t, { agent, cwd, why: { agent: agentWhy, cwd: cwdWhy } }, b.confirmDirty === true);
    return "task" in r ? c.json(r.task) : c.json(r.body, r.status);
  });

  /** Vorschlag für Schritte; speichert nichts (Übernehmen = PATCH steps). Claude nur, wenn CLI bereit und angemeldet. */
  const planning = new Set<string>();
  app.post("/api/tasks/:id/plan", async (c) => {
    const t = task(c.req.param("id"));
    if (!t) return c.json({ error: "Aufgabe nicht gefunden" }, 404);
    const ask = d.exe && d.planAsk && d.loggedIn?.() === true ? d.planAsk : undefined;
    if (planning.has(t.id)) return c.json({ error: "Zerlegen läuft schon" }, 409);
    if (planning.size >= PLAN_MAX_PARALLEL) return c.json({ error: "Zu viele Zerlegungen gleichzeitig, bitte kurz warten" }, 429);
    planning.add(t.id);
    try { return c.json(await proposeSteps(t, ask)); } finally { planning.delete(t.id); }
  });

  app.get("/api/tasks/:id/diff", (c) => {
    const t = task(c.req.param("id"));
    if (!t?.work) return c.json({ error: "Kein Agent-Lauf zu dieser Aufgabe" }, 404);
    if (!fs.existsSync(t.work.cwd)) return c.json({ error: "Ordner fehlt" }, 404);
    return c.json(workDiff(t.work.cwd, t.work.files ?? []));
  });

  app.post("/api/tasks/:id/cancel", (c) => {
    const t = task(c.req.param("id"));
    if (!t) return c.json({ error: "Aufgabe nicht gefunden" }, 404);
    if (!d.runner.cancel(t.id)) return c.json({ error: "Kein laufender oder wartender Lauf" }, 404);
    return c.json(task(t.id));
  });

  app.post("/api/tasks/:id/retry", async (c) => {
    const t = task(c.req.param("id"));
    if (!t) return c.json({ error: "Aufgabe nicht gefunden" }, 404);
    const b = await c.req.json<{ feedback?: unknown; confirmDirty?: unknown }>().catch(() => ({} as { feedback?: unknown; confirmDirty?: unknown }));
    const feedback = typeof b.feedback === "string" ? b.feedback.trim().slice(0, 2000) : "";
    let a: StartArgs;
    if (t.work) {
      a = { agent: t.work.agent, cwd: t.work.cwd, why: t.work.why, ...(feedback ? { feedback, resume: !!t.work.sessionId } : {}) };
    } else {
      const p = pickAgent(textOf(t), agents().map((x) => x.name), d.defaultAgent);
      const f = pickFolder(textOf(t), folders(), d.settings.lastCwd);
      if (!f.cwd) return c.json({ error: "Kein Ordner gewählt" }, 400);
      a = { agent: p.agent, cwd: f.cwd, why: { agent: p.why, cwd: f.why }, ...(feedback ? { feedback } : {}) };
    }
    const r = begin(t, a, b.confirmDirty === true); // Fortsetzen prüft nur, ob ein anderer Lauf im Ordner arbeitet (eigene Änderungen sind erwartet)
    if (!("task" in r)) return c.json(r.body, r.status);
    if (feedback) { d.engine.patchTask(t.id, { comment: feedback }); d.chat?.append(t.id, { role: "user", text: feedback }); }
    return c.json(task(t.id));
  });

  app.get("/api/tasks/:id/chat", (c) => {
    const id = c.req.param("id");
    if (!task(id)) return c.json({ items: [], next: 0, gone: true }); // Polling-Endpunkt: gelöschte Aufgabe = nichts mehr, kein 404
    const after = Number.parseInt(c.req.query("after") ?? "0", 10);
    return c.json(d.chat?.read(id, Number.isFinite(after) && after > 0 ? after : 0) ?? { items: [], next: 0 });
  });

  app.post("/api/tasks/:id/message", async (c) => {
    const t = task(c.req.param("id"));
    if (!t) return c.json({ error: "Aufgabe nicht gefunden" }, 404);
    const b = await c.req.json<{ text?: unknown; confirmDirty?: unknown }>().catch(() => ({} as { text?: unknown; confirmDirty?: unknown }));
    const text = typeof b.text === "string" ? b.text.trim() : "";
    if (!text || text.length > 4000) return c.json({ error: "Nachricht muss 1 bis 4000 Zeichen lang sein." }, 400);
    const w = t.work;
    if (w?.state === "läuft") {
      if (!d.runner.say(t.id, text)) return c.json({ error: "Der Lauf nimmt gerade keine Nachricht mehr an." }, 409);
      d.chat?.append(t.id, { role: "user", text });
      return c.json(task(t.id));
    }
    if (w?.state === "wartet") {
      d.engine.setWork(t.id, { pendingNotes: [...(w.pendingNotes ?? []), text].slice(-20) });
      d.chat?.append(t.id, { role: "user", text });
      d.chat?.append(t.id, { role: "system", text: "Wird beim Start an den Auftrag angehängt." });
      return c.json(task(t.id));
    }
    let a: StartArgs;
    if (w) a = { agent: w.agent, cwd: w.cwd, why: w.why, feedback: text, resume: !!w.sessionId };
    else {
      const p = pickAgent(textOf(t), agents().map((x) => x.name), d.defaultAgent);
      const f = pickFolder(textOf(t), folders(), d.settings.lastCwd);
      if (!f.cwd) return c.json({ error: "Kein Ordner gewählt" }, 400);
      a = { agent: p.agent, cwd: f.cwd, why: { agent: p.why, cwd: f.why }, feedback: text };
    }
    const r = begin(t, a, b.confirmDirty === true);
    if (!("task" in r)) return c.json(r.body, r.status);
    d.chat?.append(t.id, { role: "user", text });
    if (w) d.engine.patchTask(t.id, { comment: text });
    return c.json(task(t.id));
  });

  /** Automation „Lokaler Agent“: Aufgabe anlegen und sofort starten; nie mit confirmDirty (unbeaufsichtigt). */
  return {
    async startNew(title, description, agentIn, cwdIn) {
      const names = agents().map((x) => x.name);
      const list = folders();
      const text = `${title} ${description}`;
      let agent: string | null; let agentWhy: string;
      if (agentIn) {
        if (!NAME_RE.test(agentIn) || !names.includes(agentIn)) return { ok: false, error: `Unbekannter Agent: ${agentIn}` };
        agent = agentIn; agentWhy = "Von Automation gewählt";
      } else ({ agent, why: agentWhy } = pickAgent(text, names, d.defaultAgent));
      let cwd: string | null; let cwdWhy: string;
      if (cwdIn) {
        try { if (!fs.statSync(cwdIn).isDirectory()) return { ok: false, error: "Ordner fehlt" }; } catch { return { ok: false, error: "Ordner fehlt" }; }
        const known = list.find((x) => sameDir(x, cwdIn));
        if (!known) return { ok: false, error: "Ordner ist nicht in der Liste bekannter Ordner" };
        cwd = known; cwdWhy = "Von Automation gewählt";
      } else ({ cwd, why: cwdWhy } = pickFolder(text, list, d.settings.lastCwd));
      if (!cwd) return { ok: false, error: "Kein Ordner gefunden" };
      const t = d.engine.addTask(title, "", description, pickTaskSkill(undefined, title, description, d.skills?.() ?? []));
      if (typeof t === "string") return { ok: false, error: t };
      d.audit?.(`Aufgabe angelegt: ${title}`, t.id);
      const r = begin(t, { agent, cwd, why: { agent: agentWhy, cwd: cwdWhy } }, false);
      if (!("task" in r)) return { ok: false, taskId: t.id, error: `${r.body.error} Die Aufgabe wartet in Arbeit (Offen).` };
      return { ok: true, taskId: t.id, agent, cwd };
    },
  };
}


/** POST /api/tasks: Aufgabe anlegen; die automatische Paperclip-Verteilung entfällt nur bei `dispatch: false` (Tab Arbeit). */
export interface TaskCreateDeps {
  engine: Engine;
  audit: (kind: "aufgabe", what: string, target?: string, approved?: boolean, detail?: string) => void;
  skills?: () => SkillInfo[];
  dispatch: (t: Task) => Promise<{ ok: boolean; error?: string; identifier?: string; agent?: string }>;
}
export function registerTaskCreate(app: Hono, d: TaskCreateDeps): void {
  app.post("/api/tasks", async (c) => {
    const x = await c.req.json<{ title?: string; source?: string; description?: string; dispatch?: boolean; skill?: unknown; prio?: unknown; due?: unknown; parentId?: unknown; repeat?: unknown; project?: unknown }>().catch(() => ({} as { title?: string; source?: string; description?: string; dispatch?: boolean; skill?: unknown; prio?: unknown; due?: unknown; parentId?: unknown; repeat?: unknown; project?: unknown }));
    const desc = typeof x.description === "string" ? x.description : "";
    const sk = pickTaskSkill(x.skill, x.title ?? "", desc, d.skills?.() ?? []);
    if (sk === null) return c.json({ error: "Ungültiger Skill-Name." }, 400);
    const auto = x.project === undefined ? matchProject(`${x.title ?? ""} ${desc}`, activeProjects()) : null;
    const r = d.engine.addTask(x.title ?? "", x.source ?? "", desc, sk, { prio: x.prio, due: x.due, parentId: x.parentId, repeat: x.repeat, project: x.project === null ? undefined : x.project ?? auto?.name, projectWhy: auto?.why });
    if (typeof r === "string") return c.json({ error: r }, 400);
    d.audit("aufgabe", `Aufgabe angelegt: ${r.title}`, r.id, undefined, x.source || undefined);
    if (x.dispatch === false) return c.json(r, 201);
    // Bis zu 3 s auf die Verteilung warten, damit die Antwort den tatsächlich gewählten Agent nennt; sonst läuft sie im Hintergrund weiter.
    const dispatch = d.dispatch(r).catch((e: Error) => ({ ok: false, error: e.message } as { ok: boolean; error?: string; identifier?: string; agent?: string }));
    void dispatch.then((v) => { if (!v.ok) console.error(`[nexus] Auto-Delegation von ${r.title.slice(0, 60)}: ${v.error}`); });
    const v = await Promise.race([dispatch, new Promise<null>((res) => setTimeout(() => res(null), 3000))]);
    return c.json({ ...r, hinweis: "Wird automatisch an einen passenden Agenten verteilt.", ...(v ? { verteilung: v.ok ? { agent: v.agent, identifier: v.identifier } : { error: v.error } } : {}) }, 201);
  });
}
