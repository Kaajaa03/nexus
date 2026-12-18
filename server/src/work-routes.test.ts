import { describe, it, expect, beforeEach } from "vitest";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Hono } from "hono";
import { Engine, type Task } from "./runs.ts";
import { WorkRunner } from "./work-runner.ts";
import { NOT_LOGGED_IN, registerTaskCreate, workEndAudit, registerWork, WorkSettings } from "./work-routes.ts";
import { resetFolderCache } from "./work-pick.ts";
import { WorkChat } from "./work-chat.ts";

let dir = "", repo = "", plain = "", engine: Engine, app: Hono, runner: WorkRunner, settings: WorkSettings, audits: string[] = [], spawned: string[][] = [], written: string[] = [], chat: WorkChat;

const fakeSpawn = ((cmd: string, args: string[]) => {
  spawned.push([cmd, ...args]);
  const c = new EventEmitter() as any;
  c.pid = undefined; c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
  c.stdin = Object.assign(new EventEmitter(), { write(x: string) { written.push(x); return true; }, end() { /* */ } });
  c.kill = () => { setImmediate(() => c.emit("close", null)); return true; };
  return c;
}) as never;

const j = (method: string, url: string, body?: unknown) =>
  app.request(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const mkTask = (title = "Bug in Nexus fixen") => engine.addTask(title) as Task;
const g = (cwd: string, ...a: string[]) => spawnSync("git", ["-C", cwd, ...a], { encoding: "utf8" });

beforeEach(() => {
  resetFolderCache();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-wrt-"));
  repo = path.join(dir, "nexus"); plain = path.join(dir, "plain"); fs.mkdirSync(repo); fs.mkdirSync(plain);
  g(repo, "init"); g(repo, "config", "user.email", "t@t"); g(repo, "config", "user.name", "t");
  fs.writeFileSync(path.join(repo, "a.txt"), "1"); g(repo, "add", "."); g(repo, "commit", "-m", "x");
  const ag = path.join(dir, "agents"); fs.mkdirSync(ag);
  for (const n of ["kayy-coder", "kayy-tester"]) fs.writeFileSync(path.join(ag, `${n}.md`), `---\nname: ${n}\ndescription: ${n} Beschreibung\nmodel: sonnet\n---\nText`);
  const tr = path.join(dir, "tr", "proj"); fs.mkdirSync(tr, { recursive: true });
  fs.writeFileSync(path.join(tr, "s1.jsonl"), JSON.stringify({ type: "user", cwd: repo }) + "\n");
  fs.writeFileSync(path.join(tr, "s2.jsonl"), JSON.stringify({ type: "user", cwd: plain }) + "\n");
  const vault = path.join(dir, "vault"); fs.mkdirSync(vault);
  engine = new Engine({} as never, path.join(dir, "data"));
  settings = new WorkSettings(path.join(dir, "data", "work-settings.json"), 2);
  audits = []; spawned = []; written = []; chat = new WorkChat(path.join(dir, "chat"));
  runner = new WorkRunner(engine, { exe: path.join(dir, "fake.cmd"), permissionMode: "auto", timeoutMin: 1, maxParallel: () => settings.maxParallel, spawnFn: fakeSpawn, chat, onEnd: (tk, st) => audits.push(`${workEndAudit(tk, st)}|${tk.id}`) });
  app = new Hono();
  registerWork(app, { engine, runner, settings, agentsDir: ag, transcriptsDir: path.join(dir, "tr"), vault, defaultAgent: null, exe: true, permissionMode: "auto", chat, audit: (what, target) => audits.push(`${what}|${target ?? ""}`) });
});

describe("GET /api/work/preview + options", () => {
  it("Vorschau: Agent und Ordner mit Grund, dirty", async () => {
    const r = await (await j("GET", "/api/work/preview?text=" + encodeURIComponent("E2E Test für Nexus"))).json();
    expect(r).toMatchObject({ agent: "kayy-tester", cwd: repo, dirty: false });
    expect(r.agentWhy).toMatch(/Stichwort/); expect(r.cwdWhy).toMatch(/nexus/);
    fs.writeFileSync(path.join(repo, "a.txt"), "2");
    expect((await (await j("GET", "/api/work/preview?text=Nexus")).json()).dirty).toBe(true);
  });
  it("Optionen", async () => {
    const o = await (await j("GET", "/api/work/options")).json();
    expect(o.agents).toEqual([{ name: "kayy-coder", model: "sonnet", description: "kayy-coder Beschreibung" }, { name: "kayy-tester", model: "sonnet", description: "kayy-tester Beschreibung" }]);
    expect(o.folders).toEqual(expect.arrayContaining([repo, plain]));
    expect(o).toMatchObject({ maxParallel: 2, running: 0, queued: 0, exe: true, permissionMode: "auto" });
  });
});

describe("POST /api/tasks/:id/start", () => {
  it("automatisch gewählt, Audit, lastUsed", async () => {
    const t = mkTask("Lauf in plain simpel");
    const res = await j("POST", `/api/tasks/${t.id}/start`, {});
    expect(res.status).toBe(200);
    const b = await res.json();
    expect(b.work).toMatchObject({ cwd: plain, agent: "kayy-coder", state: "läuft" });
    expect(audits[0]).toContain("Agent gestartet: kayy-coder in " + plain);
    expect(spawned[0].join(" ")).toContain("--agent kayy-coder");
    expect(JSON.parse(fs.readFileSync(path.join(dir, "data", "work-settings.json"), "utf8")).lastCwd).toBe(plain);
  });
  it("dirty ohne confirm → 409, mit confirmDirty → 200", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "2");
    const t = mkTask();
    const r1 = await j("POST", `/api/tasks/${t.id}/start`, { cwd: repo });
    expect(r1.status).toBe(409); expect(await r1.json()).toMatchObject({ dirty: true });
    expect(engine.tasks[0].work).toBeUndefined();
    expect((await j("POST", `/api/tasks/${t.id}/start`, { cwd: repo, confirmDirty: true })).status).toBe(200);
  });
  it("Doppelstart → 409 ohne dirty", async () => {
    const t = mkTask();
    expect((await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain })).status).toBe(200);
    const r = await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    expect(r.status).toBe(409); expect((await r.json()).dirty).toBeUndefined();
    expect(spawned).toHaveLength(1);
  });
  it("Zweite Aufgabe im selben Ordner warnt wie dirty", async () => {
    const a = mkTask("Aufgabe eins"), b = mkTask("Aufgabe zwei");
    expect((await j("POST", `/api/tasks/${a.id}/start`, { cwd: plain })).status).toBe(200);
    expect((await j("POST", `/api/tasks/${b.id}/start`, { cwd: plain })).status).toBe(409);
  });
  it("fehlender Ordner → 400 Ordner fehlt; unbekannter/ungültiger Agent → 400; unbekannte Aufgabe → 404", async () => {
    const t = mkTask();
    const gone = path.join(dir, "weg");
    const r = await j("POST", `/api/tasks/${t.id}/start`, { cwd: gone });
    expect(r.status).toBe(400); expect((await r.json()).error).toBe("Ordner fehlt");
    fs.rmSync(plain, { recursive: true });
    resetFolderCache();
    expect((await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain })).status).toBe(400);
    expect((await j("POST", `/api/tasks/${t.id}/start`, { agent: "böse; calc", cwd: repo })).status).toBe(400);
    expect((await j("POST", `/api/tasks/${t.id}/start`, { agent: "kayy-unbekannt", cwd: repo })).status).toBe(400);
    expect((await j("POST", `/api/tasks/nope/start`, {})).status).toBe(404);
    expect(spawned).toHaveLength(0);
  });
  it("Ordner außerhalb der bekannten Liste → 400", async () => {
    const t = mkTask(); const other = path.join(dir, "fremd"); fs.mkdirSync(other);
    expect((await j("POST", `/api/tasks/${t.id}/start`, { cwd: other })).status).toBe(400);
  });
  it("erledigte oder in Paperclip laufende Aufgabe → 400", async () => {
    const t = mkTask();
    engine.patchTask(t.id, { status: "erledigt", evidence: "ok" });
    expect((await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain })).status).toBe(400);
  });
});

describe("cancel + retry", () => {
  it("cancel → 200 Task, danach 404", async () => {
    const t = mkTask();
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    const r = await j("POST", `/api/tasks/${t.id}/cancel`);
    expect(r.status).toBe(200); expect((await r.json()).work.state).toBe("abgebrochen");
    expect(audits.some((a) => a.startsWith("Agent abgebrochen"))).toBe(true);
    expect((await j("POST", `/api/tasks/${t.id}/cancel`)).status).toBe(404);
  });
  it("retry mit Feedback + sessionId → resume und Kommentar; sonst frisch", async () => {
    const t = mkTask();
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    runner.cancel(t.id); await new Promise((r) => setTimeout(r, 20));
    engine.setWork(t.id, { sessionId: "s-9" });
    const r = await j("POST", `/api/tasks/${t.id}/retry`, { feedback: "kürzer bitte" });
    expect(r.status).toBe(200);
    expect(spawned[1].join(" ")).toContain("--resume s-9");
    expect(engine.tasks[0].comments!.map((c) => c.text)).toEqual(["kürzer bitte"]);
    expect(engine.tasks[0].work!.attempts).toHaveLength(2);
    runner.cancel(t.id); await new Promise((r) => setTimeout(r, 20));
    const r3 = await j("POST", `/api/tasks/${t.id}/retry`, {});
    expect(r3.status, JSON.stringify(await r3.clone().json())).toBe(200);
    expect(spawned[2].join(" ")).not.toContain("--resume");
  });
  it("retry auf laufender Aufgabe → 409", async () => {
    const t = mkTask();
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    expect((await j("POST", `/api/tasks/${t.id}/retry`, {})).status).toBe(409);
  });
});

describe("Chat: GET chat + POST message", () => {
  const roles = (id: string) => chat.read(id).items.map((e) => `${e.role}:${e.text.slice(0, 20)}`);
  it("GET: gone bei unbekannt, Items ab n", async () => {
    { const g = await j("GET", "/api/tasks/nope/chat"); expect(g.status).toBe(200); expect(await g.json()).toMatchObject({ gone: true, items: [] }); }
    const t = mkTask("Lauf in plain");
    expect(await (await j("GET", `/api/tasks/${t.id}/chat`)).json()).toEqual({ items: [], next: 0 });
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    const all = await (await j("GET", `/api/tasks/${t.id}/chat`)).json();
    expect(all.items.map((e: { role: string }) => e.role)).toEqual(["user", "system"]);
    expect((await (await j("GET", `/api/tasks/${t.id}/chat?after=${all.items[0].n}`)).json()).items).toHaveLength(1);
  });
  it("Validierung: leer / zu lang → 400, unbekannt → 404", async () => {
    const t = mkTask();
    expect((await j("POST", `/api/tasks/${t.id}/message`, { text: "  " })).status).toBe(400);
    expect((await j("POST", `/api/tasks/${t.id}/message`, { text: "x".repeat(4001) })).status).toBe(400);
    expect((await j("POST", `/api/tasks/${t.id}/message`, {})).status).toBe(400);
    expect((await j("POST", `/api/tasks/nope/message`, { text: "hi" })).status).toBe(404);
  });
  it("kein Lauf: startet automatisch mit Nachricht im Prompt; dirty → 409 ohne Start", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "2");
    const t = mkTask("Bug in Nexus fixen");
    const r1 = await j("POST", `/api/tasks/${t.id}/message`, { text: "los" });
    expect(r1.status).toBe(409); expect(await r1.json()).toMatchObject({ dirty: true });
    expect(spawned).toHaveLength(0); expect(chat.read(t.id).items).toHaveLength(0);
    const r2 = await j("POST", `/api/tasks/${t.id}/message`, { text: "los", confirmDirty: true });
    expect(r2.status).toBe(200); expect((await r2.json()).work.state).toBe("läuft");
    expect(JSON.parse(written[0]).message.content[0].text).toContain("Rückmeldung vom Nutzer: los");
    expect(roles(t.id)).toEqual(["user:Bug in Nexus fixen", "system:Gestartet: kayy-code", "user:los"]);
  });
  it("läuft: geht per stdin in den Prozess und in den Chat", async () => {
    const t = mkTask();
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    const r = await j("POST", `/api/tasks/${t.id}/message`, { text: "und bitte Tests" });
    expect(r.status).toBe(200);
    expect(written).toHaveLength(2);
    expect(JSON.parse(written[1])).toEqual({ type: "user", message: { role: "user", content: [{ type: "text", text: "und bitte Tests" }] } });
    expect(roles(t.id).at(-1)).toBe("user:und bitte Tests");
    expect(spawned).toHaveLength(1);
  });
  it("wartet: Notiz wird gemerkt, an den Prompt angehängt, Start verbraucht sie", async () => {
    settings.setMaxParallel(1);
    const a = mkTask("Aufgabe eins"), b = mkTask("Aufgabe zwei");
    await j("POST", `/api/tasks/${a.id}/start`, { cwd: plain });
    await j("POST", `/api/tasks/${b.id}/start`, { cwd: repo });
    expect(engine.tasks.find((x) => x.id === b.id)!.work!.state).toBe("wartet");
    expect((await j("POST", `/api/tasks/${b.id}/message`, { text: "bitte klein" })).status).toBe(200);
    expect(engine.tasks.find((x) => x.id === b.id)!.work!.pendingNotes).toEqual(["bitte klein"]);
    expect(spawned).toHaveLength(1);
    runner.cancel(a.id); await new Promise((r) => setTimeout(r, 50));
    expect(spawned).toHaveLength(2);
    expect(JSON.parse(written.at(-1)!).message.content[0].text).toContain("Nachricht vom Nutzer: bitte klein");
    expect(engine.tasks.find((x) => x.id === b.id)!.work!.pendingNotes).toBeUndefined();
  });
  it("abgebrochen mit sessionId: setzt die Session fort (resume), Kommentar + Chat", async () => {
    const t = mkTask();
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    runner.cancel(t.id); await new Promise((r) => setTimeout(r, 20));
    engine.setWork(t.id, { sessionId: "s-7" });
    const r = await j("POST", `/api/tasks/${t.id}/message`, { text: "weiter so" });
    expect(r.status).toBe(200);
    expect(spawned[1].join(" ")).toContain("--resume s-7");
    expect(JSON.parse(written.at(-1)!).message.content[0].text).toBe("Rückmeldung vom Nutzer: weiter so");
    expect(engine.tasks[0].comments!.map((c) => c.text)).toEqual(["weiter so"]);
    expect(roles(t.id).at(-1)).toBe("user:weiter so");
  });
  it("abgebrochen ohne sessionId: frischer Lauf mit Rückmeldung", async () => {
    const t = mkTask();
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    runner.cancel(t.id); await new Promise((r) => setTimeout(r, 20));
    expect((await j("POST", `/api/tasks/${t.id}/message`, { text: "nochmal" })).status).toBe(200);
    expect(spawned[1].join(" ")).not.toContain("--resume");
    expect(JSON.parse(written.at(-1)!).message.content[0].text).toContain("Rückmeldung vom Nutzer: nochmal");
  });
});

describe("PUT /api/work/settings", () => {
  it("0–8 ganzzahlig, persistiert; sonst 400", async () => {
    for (const bad of [9, -1, 1.5, "2", null]) expect((await j("PUT", "/api/work/settings", { maxParallel: bad })).status).toBe(400);
    expect((await j("PUT", "/api/work/settings", {})).status).toBe(400);
    const r = await j("PUT", "/api/work/settings", { maxParallel: 0 });
    expect(r.status).toBe(200); expect(await r.json()).toEqual({ maxParallel: 0 });
    expect(new WorkSettings(path.join(dir, "data", "work-settings.json"), 2).maxParallel).toBe(0);
    expect((await (await j("GET", "/api/work/options")).json()).maxParallel).toBe(0);
  });
});

describe("POST /api/tasks dispatch-Opt-out", () => {
  it("dispatch:false ruft die Verteilung nicht auf und liefert weder hinweis noch verteilung", async () => {
    let calls = 0;
    const a = new Hono();
    registerTaskCreate(a, { engine, audit: () => {}, dispatch: async () => { calls++; return { ok: true, agent: "X", identifier: "N-1" }; } });
    const post = (body: unknown) => a.request("/api/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const r = await post({ title: "Ohne Verteilung", dispatch: false });
    expect(r.status).toBe(201);
    const b = await r.json();
    expect(b.title).toBe("Ohne Verteilung"); expect(b.hinweis).toBeUndefined(); expect(b.verteilung).toBeUndefined();
    expect(calls).toBe(0);
    const r2 = await post({ title: "Mit Verteilung" });
    expect(calls).toBe(1);
    expect((await r2.json()).verteilung).toEqual({ agent: "X", identifier: "N-1" });
  });
});

describe("Review-Befunde", () => {
  it("retry prüft, ob im selben Ordner schon ein anderer Lauf arbeitet (409), confirmDirty startet trotzdem", async () => {
    const a = mkTask("Nexus eins"), b = mkTask("Nexus zwei");
    expect((await j("POST", `/api/tasks/${a.id}/start`, { cwd: repo })).status).toBe(200);
    const r = await j("POST", `/api/tasks/${b.id}/retry`, {});
    expect(r.status).toBe(409);
    expect((await r.json()).dirty).toBe(true);
    expect((await j("POST", `/api/tasks/${b.id}/retry`, { confirmDirty: true })).status).toBe(200);
  });
  it("Starten einer Aufgabe, die währenddessen gelöscht wird, hinterlässt keinen Lauf", async () => {
    const t = mkTask();
    const del = engine.deleteTask.bind(engine);
    // Löschen genau zwischen Start-Annahme und Prozessstart simulieren
    const orig = runner["launch"].bind(runner);
    runner["launch"] = (job: never) => { del(t.id); orig(job); };
    await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    await new Promise((r) => setImmediate(r));
    expect(engine.tasks.find((x) => x.id === t.id)).toBeUndefined();
    expect(runner.cancel(t.id)).toBe(false);
  });
});

describe("Anmeldung der Claude CLI", () => {
  const withLogin = (v: boolean | null) => { app = new Hono(); registerWork(app, { engine, runner, settings, agentsDir: path.join(dir, "agents"), transcriptsDir: path.join(dir, "tr"), vault: path.join(dir, "vault"), defaultAgent: null, exe: true, permissionMode: "auto", loggedIn: () => v }); };
  it("Optionen melden loggedIn, ohne Prüfer null", async () => {
    expect((await (await j("GET", "/api/work/options")).json()).loggedIn).toBeNull();
    withLogin(false);
    expect((await (await j("GET", "/api/work/options")).json()).loggedIn).toBe(false);
  });
  it("nicht angemeldet: Start wird mit Anleitung abgelehnt, nichts wird gestartet", async () => {
    withLogin(false);
    const t = mkTask();
    const r = await j("POST", `/api/tasks/${t.id}/start`, { cwd: plain });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe(NOT_LOGGED_IN);
    expect(spawned).toHaveLength(0);
  });
});

describe("startNew (Automation „Lokaler Agent“)", () => {
  const ctl = () => registerWork(new Hono(), { engine, runner, settings, agentsDir: path.join(dir, "agents"), transcriptsDir: path.join(dir, "tr"), vault: path.join(dir, "vault"), defaultAgent: null, exe: true, permissionMode: "auto", audit: (what, target) => audits.push(`${what}|${target ?? ""}`) });
  it("automatisch: wählt Agent und Ordner, legt die Aufgabe an und startet", async () => {
    const r = await ctl().startNew("E2E Test für Nexus", "Beschreibung", null, null);
    expect(r).toMatchObject({ ok: true, agent: "kayy-tester", cwd: repo });
    const t = engine.tasks.find((x) => x.id === r.taskId)!;
    expect(t.title).toBe("E2E Test für Nexus");
    expect(t.work?.state).toBe("läuft");
    expect(spawned).toHaveLength(1);
    expect(audits.some((a) => a.startsWith("Aufgabe angelegt: E2E Test für Nexus"))).toBe(true);
  });
  it("unbekannter Agent: Fehler, keine Aufgabe", async () => {
    const r = await ctl().startNew("Irgendwas tun", "", "gibts-nicht", null);
    expect(r).toEqual({ ok: false, error: "Unbekannter Agent: gibts-nicht" });
    expect(engine.tasks).toHaveLength(0);
    expect(spawned).toHaveLength(0);
  });
  it("Ordner nicht in der Liste: Fehler, keine Aufgabe", async () => {
    const r = await ctl().startNew("Irgendwas tun", "", null, dir);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/nicht in der Liste/);
    expect(engine.tasks).toHaveLength(0);
  });
  it("Ordner mit offenen Änderungen: nicht gestartet, Aufgabe bleibt offen", async () => {
    fs.writeFileSync(path.join(repo, "a.txt"), "geändert");
    const r = await ctl().startNew("Bug in Nexus fixen", "", "kayy-coder", repo);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("wartet in Arbeit");
    expect(r.taskId).toBeTruthy();
    expect(engine.tasks.find((x) => x.id === r.taskId)?.work).toBeUndefined();
    expect(spawned).toHaveLength(0);
  });
});

describe("GET /api/tasks/:id/diff", () => {
  it("ohne Lauf 404", async () => {
    const t = mkTask();
    expect((await j("GET", `/api/tasks/${t.id}/diff`)).status).toBe(404);
    expect((await j("GET", `/api/tasks/gibtsnicht/diff`)).status).toBe(404);
  });
  it("mit Lauf: Diff der Dateien des Agents", async () => {
    const t = mkTask();
    engine.setWork(t.id, { agent: null, cwd: repo, why: { agent: "", cwd: "" }, state: "fertig", attempts: [], files: ["a.txt"] });
    fs.writeFileSync(path.join(repo, "a.txt"), "2");
    const d = await (await j("GET", `/api/tasks/${t.id}/diff`)).json();
    expect(d.git).toBe(true);
    expect(d.files[0]).toMatchObject({ path: "a.txt", kind: "geändert" });
    expect(d.files[0].lines).toContain("+2");
  });
});
