import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { Engine, type Task } from "./runs.ts";
import { WorkRunner, buildPrompt } from "./work-runner.ts";
import { WorkSettings, registerTaskCreate, registerWork } from "./work-routes.ts";
import { fallbackSteps, isDue, parseClaudeSteps, planInvocation, proposeSteps, validSteps } from "./task-plan.ts";

let dir: string, engine: Engine;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-plan-")); engine = new Engine({} as never, dir); });
const mk = (title = "Aufgabe mit Schritten", extra = {}) => engine.addTask(title, "", "", null, extra) as Task;

describe("Validierung Prio/Fälligkeit/Schritte", () => {
  it("isDue prüft Format und Kalender", () => {
    expect([isDue("2026-12-06"), isDue("2026-02-31"), isDue("6.12.2026"), isDue(5)]).toEqual([true, false, false, false]);
  });
  it("addTask nimmt gültige Werte, lehnt ungültige ab", () => {
    const t = mk("Mit Prio", { prio: "hoch", due: "2026-12-24" });
    expect([t.prio, t.due]).toEqual(["hoch", "2026-12-24"]);
    expect(mk().prio).toBeUndefined();
    expect(engine.addTask("Titel eins", "", "", null, { prio: "dringend" })).toMatch(/^Ungültige Priorität/);
    expect(engine.addTask("Titel eins", "", "", null, { due: "morgen" })).toMatch(/^Ungültiges Fälligkeitsdatum/);
    expect(engine.addTask("Titel eins", "", "", null, { parentId: "nope" })).toMatch(/^Ungültige übergeordnete/);
  });
  it("patchTask setzt, ändert und löscht Prio/Fälligkeit; Ungültiges bleibt ohne Wirkung", () => {
    const t = mk();
    engine.patchTask(t.id, { prio: "niedrig", due: "2026-12-10" });
    expect([t.prio, t.due]).toEqual(["niedrig", "2026-12-10"]);
    expect(engine.patchTask(t.id, { prio: "x" })).toMatch(/^Ungültige/);
    expect(engine.patchTask(t.id, { due: "2026-13-01" })).toMatch(/^Ungültiges/);
    expect([t.prio, t.due]).toEqual(["niedrig", "2026-12-10"]);
    engine.patchTask(t.id, { prio: null, due: "" });
    expect([t.prio, t.due]).toEqual([undefined, undefined]);
    expect(new Engine({} as never, dir).tasks.find((x) => x.id === t.id)?.prio).toBeUndefined();
  });
  it("validSteps", () => {
    expect(validSteps([{ id: "a", title: " Eins ", done: false }])).toEqual([{ id: "a", title: "Eins", done: false }]);
    for (const bad of ["x", [{ id: "a", title: "", done: false }], [{ id: "a", title: "x", done: "ja" }], [{ id: "a", title: "x", done: false }, { id: "a", title: "y", done: false }], [{ title: "x", done: false }], [{ id: "a", title: "x", done: false, taskId: 5 }], Array.from({ length: 21 }, (_, i) => ({ id: `i${i}`, title: "x", done: false }))])
      expect(validSteps(bad)).toMatch(/^Ungültig/);
  });
  it("patchTask speichert Steps (persistent), leere Liste entfernt sie", () => {
    const t = mk();
    expect(typeof engine.patchTask(t.id, { steps: [{ id: "s1", title: "A", done: false }, { id: "s2", title: "B", done: true }] })).toBe("object");
    expect(new Engine({} as never, dir).tasks.find((x) => x.id === t.id)?.steps).toHaveLength(2);
    expect(engine.patchTask(t.id, { steps: "kaputt" })).toMatch(/^Ungültige Schritte/);
    engine.patchTask(t.id, { steps: [] });
    expect(t.steps).toBeUndefined();
  });
});

describe("Unteraufgabe erledigt → Schritt done", () => {
  it("setzt nur den verknüpften Schritt", () => {
    const p = mk("Eltern");
    const k = mk("Kind", { parentId: p.id });
    engine.patchTask(p.id, { steps: [{ id: "s1", title: "A", done: false, taskId: k.id }, { id: "s2", title: "B", done: false }] });
    engine.patchTask(k.id, { status: "erledigt", evidence: "geprüft" });
    expect(p.steps!.map((s) => s.done)).toEqual([true, false]);
    expect(new Engine({} as never, dir).tasks.find((x) => x.id === p.id)!.steps![0].done).toBe(true);
  });
  it("ohne Nachweis bleibt der Schritt offen", () => {
    const p = mk("Eltern");
    const k = mk("Kind", { parentId: p.id });
    engine.patchTask(p.id, { steps: [{ id: "s1", title: "A", done: false, taskId: k.id }] });
    expect(typeof engine.patchTask(k.id, { status: "erledigt" })).toBe("string");
    expect(p.steps![0].done).toBe(false);
  });
});

describe("parseClaudeSteps", () => {
  it("JSON in Codeblock", () => {
    expect(parseClaudeSteps("Hier:\n```json\n[\"Planen\", \"Bauen\", \"Testen\"]\n```\nFertig.")).toEqual(["Planen", "Bauen", "Testen"]);
  });
  it("nackte Liste, Objekte mit title, {steps}", () => {
    expect(parseClaudeSteps('["A1","B2"]')).toEqual(["A1", "B2"]);
    expect(parseClaudeSteps('Text [{"title":"Erst"},{"title":"Dann"}] Ende')).toEqual(["Erst", "Dann"]);
    expect(parseClaudeSteps('{"steps":["Eins","Zwei","Drei"]}')).toEqual(["Eins", "Zwei", "Drei"]);
  });
  it("kappt auf 7, entfernt Duplikate", () => {
    expect(parseClaudeSteps(JSON.stringify(["a1", "A1", ...Array.from({ length: 10 }, (_, i) => `Schritt ${i}`)]))).toHaveLength(7);
  });
  it("kaputt oder zu kurz → null", () => {
    expect(parseClaudeSteps("keine Liste")).toBeNull();
    expect(parseClaudeSteps("[\"nur einer\"]")).toBeNull();
    expect(parseClaudeSteps("```json\n[\"a\", \n```")).toBeNull();
    expect(parseClaudeSteps("")).toBeNull();
  });
});

describe("fallbackSteps", () => {
  it("teilt Beschreibung an Aufzählung und Sätzen", () => {
    expect(fallbackSteps("Titel", "- Alpha prüfen\n- Beta bauen\n2. Gamma testen")).toEqual(["Alpha prüfen", "Beta bauen", "Gamma testen"]);
    expect(fallbackSteps("Titel", "Erst lesen. Dann ändern! Danach prüfen.")).toEqual(["Erst lesen", "Dann ändern", "Danach prüfen"]);
  });
  it("nimmt den Titel, wenn die Beschreibung nicht reicht", () => {
    expect(fallbackSteps("Server aufsetzen; Backup einrichten", "")).toEqual(["Server aufsetzen", "Backup einrichten"]);
  });
  it("unter 2 Teilen → Gerüst Verstehen / Umsetzen / Prüfen", () => {
    const s = fallbackSteps("Bug fixen", "");
    expect(s).toHaveLength(3);
    expect(s.map((x) => x.split(":")[0])).toEqual(["Verstehen", "Umsetzen", "Prüfen"]);
  });
  it("höchstens 7", () => {
    expect(fallbackSteps("t", Array.from({ length: 12 }, (_, i) => `Punkt ${i}`).join("\n"))).toHaveLength(7);
  });
});

describe("proposeSteps", () => {
  it("Claude-Antwort → source claude, nichts gespeichert", async () => {
    const t = mk();
    const r = await proposeSteps(t, async () => '```json\n["Erst","Dann","Fertig"]\n```');
    expect(r.source).toBe("claude");
    expect(r.steps.map((s) => s.title)).toEqual(["Erst", "Dann", "Fertig"]);
    expect(r.steps.every((s) => !s.done && s.id)).toBe(true);
    expect(t.steps).toBeUndefined();
  });
  it("kaputte Antwort, Fehler oder fehlendes ask → lokal", async () => {
    expect((await proposeSteps({ title: "Bug fixen" }, async () => "Entschuldigung, kein JSON")).source).toBe("lokal");
    expect((await proposeSteps({ title: "Bug fixen" }, async () => { throw new Error("Timeout"); })).source).toBe("lokal");
    expect((await proposeSteps({ title: "Bug fixen" })).source).toBe("lokal");
  });
  it("Aufruf ohne Werkzeuge", () => {
    const i = planInvocation("C:/x/claude.exe", "m");
    expect(i.args).toEqual(expect.arrayContaining(["--tools", "", "--permission-mode", "default"]));
    expect(i.args).not.toContain("bypassPermissions");
    expect(planInvocation("C:/x/claude.cmd", "m").cmd).toContain('--tools ""');
  });
});

describe("buildPrompt mit Schritten", () => {
  it("offene Schritte als nummerierte Liste, erledigte fehlen", () => {
    const p = buildPrompt({ title: "T", steps: [{ title: "Erster", done: true }, { title: "Zweiter", done: false }, { title: "Dritter", done: false }] }, "C:/x");
    expect(p).toContain("Offene Schritte");
    expect(p).toContain("1. Zweiter\n2. Dritter");
    expect(p).not.toContain("Erster");
  });
  it("ohne offene Schritte kein Block", () => {
    expect(buildPrompt({ title: "T", steps: [{ title: "x", done: true }] }, "C:/x")).not.toContain("Schritte");
    expect(buildPrompt({ title: "T" }, "C:/x")).not.toContain("Schritte");
  });
});

describe("HTTP: Anlegen und /plan", () => {
  const mkApp = (o: { loggedIn?: boolean; ask?: () => Promise<string> }) => {
    const app = new Hono();
    const settings = new WorkSettings(path.join(dir, "ws.json"), 2);
    const runner = new WorkRunner(engine, { exe: null, permissionMode: "default", timeoutMin: 1, maxParallel: () => 2 });
    const ag = path.join(dir, "agents"); fs.mkdirSync(ag, { recursive: true });
    registerWork(app, { engine, runner, settings, agentsDir: ag, transcriptsDir: path.join(dir, "tr"), vault: dir, defaultAgent: null, exe: true, permissionMode: "default", loggedIn: () => o.loggedIn ?? null, planAsk: o.ask });
    registerTaskCreate(app, { engine, audit: () => {}, dispatch: async () => ({ ok: true }) });
    return app;
  };
  const post = (app: Hono, url: string, body?: unknown) => app.request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  it("POST /api/tasks validiert prio/due", async () => {
    const app = mkApp({});
    expect((await post(app, "/api/tasks", { title: "Neue Aufgabe", dispatch: false, prio: "hoch", due: "2026-12-24" })).status).toBe(201);
    expect(engine.tasks.at(-1)).toMatchObject({ prio: "hoch", due: "2026-12-24" });
    expect((await post(app, "/api/tasks", { title: "Neue Aufgabe", dispatch: false, prio: "egal" })).status).toBe(400);
    expect((await post(app, "/api/tasks", { title: "Neue Aufgabe", dispatch: false, due: "bald" })).status).toBe(400);
  });
  it("/plan: Claude nur bei angemeldeter CLI, sonst lokal; speichert nichts", async () => {
    const t = mk("Bug fixen");
    const r1 = await (await post(mkApp({ loggedIn: true, ask: async () => '["A eins","B zwei"]' }), `/api/tasks/${t.id}/plan`)).json() as { source: string; steps: unknown[] };
    expect([r1.source, r1.steps.length]).toEqual(["claude", 2]);
    const r2 = await (await post(mkApp({ loggedIn: false, ask: async () => '["A eins","B zwei"]' }), `/api/tasks/${t.id}/plan`)).json() as { source: string; steps: unknown[] };
    expect([r2.source, r2.steps.length]).toEqual(["lokal", 3]);
    expect(t.steps).toBeUndefined();
    expect((await post(mkApp({}), "/api/tasks/gibtsnicht/plan")).status).toBe(404);
  });
  it("/plan: zweiter Aufruf pro Task → 409, dritter paralleler global → 429", async () => {
    const t1 = mk("Aufgabe eins"), t2 = mk("Aufgabe zwei"), t3 = mk("Aufgabe drei");
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const app = mkApp({ loggedIn: true, ask: async () => { await gate; return '["A eins","B zwei"]'; } });
    const p1 = post(app, `/api/tasks/${t1.id}/plan`);
    const p2 = post(app, `/api/tasks/${t2.id}/plan`);
    expect((await post(app, `/api/tasks/${t1.id}/plan`)).status).toBe(409);
    expect((await post(app, `/api/tasks/${t3.id}/plan`)).status).toBe(429);
    release();
    expect((await p1).status).toBe(200); expect((await p2).status).toBe(200);
    expect((await post(app, `/api/tasks/${t1.id}/plan`)).status).toBe(200);
  });
  it("/plan: planAsk-Fehler oder Müll-Antwort → lokaler Fallback (200)", async () => {
    const t = mk("Bug fixen");
    for (const ask of [async () => { throw new Error("Timeout"); }, async () => "kein json"]) {
      const r = await post(mkApp({ loggedIn: true, ask }), `/api/tasks/${t.id}/plan`);
      expect(r.status).toBe(200);
      expect((await r.json() as { source: string }).source).toBe("lokal");
    }
  });
});
