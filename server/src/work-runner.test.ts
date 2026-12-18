import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine, type Task } from "./runs.ts";
import { WorkRunner, buildPrompt, explainError, parseStreamLine } from "./work-runner.ts";
import { WorkChat } from "./work-chat.ts";

const FAKE = `
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
let buf = "", first = true;
process.stdin.on("data", (d) => {
  buf += d; let i;
  while ((i = buf.indexOf("\\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) turn(JSON.parse(l).message.content[0].text); }
});
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
function turn(inp) {
  if (!first) {
    fs.appendFileSync(path.join(here, "msgs.log"), JSON.stringify(inp) + "\\n");
    setTimeout(() => out({ type: "result", result: "antwort: " + inp, is_error: false }), 600);
    return;
  }
  first = false; run(inp);
}
function run(inp) {
  if (inp.includes("[linger]")) process.stdin.on("end", () => setTimeout(() => {}, 700));
  fs.appendFileSync(path.join(here, "args.log"), JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), prompt: inp }) + "\\n");
  out({ type: "system", subtype: "init", session_id: process.argv.includes("--resume") ? process.argv[process.argv.indexOf("--resume") + 1] + "r" : "sess-1" });
  out({ type: "assistant", message: { content: [{ type: "text", text: "Ich fange an" }] } });
  if (inp.includes("[multi]")) { setTimeout(() => out({ type: "result", result: "erste Antwort", is_error: false }), 400); return; }
  const tool = (name, input) => out({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
  if (inp.includes("[crash]")) { process.stderr.write("kaputt boom"); process.exit(1); }
  if (inp.includes("[slow]")) { setInterval(() => tool("Read", { file_path: "x.txt" }), 80); return; }
  if (inp.includes("[edit]")) {
    const f = path.join(process.cwd(), "a.txt"); fs.writeFileSync(f, "neu");
    tool("Edit", { file_path: f }); tool("Bash", { command: "npm test --token=geheim123456" });
    out({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "text", text: "3 passed token=geheim123456" }] }] } });
    tool("Edit", { file_path: f });
    setTimeout(() => { out({ type: "result", result: "Fertig ok", is_error: false }); }, 150); return;
  }
  const ms = inp.includes("[wait]") ? 500 : 100;
  setTimeout(() => out({ type: "result", result: "ok", is_error: inp.includes("[err]") }), ms);
}
`;

let dir = "", work = "", exe = "", engine: Engine, runner: WorkRunner | null = null;
const why = { agent: "Standard", cwd: "Zuletzt aktiv" };
const argLog = () => fs.readFileSync(path.join(dir, "args.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { args: string[]; cwd: string; prompt: string });
const waitFor = async (fn: () => boolean, ms = 10000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error("waitFor Zeitüberschreitung"); await new Promise((r) => setTimeout(r, 25)); } };
const get = (id: string) => engine.tasks.find((t) => t.id === id)!;
const mkTask = (title: string) => engine.addTask(title) as Task;
let chat: WorkChat;
const mk = (o: { mp?: number; timeoutMin?: number; mode?: string; exe?: string | null } = {}) =>
  (runner = new WorkRunner(engine, { exe: o.exe === undefined ? exe : o.exe, permissionMode: o.mode ?? "auto", timeoutMin: o.timeoutMin ?? 1, maxParallel: () => o.mp ?? 2, chat }));
const A = (extra: object = {}) => ({ agent: "kayy-coder", cwd: work, why, ...extra });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-wr-")); work = path.join(dir, "work"); fs.mkdirSync(work);
  fs.writeFileSync(path.join(dir, "fake.mjs"), FAKE);
  if (process.platform === "win32") {
    exe = path.join(dir, "fake.cmd");
    fs.writeFileSync(exe, `@echo off\r\n"${process.execPath}" "${path.join(dir, "fake.mjs")}" %*\r\n`);
  } else {
    exe = path.join(dir, "fake.sh");
    fs.writeFileSync(exe, `#!/bin/sh\nexec "${process.execPath}" "${path.join(dir, "fake.mjs")}" "$@"\n`, { mode: 0o755 });
  }
  engine = new Engine({} as never, path.join(dir, "data"));
  chat = new WorkChat(path.join(dir, "chat"));
});
afterEach(async () => { runner?.stopAll(); await new Promise((r) => setTimeout(r, 150)); runner = null; });

describe("parseStreamLine / buildPrompt", () => {
  it("liest init, Werkzeuge (relativ zu cwd, geschwärzt) und result", () => {
    expect(parseStreamLine('{"type":"system","subtype":"init","session_id":"abc"}', work)).toEqual({ sessionId: "abc" });
    const f = path.join(work, "src", "a.ts");
    const r = parseStreamLine(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: f } }, { type: "tool_use", name: "Bash", input: { command: "curl -H 'Authorization: Bearer abcdefghijkl' x" } }] } }), work)!;
    expect(r.tool).toEqual({ tool: "Write", target: "src/a.ts", file: "src/a.ts" });
    expect(r.tools).toHaveLength(2);
    expect(r.tools![1].target).not.toContain("abcdefghijkl");
    expect(r.tools![1].file).toBeUndefined();
    expect(parseStreamLine('{"type":"result","result":"fertig","is_error":false}', work)).toEqual({ result: { text: "fertig", isError: false } });
    expect(parseStreamLine('{"type":"result","subtype":"error_max_turns"}', work)!.result).toEqual({ text: "", isError: true });
  });
  it("ignoriert Müll", () => {
    expect(parseStreamLine("kein json", work)).toBeNull();
    expect(parseStreamLine('{"type":"user"}', work)).toBeNull();
    expect(parseStreamLine("", work)).toBeNull();
  });
  it("Vorlage und Resume-Prompt", () => {
    const p = buildPrompt({ title: "T1", description: "Beschr" }, "C:/x", "Bitte kürzer");
    expect(p).toContain("Aufgabe aus NEXUS: T1\nBeschr\nRückmeldung vom Nutzer: Bitte kürzer");
    expect(p).toContain("Arbeite im Ordner C:/x. Nicht committen, nicht pushen");
    expect(buildPrompt({ title: "T1" }, "C:/x")).not.toContain("Rückmeldung");
    expect(buildPrompt({ title: "T1" }, "C:/x", "mach x", true)).toBe("Rückmeldung vom Nutzer: mach x");
  });
});

describe("WorkRunner", () => {
  it("Lauf: sessionId, Dateien, Log, Ergebnis, Argumente über .cmd mit shell", async () => {
    const r = mk(); const t = mkTask("Ding [edit]");
    const res = r.start(t.id, A());
    expect(typeof res).not.toBe("string");
    expect(get(t.id).status).toBe("in Arbeit"); expect(get(t.id).assignee).toBe("Agent");
    await waitFor(() => get(t.id).work?.state === "fertig");
    const w = get(t.id).work!;
    expect(w.sessionId).toBe("sess-1"); expect(w.result).toBe("Fertig ok"); expect(w.files).toEqual(["a.txt"]);
    expect(w.log!.map((l) => l.tool)).toEqual(["Edit", "Bash", "Edit"]);
    expect(w.log![1].target).not.toContain("geheim123456");
    expect(w.attempts).toHaveLength(1); expect(w.attempts[0]).toMatchObject({ sessionId: "sess-1", state: "fertig" });
    expect(w.attempts[0].finished).toBeTypeOf("number");
    expect(get(t.id).status).toBe("in Arbeit");
    expect(fs.readFileSync(path.join(work, "a.txt"), "utf8")).toBe("neu");
    const call = argLog()[0];
    expect(call.args).toEqual(expect.arrayContaining(["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "auto", "--agent", "kayy-coder"]));
    expect(call.args.join(" ")).not.toMatch(/bypass|dangerously|no-session/);
    expect(fs.realpathSync(call.cwd)).toBe(fs.realpathSync(work));
    expect(call.prompt).toContain("Aufgabe aus NEXUS: Ding [edit]");
  });
  it("is_error im result → fehler, Status zurück auf offen", async () => {
    mk(); const t = mkTask("xyz [err]"); runner!.start(t.id, A());
    await waitFor(() => get(t.id).work?.state === "fehler");
    expect(get(t.id).status).toBe("offen"); expect(get(t.id).assignee).toBe("Nutzer");
  });
  it("exit 1 ohne result → fehler mit stderr, nicht hängend", async () => {
    mk(); const t = mkTask("xyz [crash]"); runner!.start(t.id, A());
    await waitFor(() => get(t.id).work?.state === "fehler");
    expect(get(t.id).work!.error).toContain("kaputt boom");
    expect(get(t.id).work!.finished).toBeTypeOf("number");
  });
  it("ohne agent kein --agent", async () => {
    mk(); const t = mkTask("xyz"); runner!.start(t.id, A({ agent: null }));
    await waitFor(() => get(t.id).work?.state === "fertig");
    expect(argLog()[0].args).not.toContain("--agent");
  });
  it("zweiter Start auf derselben Aufgabe → läuft bereits; Abbrechen beendet", async () => {
    mk(); const t = mkTask("xyz [slow]");
    expect(typeof runner!.start(t.id, A())).not.toBe("string");
    expect(runner!.start(t.id, A())).toBe("läuft bereits");
    await waitFor(() => (get(t.id).work?.log?.length ?? 0) > 0);
    expect(runner!.cancel(t.id)).toBe(true);
    expect(get(t.id).work!.state).toBe("abgebrochen"); expect(get(t.id).status).toBe("offen");
    expect(runner!.cancel(t.id)).toBe(false);
    await waitFor(() => runner!.running === 0);
    expect(get(t.id).work!.state).toBe("abgebrochen");
    expect(get(t.id).work!.attempts[0].state).toBe("abgebrochen");
  });
  it("maxParallel 1: zweite wartet (Platz 1) und startet danach", async () => {
    mk({ mp: 1 }); const a = mkTask("aaa [wait]"), b = mkTask("bbb [wait]"), c = mkTask("ccc [wait]");
    runner!.start(a.id, A()); runner!.start(b.id, A()); runner!.start(c.id, A());
    expect(get(a.id).work!.state).toBe("läuft");
    expect(get(b.id).work).toMatchObject({ state: "wartet", queuePos: 1 });
    expect(get(c.id).work).toMatchObject({ state: "wartet", queuePos: 2 });
    expect(runner!.queued).toBe(2);
    await waitFor(() => get(b.id).work?.state === "läuft");
    expect(get(a.id).work!.state).toBe("fertig");
    expect(get(b.id).work!.queuePos).toBeUndefined(); expect(get(c.id).work!.queuePos).toBe(1);
    await waitFor(() => get(c.id).work?.state === "fertig");
  });
  it("Abbrechen in der Schlange", async () => {
    mk({ mp: 1 }); const a = mkTask("aaa [wait]"), b = mkTask("bbb [wait]");
    runner!.start(a.id, A()); runner!.start(b.id, A());
    expect(runner!.cancel(b.id)).toBe(true);
    expect(get(b.id).work!.state).toBe("abgebrochen"); expect(runner!.queued).toBe(0);
    await waitFor(() => get(a.id).work?.state === "fertig");
    expect(get(b.id).work!.state).toBe("abgebrochen");
  });
  it("maxParallel 0: unbegrenzt, beide laufen", async () => {
    mk({ mp: 0 }); const a = mkTask("aaa [wait]"), b = mkTask("bbb [wait]"), c = mkTask("ccc [wait]");
    runner!.start(a.id, A()); runner!.start(b.id, A()); runner!.start(c.id, A());
    expect([a, b, c].map((t) => get(t.id).work!.state)).toEqual(["läuft", "läuft", "läuft"]);
    await waitFor(() => [a, b, c].every((t) => get(t.id).work?.state === "fertig"));
  });
  it("Timeout → kill und fehler", async () => {
    mk({ timeoutMin: 0.01 }); const t = mkTask("xyz [slow]"); runner!.start(t.id, A());
    await waitFor(() => get(t.id).work?.state === "fehler");
    expect(get(t.id).work!.error).toMatch(/Zeitüberschreitung nach/);
    await waitFor(() => runner!.running === 0);
  });
  it("Aufgabe gelöscht während Lauf → Prozess beendet, nichts geschrieben", async () => {
    mk(); const t = mkTask("xyz [slow]"); runner!.start(t.id, A());
    await waitFor(() => (get(t.id).work?.log?.length ?? 0) > 0);
    engine.deleteTask(t.id);
    await waitFor(() => runner!.running === 0);
    expect(engine.tasks).toHaveLength(0);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "data", "tasks.json"), "utf8"))).toEqual([]);
  });
  it("resume: --resume <id>, Prompt nur Rückmeldung", async () => {
    mk(); const t = mkTask("xyz"); runner!.start(t.id, A());
    await waitFor(() => get(t.id).work?.state === "fertig");
    expect(typeof runner!.start(t.id, A({ resume: true, feedback: "mach x" }))).not.toBe("string");
    await waitFor(() => get(t.id).work?.state === "fertig" && get(t.id).work!.attempts.length === 2);
    const second = argLog()[1];
    expect(second.args).toEqual(expect.arrayContaining(["--resume", "sess-1"]));
    expect(second.prompt).toBe("Rückmeldung vom Nutzer: mach x");
    expect(get(t.id).work!.result).toBe("ok");
  });
  it("zweites Resume in Folge: --resume <neue Session>, Prompt per stdin, Ergebnis verarbeitet", async () => {
    mk(); const t = mkTask("xyz"); runner!.start(t.id, A());
    await waitFor(() => get(t.id).work?.state === "fertig");
    runner!.start(t.id, A({ resume: true, feedback: "eins" }));
    await waitFor(() => get(t.id).work?.state === "fertig" && get(t.id).work!.attempts.length === 2);
    expect(get(t.id).work!.sessionId).toBe("sess-1r");
    expect(typeof runner!.start(t.id, A({ resume: true, feedback: "zwei" }))).not.toBe("string");
    await waitFor(() => get(t.id).work?.state === "fertig" && get(t.id).work!.attempts.length === 3);
    const third = argLog()[2];
    expect(third.args).toEqual(expect.arrayContaining(["--resume", "sess-1r"]));
    expect(third.prompt).toBe("Rückmeldung vom Nutzer: zwei");
    expect(chat.read(t.id).items.filter((e) => e.role === "result")).toHaveLength(3);
  });
  it("Nachricht zwischen result und Prozessende wird nicht abgewiesen, sondern als Resume nachgeholt", async () => {
    mk(); const t = mkTask("xyz [linger]"); runner!.start(t.id, A());
    await waitFor(() => chat.read(t.id).items.some((e) => e.role === "result"));
    expect(get(t.id).work?.state).toBe("läuft"); // Prozess lingert noch
    expect(runner!.say(t.id, "nachtrag")).toBe(true);
    await waitFor(() => get(t.id).work?.state === "fertig" && get(t.id).work!.attempts.length === 2, 15000);
    const second = argLog()[1];
    expect(second.args).toEqual(expect.arrayContaining(["--resume", "sess-1"]));
    expect(second.prompt).toBe("Rückmeldung vom Nutzer: nachtrag");
    expect(get(t.id).work!.result).toBe("ok");
  });
  it("frischer Neustart nach Fehler: Versuche bleiben, Altes wird geleert", async () => {
    mk(); const t = mkTask("xyz [crash]"); runner!.start(t.id, A());
    await waitFor(() => get(t.id).work?.state === "fehler");
    runner!.start(t.id, A());
    expect(get(t.id).work!.error).toBeUndefined();
    await waitFor(() => get(t.id).work!.attempts.length === 2 && get(t.id).work!.state === "fehler");
    expect(argLog()[1].args).not.toContain("--resume");
  });
  it("Chat: Auftrag, Agent-Text, Werkzeug, maskierter Werkzeug-Auszug, Ergebnis; --input-format stream-json", async () => {
    mk(); const t = mkTask("Ding [edit]"); runner!.start(t.id, A());
    await waitFor(() => get(t.id).work?.state === "fertig");
    const items = chat.read(t.id).items;
    expect(items.map((e) => e.role)).toEqual(["user", "system", "agent", "tool", "tool", "tool", "tool", "result"]);
    expect(items[2].text).toBe("Ich fange an");
    expect(items[3]).toMatchObject({ tool: "Edit", target: "a.txt" });
    const ex = items[5];
    expect(ex.text).toContain("3 passed"); expect(ex.text).not.toContain("geheim123456");
    expect(items[7].text).toBe("Fertig ok");
    expect(argLog()[0].args).toEqual(expect.arrayContaining(["--input-format", "stream-json"]));
  });
  it("Multi-Turn: say während des Laufs, zweites result, endet einmal, stdin danach zu", async () => {
    mk(); const t = mkTask("Ding [multi]"); runner!.start(t.id, A());
    expect(runner!.say(t.id, "und noch das")).toBe(true);
    await waitFor(() => chat.read(t.id).items.some((e) => e.role === "result"));
    expect(get(t.id).work!.state).toBe("läuft"); // erstes result bei pending 1 beendet nicht
    await waitFor(() => get(t.id).work?.state === "fertig");
    const w = get(t.id).work!;
    expect(w.result).toBe("antwort: und noch das"); // Endzustand aus dem letzten result
    expect(w.attempts).toHaveLength(1);
    expect(chat.read(t.id).items.filter((e) => e.role === "result").map((e) => e.text)).toEqual(["erste Antwort", "antwort: und noch das"]);
    expect(fs.readFileSync(path.join(dir, "msgs.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l))).toEqual(["und noch das"]);
    expect(runner!.say(t.id, "zu spät")).toBe(false);
    await waitFor(() => runner!.running === 0);
  });
  it("say ohne Lauf → false; wartende Notiz kommt in den Prompt", async () => {
    mk({ mp: 1 }); const a = mkTask("aaa [wait]"), b = mkTask("bbb");
    expect(runner!.say(a.id, "x")).toBe(false);
    runner!.start(a.id, A()); runner!.start(b.id, A());
    expect(runner!.say(b.id, "x")).toBe(false); // wartet noch
    engine.setWork(b.id, { pendingNotes: ["bitte klein halten"] });
    await waitFor(() => get(b.id).work?.state === "fertig");
    expect(argLog().find((c) => c.prompt.includes("bbb"))!.prompt).toContain("Nachricht vom Nutzer: bitte klein halten");
    expect(get(b.id).work!.pendingNotes).toBeUndefined();
  });
  it("Startfehler", () => {
    const t = mkTask("xyz");
    expect(mk({ exe: null }).start(t.id, A())).toBe("Claude CLI nicht gefunden");
    expect(mk({ mode: "bypassPermissions" }).start(t.id, A())).toBe("ungültiger Rechte-Modus");
    expect(mk({ mode: "x --dangerously-skip-permissions" }).start(t.id, A())).toBe("ungültiger Rechte-Modus");
    mk();
    expect(runner!.start("nope", A())).toBe("Aufgabe nicht gefunden");
    expect(runner!.start(t.id, A({ cwd: path.join(dir, "gibtsnicht") }))).toBe("Ordner fehlt");
    expect(runner!.start(t.id, A({ agent: "a b; calc" }))).toBe("ungültiger Agent");
    expect(get(t.id).work).toBeUndefined();
  });
  it("onBoot bricht wartende/laufende ab", () => {
    const a = mkTask("aaa"), b = mkTask("bbb"), c = mkTask("ccc");
    engine.setWork(a.id, { agent: null, cwd: work, why, state: "läuft", attempts: [{ started: 1, state: "läuft" }], pid: 4 }, { status: "in Arbeit", assignee: "Agent" });
    engine.setWork(b.id, { agent: null, cwd: work, why, state: "wartet", queuePos: 1, attempts: [] });
    engine.setWork(c.id, { agent: null, cwd: work, why, state: "fertig", attempts: [] });
    mk().onBoot();
    expect(get(a.id).work).toMatchObject({ state: "abgebrochen", error: "abgebrochen (NEXUS neu gestartet)" });
    expect(get(a.id).work!.pid).toBeUndefined(); expect(get(a.id).status).toBe("offen");
    expect(get(a.id).work!.attempts[0].state).toBe("abgebrochen");
    expect(get(b.id).work!.state).toBe("abgebrochen"); expect(get(b.id).work!.queuePos).toBeUndefined();
    expect(get(c.id).work!.state).toBe("fertig");
  });
});

describe("explainError", () => {
  it("übersetzt die fehlende Anmeldung, lässt anderes durch", () => {
    expect(explainError("Not logged in · Please run /login")).toMatch(/nicht angemeldet.*\/login/);
    expect(explainError("  Rate limit  ")).toBe("Rate limit");
    expect(explainError("")).toBe("Lauf meldete einen Fehler");
  });
});

describe("parseStreamLine: Laufdaten", () => {
  it("liest Schritte, Dauer und Kosten aus der result-Zeile, ignoriert Unsinn", () => {
    expect(parseStreamLine(JSON.stringify({ type: "result", result: "ok", is_error: false, num_turns: 4, duration_ms: 1200, total_cost_usd: 0.05 }), "C:/x")).toEqual({ result: { text: "ok", isError: false, stats: { turns: 4, ms: 1200, costUsd: 0.05 } } });
    expect(parseStreamLine(JSON.stringify({ type: "result", result: "ok", num_turns: -1, duration_ms: "x" }), "C:/x")).toEqual({ result: { text: "ok", isError: false } });
  });
});
