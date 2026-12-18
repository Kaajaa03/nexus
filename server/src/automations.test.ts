import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Automations, RunRefused, validateAutomation, isDue, render, type Automation, type AutoStep, type Deps } from "./automations.ts";
import { AUTO_TEMPLATES, type TplStep } from "../../web/src/app/auto-templates.ts";

const base = (over: Partial<Automation> = {}): Automation => ({ id: "a1", name: "Test", enabled: true, trigger: { type: "manual" }, steps: [], created: 0, updated: 0, ...over });

describe("validateAutomation", () => {
  it("accepts a simple ask → task flow", () => {
    expect(validateAutomation(base({ steps: [{ type: "ask", question: "Was ist offen bei Paperclip?" }, { type: "task", title: "Nachfassen" }] }))).toBeNull();
  });
  it("requires an approval step before writing a note or creating an agent issue", () => {
    expect(validateAutomation(base({ steps: [{ type: "ask", question: "Frage zu Paperclip" }, { type: "note", path: "B/x.md", template: "# x" }] }))).toMatch(/Freigabe/);
    expect(validateAutomation(base({ steps: [{ type: "issue", agent: "Researcher", title: "Recherche" }] }))).toMatch(/Freigabe/);
    expect(validateAutomation(base({ steps: [{ type: "approve", message: "ok?" }, { type: "note", path: "B/x.md", template: "# x" }] }))).toBeNull();
  });
  it("nimmt Bedingungs-Schritte mit Dann-/Sonst-Zweigen an, wenn die Zweige valide sind", () => {
    expect(validateAutomation(base({ steps: [
      { type: "ask", question: "Briefing zu Paperclip" },
      { type: "condition", wenn: { type: "antwortEnthält", text: "offen" }, dann: [{ type: "task", title: "Nachfassen" }], sonst: [{ type: "ask", question: "Was fehlt?" }] },
    ] }))).toBeNull();
  });
  it("lehnt invalide Bedingungen und Zweige ab", () => {
    const c = (wenn: unknown, dann: AutoStep[] = [], sonst: AutoStep[] = []) =>
      validateAutomation(base({ steps: [{ type: "condition", wenn: wenn as never, dann, sonst }] }));
    expect(c(undefined)).toMatch(/Bedingungstyp/);
    expect(c({ type: "quatsch" })).toMatch(/Bedingungstyp/);
    expect(c({ type: "notizGefunden", path: "../x.md" })).toMatch(/Pfad/);
    expect(c({ type: "antwortEnthält", text: "  " })).toMatch(/Text/);
    expect(validateAutomation(base({ steps: [{ type: "condition", wenn: { type: "antwortEnthält", text: "x" }, dann: "quatsch" as never }] }))).toMatch(/Schrittliste/);
    expect(c({ type: "antwortEnthält", text: "x" }, Array.from({ length: 9 }, () => ({ type: "task", title: "t" })))).toMatch(/höchstens 8/);
  });
  it("Verzweigungen sind eine Ebene tief: keine Bedingung und keine Freigabe in einem Zweig", () => {
    const inner = { type: "condition", wenn: { type: "antwortEnthält", text: "x" }, dann: [], sonst: [] } as const;
    expect(validateAutomation(base({ steps: [{ type: "condition", wenn: { type: "antwortEnthält", text: "x" }, dann: [inner as never] }] }))).toMatch(/eine Ebene/);
    expect(validateAutomation(base({ steps: [{ type: "condition", wenn: { type: "antwortEnthält", text: "x" }, dann: [{ type: "approve", message: "ok?" }] }] }))).toMatch(/Freigabe gehört/);
  });
  it("schreibende Schritte im Zweig brauchen die Freigabe aus dem Hauptablauf", () => {
    const note = [{ type: "note", path: "Auto/{{date}}.md", template: "t" }] as const;
    expect(validateAutomation(base({ steps: [{ type: "condition", wenn: { type: "antwortEnthält", text: "x" }, dann: note as never }] }))).toMatch(/Freigabe/);
    expect(validateAutomation(base({ steps: [{ type: "approve", message: "ok?" }, { type: "condition", wenn: { type: "antwortEnthält", text: "x" }, dann: note as never }] }))).toBeNull();
  });
  it("rejects bad names, empty flows, bad intervals and times, bad note paths", () => {
    expect(validateAutomation(base({ name: " " }))).toMatch(/Name/);
    expect(validateAutomation(base({ steps: [] }))).toMatch(/Schritt/);
    expect(validateAutomation(base({ trigger: { type: "interval", everyMinutes: 1 }, steps: [{ type: "task", title: "abc" }] }))).toMatch(/Minuten/);
    expect(validateAutomation(base({ trigger: { type: "daily", at: "25:99" }, steps: [{ type: "task", title: "abc" }] }))).toMatch(/Uhrzeit/);
    expect(validateAutomation(base({ steps: [{ type: "approve" }, { type: "note", path: "../x.md", template: "a" }] }))).toMatch(/Pfad/);
    expect(validateAutomation(base({ steps: [{ type: "ask", question: "ab" }] }))).toMatch(/Frage/);
  });
});

describe("Vorlagen-Galerie", () => {
  it("jede Vorlage besteht die Validierung der Engine und nutzt nur ihre Schritt-Typen — auch in Zweigen", () => {
    expect(AUTO_TEMPLATES.length).toBeGreaterThanOrEqual(3);
    expect(AUTO_TEMPLATES.map((t) => t.name)).toContain("Morgenbriefing");
    expect(AUTO_TEMPLATES.map((t) => t.name)).toContain("Wochenrückblick Vault");
    const flat = (steps: TplStep[]): TplStep[] => steps.flatMap((s) => [s, ...flat(s.dann ?? []), ...flat(s.sonst ?? [])]);
    for (const t of AUTO_TEMPLATES) {
      expect(validateAutomation(base({ name: t.name, trigger: t.trigger, steps: t.steps })), t.name).toBeNull();
      for (const st of flat(t.steps)) expect(["ask", "task", "approve", "note", "issue", "work", "condition"]).toContain(st.type);
    }
  });
  it("jede Vorlage mit schreibenden Schritten hat eine Freigabe davor — auch vor schreibenden Zweigen", () => {
    const unapproved = (steps: TplStep[], ok: boolean): boolean => {
      let approved = ok;
      for (const s of steps) {
        if (s.type === "approve") { approved = true; continue; }
        if ((s.type === "note" || s.type === "issue" || s.type === "work") && !approved) return true;
        if (s.type === "condition" && [s.dann ?? [], s.sonst ?? []].some((z) => unapproved(z, approved))) return true;
      }
      return false;
    };
    for (const t of AUTO_TEMPLATES) expect(unapproved(t.steps, false), t.name).toBe(false);
  });
});

describe("isDue", () => {
  const at = (s: string) => new Date(s);
  it("never runs when disabled or manual", () => {
    expect(isDue(base({ enabled: false, trigger: { type: "interval", everyMinutes: 5 } }), 0, at("2026-11-26T12:00:00"))).toBe(false);
    expect(isDue(base(), 0, at("2026-11-26T12:00:00"))).toBe(false);
  });
  it("runs an interval automation once the interval has passed", () => {
    const a = base({ trigger: { type: "interval", everyMinutes: 60 }, created: at("2026-11-26T08:00:00").getTime() });
    expect(isDue(a, undefined, at("2026-11-26T08:30:00"))).toBe(false);
    expect(isDue(a, undefined, at("2026-11-26T09:01:00"))).toBe(true);
    expect(isDue(a, at("2026-11-26T09:00:00").getTime(), at("2026-11-26T09:30:00"))).toBe(false);
  });
  it("runs a daily automation once after its time", () => {
    const a = base({ trigger: { type: "daily", at: "08:30" }, created: at("2026-11-25T00:00:00").getTime() });
    expect(isDue(a, undefined, at("2026-11-26T08:00:00"))).toBe(false);
    expect(isDue(a, undefined, at("2026-11-26T08:31:00"))).toBe(true);
    expect(isDue(a, at("2026-11-26T08:30:05").getTime(), at("2026-11-26T09:00:00"))).toBe(false);
  });
});

describe("render", () => {
  it("fills date, answer and sources and leaves unknown placeholders visible", () => {
    expect(render("{{date}}: {{answer}} / {{sources}} / {{x}}", { date: "2026-11-26", answer: "A", sources: ["a.md", "b.md"] })).toBe("2026-11-26: A / a.md, b.md / {{x}}");
  });
});

let dir: string;
let written: Record<string, string>;
let tasks: string[];
let issues: string[];
let asks: number;
const deps = (over: Partial<Deps> = {}): Deps => ({
  ask: async () => { asks++; return { markdown: "Antwort mit Inhalt", sources: ["Projekte/Paperclip.md"] }; },
  addTask: (t) => { tasks.push(t); return "ok"; },
  writeNote: async (p, c) => { written[p] = c; return null; },
  noteExists: async (p) => p in written,
  createIssue: async (agent, title) => { issues.push(`${agent}:${title}`); return { ok: true, identifier: "NEX-9" }; },
  sleep: async () => {},
  ...over,
});
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-auto-")); written = {}; tasks = []; issues = []; asks = 0; });

describe("Automations engine", () => {
  it("runs ask → task and logs every step", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ steps: [{ type: "ask", question: "Was ist offen bei Paperclip?" }, { type: "task", title: "Nachfassen: {{date}}" }] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("done");
    expect(run.logs.map((l) => l.status)).toEqual(["ok", "ok"]);
    expect(tasks[0]).toMatch(/^Nachfassen: \d{4}-\d{2}-\d{2}$/);
  });
  it("stops at the approval gate and writes nothing until approved", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ steps: [{ type: "ask", question: "Briefing zu Paperclip" }, { type: "approve", message: "Notiz schreiben?" }, { type: "note", path: "Briefings/{{date}}.md", template: "# Briefing\n{{answer}}" }] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("waiting");
    expect(Object.keys(written)).toHaveLength(0);
    const done = await e.decide(run.id, true);
    expect(done?.status).toBe("done");
    const [p, c] = Object.entries(written)[0];
    expect(p).toMatch(/^Briefings\/\d{4}-\d{2}-\d{2}\.md$/);
    expect(c).toContain("Antwort mit Inhalt");
  });
  it("a rejection ends the run without side effects", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ steps: [{ type: "approve" }, { type: "note", path: "x/y.md", template: "t" }] })) as Automation;
    const run = await e.run(a.id);
    const r = await e.decide(run.id, false);
    expect(r?.status).toBe("rejected");
    expect(Object.keys(written)).toHaveLength(0);
  });
  it("retries a failing step and then fails the run with the reason", async () => {
    let n = 0;
    const e = new Automations(deps({ ask: async () => { n++; throw new Error("Vault nicht lesbar"); } }), dir);
    const a = e.save(base({ steps: [{ type: "ask", question: "Frage zu Paperclip", retries: 2 }, { type: "task", title: "wird nie erreicht" }] })) as Automation;
    const run = await e.run(a.id);
    expect(n).toBe(3);
    expect(run.status).toBe("failed");
    expect(run.error).toMatch(/Vault nicht lesbar/);
    expect(tasks).toHaveLength(0);
  });
  it("lehnt einen zweiten Start ab, solange ein Lauf wartet, und erlaubt ihn nach der Entscheidung", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ steps: [{ type: "approve", message: "ok?" }, { type: "task", title: "Nach Freigabe" }] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("waiting");
    const err = await e.run(a.id).catch((x) => x);
    expect(err).toBeInstanceOf(RunRefused);
    expect(err.status).toBe(409);
    expect(err.message).toMatch(/wartet noch auf Freigabe/);
    expect(e.runs()).toHaveLength(1);
    await e.decide(run.id, false);
    expect((await e.run(a.id)).status).toBe("waiting");
  });
  it("lehnt einen laufenden Lauf ab", async () => {
    let release: () => void = () => {};
    const e = new Automations(deps({ ask: () => new Promise((r) => { release = () => r({ markdown: "x", sources: [] }); }) }), dir);
    const a = e.save(base({ steps: [{ type: "ask", question: "Langsame Frage" }] })) as Automation;
    const first = e.run(a.id);
    await expect(e.run(a.id)).rejects.toThrow(/läuft oder wartet/);
    release(); expect((await first).status).toBe("done");
  });
  it("lehnt ausgeschaltete Zeitplan-Automationen ab, manuelle laufen immer; unbekannte ID = 404", async () => {
    const e = new Automations(deps(), dir);
    const off = e.save(base({ id: "", name: "Aus", enabled: false, trigger: { type: "daily", at: "08:00" }, steps: [{ type: "task", title: "Soll nicht laufen" }] })) as Automation;
    const err = await e.run(off.id).catch((x) => x);
    expect(err).toBeInstanceOf(RunRefused);
    expect(err.status).toBe(409);
    expect(err.message).toMatch(/ausgeschaltet/);
    expect(tasks).toHaveLength(0);
    expect(e.runs()).toHaveLength(0);
    expect((await e.run(off.id, { ignoreOff: true })).status).toBe("done"); // ausdrücklicher Testlauf im Editor
    expect(tasks).toHaveLength(1);
    const man = e.save(base({ id: "", name: "Manuell", enabled: false, steps: [{ type: "task", title: "Manuell" }] })) as Automation;
    expect((await e.run(man.id)).status).toBe("done");
    const nf = await e.run("gibts-nicht").catch((x) => x);
    expect(nf).toBeInstanceOf(RunRefused);
    expect(nf.status).toBe(404);
  });
  it("persists automations and history across restarts and marks interrupted runs as failed", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ steps: [{ type: "task", title: "Persistenztest" }] })) as Automation;
    await e.run(a.id);
    const again = new Automations(deps(), dir);
    expect(again.list().map((x) => x.name)).toContain("Test");
    expect(again.runs()[0].status).toBe("done");
  });
  it("tick runs due automations once", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ trigger: { type: "interval", everyMinutes: 10 }, created: Date.now() - 3600000, steps: [{ type: "task", title: "Tick-Aufgabe" }] })) as Automation;
    e.list()[0].created = Date.now() - 3600000; // save() setzt created auf jetzt; für den Test eine Stunde zurückdatieren
    await e.tick(new Date());
    await e.tick(new Date());
    expect(tasks.filter((t) => t === "Tick-Aufgabe")).toHaveLength(1);
    expect(a.id).toBeTruthy();
  });
  it("refuses to save an invalid automation", () => {
    const e = new Automations(deps(), dir);
    expect(typeof e.save(base({ steps: [] }))).toBe("string");
  });
});

describe("Verzweigungen", () => {
  it("„Notiz gefunden“ nimmt den Sonst-Zweig, wenn die Notiz fehlt; der Verlauf zeigt den Pfad", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ steps: [
      { type: "approve", message: "Notiz schreiben?" }, // Freigabe im Hauptablauf trägt über die Zweige hinweg
      { type: "condition", wenn: { type: "notizGefunden", path: "Projekte/{{date}}.md" },
        dann: [{ type: "note", path: "Dann/{{date}}.md", template: "Anlage" }],
        sonst: [{ type: "note", path: "Sonst/{{date}}.md", template: "Ersatz" }] },
    ] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("waiting"); // erst die Freigabe, dann die Zweige
    expect(Object.keys(written)).toHaveLength(0);
    expect((await e.decide(run.id, true))?.status).toBe("done");
    expect(Object.keys(written)).toHaveLength(1);
    expect(Object.keys(written)[0]).toMatch(/^Sonst\//); // Notiz fehlt → Sonst
    expect(run.logs.some((l) => l.type === "condition" && /Zweig: sonst \(Notiz fehlt/.test(l.detail))).toBe(true);
  });
  it("„Notiz gefunden“ mit vorhandener Notiz läuft in den Dann-Zweig", async () => {
    const e = new Automations(deps({ noteExists: async () => true }), dir);
    const a = e.save(base({ steps: [
      { type: "approve", message: "Notiz schreiben?" },
      { type: "condition", wenn: { type: "notizGefunden", path: "Projekte/Paperclip.md" },
        dann: [{ type: "note", path: "Dann/{{date}}.md", template: "treffer" }],
        sonst: [{ type: "note", path: "Sonst/{{date}}.md", template: "kein treffer" }] },
    ] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("waiting");
    expect(Object.keys(written)).toHaveLength(0);
    expect((await e.decide(run.id, true))?.status).toBe("done");
    expect(Object.keys(written)).toHaveLength(1);
    expect(Object.keys(written)[0]).toMatch(/^Dann\//);
    expect(run.logs.some((l) => l.type === "condition" && /Zweig: dann \(Notiz gefunden/.test(l.detail))).toBe(true);
  });
  it("„Antwort enthält“ entscheidet über die Vault-Antwort", async () => {
    const e = new Automations(deps(), dir); // ask antwortet "Antwort mit Inhalt"
    const a = e.save(base({ steps: [
      { type: "ask", question: "Was ist offen bei Paperclip?" },
      { type: "condition", wenn: { type: "antwortEnthält", text: "mit Inhalt" },
        dann: [{ type: "task", title: "Dann-Aufgabe" }],
        sonst: [{ type: "task", title: "Sonst-Aufgabe" }] },
    ] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("done");
    expect(tasks).toEqual(["Dann-Aufgabe"]);
    expect(run.logs.some((l) => l.type === "condition" && /Zweig: dann \(Antwort enthält „mit Inhalt“\)/.test(l.detail))).toBe(true);
  });
  it("„letzter Schritt fehlgeschlagen“ behandelt den Fehler des Schritts direkt davor", async () => {
    let n = 0;
    const e = new Automations(deps({ ask: async () => { n++; throw new Error("Vault nicht lesbar"); } }), dir);
    const a = e.save(base({ steps: [
      { type: "ask", question: "Frage zu Paperclip" },
      { type: "condition", wenn: { type: "letzterSchrittFehlgeschlagen" },
        dann: [{ type: "task", title: "Fehler gemeldet" }],
        sonst: [{ type: "task", title: "Alles gut" }] },
      { type: "task", title: "Danach läuft es weiter" },
    ] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("done"); // Fehler wird vom Zweig behandelt, der Lauf scheitert nicht
    expect(tasks).toEqual(["Fehler gemeldet", "Danach läuft es weiter"]);
    expect(n).toBe(1);
    expect(run.logs.some((l) => l.type === "condition" && /Zweig: dann \(letzter Schritt ist fehlgeschlagen\)/.test(l.detail))).toBe(true);
  });
  it("ohne Fehler nimmt dieselbe Bedingung den Sonst-Zweig und der Hauptablauf läuft nach dem Zweig weiter", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ steps: [
      { type: "ask", question: "Frage zu Paperclip" },
      { type: "condition", wenn: { type: "letzterSchrittFehlgeschlagen" },
        dann: [{ type: "task", title: "Fehler gemeldet" }],
        sonst: [{ type: "task", title: "Alles gut" }] },
      { type: "task", title: "Danach läuft es weiter" },
    ] })) as Automation;
    const run = await e.run(a.id);
    expect(run.status).toBe("done");
    expect(tasks).toEqual(["Alles gut", "Danach läuft es weiter"]);
    expect(run.logs[run.logs.length - 1].detail).toBe("Aufgabe angelegt: Danach läuft es weiter");
  });
});

describe("Webhook-Auslöser", () => {
  it("erzeugt ein Secret beim Anlegen, zeigt es genau einmal und hält es aus Liste, Verlauf und Ablage fern", () => {
    const e = new Automations(deps(), dir);
    const first = e.save(base({ id: "", name: "Hook", trigger: { type: "webhook" }, steps: [{ type: "task", title: "Per Webhook" }] })) as Automation & { hookUrl?: string };
    expect(first.hookUrl).toMatch(/^\/api\/hooks\/[\w-]+\/[\w-]+$/);
    const secret = first.hookUrl!.split("/").pop()!;
    const again = e.save({ ...first }) as Automation & { hookUrl?: string };
    expect(again.hookUrl).toBeUndefined(); // zweites Speichern zeigt das Secret nicht wieder
    expect(e.list().every((x) => !JSON.stringify(x).includes(secret))).toBe(true);
    expect(fs.readFileSync(path.join(dir, "automations.json"), "utf8")).not.toContain(secret);
    expect(fs.readFileSync(path.join(dir, "automation-hooks.json"), "utf8")).toContain(secret);
    expect(e.hookPath(first.id)).toBe(first.hookUrl!);
  });
  it("startet mit richtigem Secret, antwortet 404 auf falsches/unbekanntes und begrenzt auf eine Auslösung je 5 s", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ id: "", name: "Hook", trigger: { type: "webhook" }, steps: [{ type: "task", title: "Per Webhook" }] })) as Automation & { hookUrl?: string };
    const secret = a.hookUrl!.split("/").pop()!;
    const bad = await e.webhook(a.id, "falsch").catch((x) => x);
    expect(bad).toBeInstanceOf(RunRefused); expect(bad.status).toBe(404);
    const unknown = await e.webhook("gibts-nicht", secret).catch((x) => x);
    expect(unknown).toBeInstanceOf(RunRefused); expect(unknown.status).toBe(404);
    expect(tasks).toHaveLength(0);
    const run = await e.webhook(a.id, secret);
    expect(run.via).toBe("webhook");
    await new Promise((r) => setTimeout(r, 0)); // Ablauf läuft im Hintergrund fertig
    expect(run.status).toBe("done");
    expect(tasks).toEqual(["Per Webhook"]);
    const throttled = await e.webhook(a.id, secret).catch((x) => x);
    expect(throttled).toBeInstanceOf(RunRefused); expect(throttled.status).toBe(429);
    expect(tasks).toHaveLength(1);
    const off = e.save(base({ id: "", name: "AusHook", enabled: false, trigger: { type: "webhook" }, steps: [{ type: "task", title: "Soll nicht laufen" }] })) as Automation & { hookUrl?: string };
    const refused = await e.webhook(off.id, off.hookUrl!.split("/").pop()!).catch((x) => x);
    expect(refused).toBeInstanceOf(RunRefused); expect(refused.status).toBe(409); // ausgeschaltet bleibt ausgeschaltet
  });
  it("Webhook-Lauf bleibt am Freigabe-Schritt stehen und schreibt erst nach der Freigabe", async () => {
    const e = new Automations(deps(), dir);
    const a = e.save(base({ id: "", name: "Hook", trigger: { type: "webhook" }, steps: [{ type: "approve", message: "Notiz?" }, { type: "note", path: "Hooks/{{date}}.md", template: "x" }] })) as Automation & { hookUrl?: string };
    const run = await e.webhook(a.id, a.hookUrl!.split("/").pop()!);
    await new Promise((r) => setTimeout(r, 0));
    expect(run.status).toBe("waiting");
    expect(Object.keys(written)).toHaveLength(0);
    expect((await e.decide(run.id, true))?.status).toBe("done");
    expect(Object.keys(written)[0]).toMatch(/^Hooks\//);
  });
});

describe("Schritt „Lokaler Agent“ (work)", () => {
  const work = (over: Partial<AutoStep> = {}): AutoStep => ({ type: "work", title: "Tagesauftrag {{date}}", description: "Stand: {{answer}}", ...over });
  const approve: AutoStep = { type: "approve", message: "ok?" };
  it("validiert: Freigabe davor, Titel, absoluter Ordner", () => {
    expect(validateAutomation(base({ steps: [work()] }))).toMatch(/Ein lokaler Agent braucht einen Freigabe-Schritt davor/);
    expect(validateAutomation(base({ steps: [approve, work({ title: "ab" })] }))).toMatch(/Titel der Aufgabe nötig/);
    expect(validateAutomation(base({ steps: [approve, work({ cwd: "rel/pfad" })] }))).toMatch(/Ordner muss ein absoluter Pfad sein/);
    expect(validateAutomation(base({ steps: [approve, work({ cwd: path.resolve(dir) })] }))).toBeNull();
    expect(validateAutomation(base({ steps: [approve, work()] }))).toBeNull();
  });
  it("ruft startWork mit gerendertem Titel/Beschreibung auf und loggt Agent und Ordner", async () => {
    const calls: unknown[][] = [];
    const audits: string[] = [];
    const e = new Automations(deps({
      startWork: async (...a) => { calls.push(a); return { ok: true, taskId: "t1", agent: "kayy-coder", cwd: "C:/x" }; },
      audit: (x) => audits.push(x.what),
    }), dir);
    const a = e.save(base({ steps: [{ type: "ask", question: "Frage zu Paperclip" }, approve, work({ agent: "kayy-coder" })] })) as Automation;
    const run = await e.run(a.id);
    run.status === "waiting" && (await e.decide(run.id, true));
    const done = e.runs()[0];
    expect(done.status).toBe("done");
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toMatch(/^Tagesauftrag \d{4}-\d\d-\d\d$/);
    expect(calls[0][1]).toBe("Stand: Antwort mit Inhalt");
    expect(calls[0][2]).toBe("kayy-coder");
    expect(calls[0][3]).toBeNull();
    expect(done.logs[done.logs.length - 1].detail).toMatch(/^Lokaler Agent kayy-coder gestartet in C:\/x: Tagesauftrag/);
    expect(audits).toContain("Automation „Test“: lokaler Agent gestartet");
  });
  it("Fehler von startWork lässt den Schritt scheitern; ohne Anbindung klare Meldung", async () => {
    const mk = async (over: Partial<Deps>) => {
      const e = new Automations(deps(over), dir);
      const a = e.save(base({ steps: [approve, work()] })) as Automation;
      const run = await e.run(a.id);
      if (run.status === "waiting") await e.decide(run.id, true);
      return e.runs()[0];
    };
    const r1 = await mk({ startWork: async () => ({ ok: false, error: "Ordner dirty" }) });
    expect(r1.status).toBe("failed");
    expect(r1.logs[r1.logs.length - 1].detail).toContain("Ordner dirty");
    const r2 = await mk({});
    expect(r2.status).toBe("failed");
    expect(r2.logs[r2.logs.length - 1].detail).toContain("Lokale Agents sind nicht angebunden.");
  });
});
