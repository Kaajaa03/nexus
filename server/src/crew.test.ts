import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseAgent, readDefs, summarizeSub, scanSubs, buildCrew, crewReport, type SubSummary } from "./crew.ts";
import type { LiveReport } from "./live.ts";

const NOW = Date.parse("2026-11-26T12:00:00Z");
const iso = (s: number) => new Date(NOW - s * 1000).toISOString();
let root: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-crew-")); });

const asst = (ago: number, model: string, out = 100) => JSON.stringify({ type: "assistant", isSidechain: true, timestamp: iso(ago), message: { model, usage: { input_tokens: 10, output_tokens: out, cache_creation_input_tokens: 5, cache_read_input_tokens: 999 }, content: [] } });
const user = (ago: number) => JSON.stringify({ type: "user", isSidechain: true, timestamp: iso(ago), message: { role: "user", content: "Auftrag" } });
function putSub(session: string, id: string, meta: Record<string, unknown>, lines: string[], ageSec: number, project = "C--ai-demo") {
  const dir = path.join(root, "t", project, session, "subagents");
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `agent-${id}.jsonl`);
  fs.writeFileSync(f, lines.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, `agent-${id}.meta.json`), JSON.stringify(meta));
  const t = new Date(NOW - ageSec * 1000); fs.utimesSync(f, t, t);
}

describe("parseAgent / readDefs", () => {
  it("reads name, shortened description, model and tools from the frontmatter", () => {
    const long = "x".repeat(300);
    const d = parseAgent(`---\nname: kayy-scout\ndescription: ${long}\nmodel: haiku\ntools: Read, Grep, Glob, Bash\n---\nText`, "a.md")!;
    expect(d.name).toBe("kayy-scout");
    expect(d.model).toBe("haiku");
    expect(d.tools).toEqual(["Read", "Grep", "Glob", "Bash"]);
    expect(d.description.length).toBeLessThanOrEqual(160);
    expect(d.description.endsWith("…")).toBe(true);
  });
  it("skips files without frontmatter and tolerates CRLF; missing dir reports exists=false", () => {
    expect(parseAgent("kein frontmatter", "x.md")).toBeNull();
    expect(parseAgent("---\r\nname: a\r\nmodel: opus\r\n---\r\n", "a.md")!.model).toBe("opus");
    const dir = path.join(root, "agents"); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "b.md"), "---\nname: b\n---\n"); fs.writeFileSync(path.join(dir, "c.md"), "nix"); fs.writeFileSync(path.join(dir, "d.txt"), "---\nname: d\n---");
    const r = readDefs(dir);
    expect(r.exists).toBe(true);
    expect(r.defs.map((x) => x.name)).toEqual(["b"]);
    expect(readDefs(path.join(root, "gibtsnicht"))).toEqual({ defs: [], exists: false });
  });
});

describe("summarizeSub / scanSubs", () => {
  it("derives span, actual models and tokens (cache reads excluded), skipping broken lines", () => {
    const s = summarizeSub([user(300), asst(250, "claude-opus-5-5", 200), "kaputt {{", asst(100, "claude-opus-5-5", 50), asst(90, "<synthetic>")], { agentType: "kayy-coder", description: "Baue X", model: "sonnet" }, "a1", "sess", "proj");
    expect(s.type).toBe("kayy-coder");
    expect(s.lastTs - s.firstTs).toBe(210_000);
    expect(s.models).toEqual({ "claude-opus-5-5": 2 });
    expect(s.outTokens).toBe(250);
    expect(s.inTokens).toBe(30);
  });
  it("scans only subagent files of the last 30 days and caches by size/mtime", async () => {
    putSub("s1", "a", { agentType: "kayy-scout", description: "Suche", model: "haiku" }, [user(200), asst(100, "claude-haiku-5-5")], 100);
    putSub("s1", "old", { agentType: "kayy-scout", description: "alt" }, [asst(100, "claude-haiku-5-5")], 40 * 86400);
    const main = path.join(root, "t", "C--ai-demo", "s1.jsonl"); fs.writeFileSync(main, asst(10, "claude-sonnet-5-5"));
    const cacheFile = path.join(root, "cache", "crew.json");
    const r1 = await scanSubs({ transcriptsDir: path.join(root, "t"), cacheFile, now: NOW });
    expect(r1.map((x) => x.id)).toEqual(["agent-a"]);
    expect(r1[0].project).toBe("C--ai-demo");
    expect(r1[0].session).toBe("s1");
    // Cache-Treffer: manipulierte Cache-Beschreibung bleibt erhalten, solange die Datei unverändert ist
    const c = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    expect(c.v).toBe(2);
    const k = Object.keys(c.files)[0]; c.files[k].sum.description = "AUS DEM CACHE"; fs.writeFileSync(cacheFile, JSON.stringify(c));
    expect((await scanSubs({ transcriptsDir: path.join(root, "t"), cacheFile, now: NOW }))[0].description).toBe("AUS DEM CACHE");
    // falsche Version verwirft den Cache
    c.v = 0; fs.writeFileSync(cacheFile, JSON.stringify(c));
    expect((await scanSubs({ transcriptsDir: path.join(root, "t"), cacheFile, now: NOW }))[0].description).toBe("Suche");
  });
  it("returns an empty list for a missing transcripts dir", async () => {
    expect(await scanSubs({ transcriptsDir: path.join(root, "nix"), cacheFile: path.join(root, "c.json"), now: NOW })).toEqual([]);
  });
});

const sub = (p: Partial<SubSummary> & { type: string }): SubSummary => ({ id: "x", session: "s", project: "p", description: "", metaModel: "", firstTs: NOW - 120_000, lastTs: NOW - 60_000, models: { "claude-sonnet-5-5": 1 }, inTokens: 10, outTokens: 100, ...p });

describe("buildCrew", () => {
  const defs = [
    { name: "kayy-architect", description: "Architektur und schwieriges Debugging", model: "opus", tools: ["Read"], file: "a" },
    { name: "kayy-coder", description: "Implementierer", model: "sonnet", tools: ["Read", "Edit"], file: "b" },
    { name: "kayy-unused", description: "ungenutzt", model: null, tools: [], file: "c" },
  ];
  it("counts uses, last time, median duration, actual models and the last 8 runs (newest first)", () => {
    const subs = Array.from({ length: 10 }, (_, i) => sub({ type: "kayy-coder", id: `r${i}`, description: `Auftrag ${i}`, lastTs: NOW - (i + 1) * 3600_000, firstTs: NOW - (i + 1) * 3600_000 - 60_000 }));
    const r = buildCrew({ defs, dirPath: "d", dirExists: true, subs, live: null, now: NOW });
    const c = r.agents.find((a) => a.name === "kayy-coder")!;
    expect(c.uses).toBe(10);
    expect(c.lastTs).toBe(NOW - 3600_000);
    expect(c.medianDurationMs).toBe(60_000);
    expect(c.models).toEqual([{ model: "Sonnet", uses: 10 }]);
    expect(c.runs).toHaveLength(8);
    expect(c.runs[0].description).toBe("Auftrag 0");
    expect(c.outTokens).toBe(1000);
    expect(r.agents.find((a) => a.name === "kayy-unused")!.uses).toBe(0);
    expect(r.totals).toEqual({ defined: 3, uses: 10, running: 0 });
  });
  it("lists used agents without definition after the defined ones; ignores uses outside 30 days", () => {
    const r = buildCrew({ defs, dirPath: "d", dirExists: true, subs: [sub({ type: "Explore" }), sub({ type: "Explore" }), sub({ type: "alt", lastTs: NOW - 31 * 86400000 })], live: null, now: NOW });
    expect(r.agents.map((a) => a.name)).toEqual(["kayy-architect", "kayy-coder", "kayy-unused", "Explore"]);
    expect(r.agents.at(-1)).toMatchObject({ defined: false, uses: 2 });
  });
  it("flags Opus runs of non-architecture agents with evidence, but not architect/design roles", () => {
    const opus = { "claude-opus-5-5": 3 };
    const r = buildCrew({ defs, dirPath: "d", dirExists: true, subs: [
      sub({ type: "kayy-coder", models: opus, description: "Cal Animatic" }), sub({ type: "kayy-coder" }),
      sub({ type: "kayy-architect", models: opus }), sub({ type: "ui-designer", models: opus }), sub({ type: "general-purpose", models: opus }),
    ], live: null, now: NOW });
    expect(r.hints.map((h) => h.agent).sort()).toEqual(["general-purpose", "kayy-coder"]);
    const h = r.hints.find((x) => x.agent === "kayy-coder")!;
    expect(h.count).toBe(1);
    expect(h.evidence).toMatch(/1 von 2 Einsätzen mit Opus/);
    expect(h.evidence).toMatch(/Cal Animatic/);
    expect(r.agents.find((a) => a.name === "kayy-architect")!.hint).toBeNull();
  });
  it("marks agents running now from the live report (not finished, not idle)", () => {
    const live = { now: NOW, touches: [], sessions: [{ id: "s9", project: "C--ai-demo", subs: [
      { id: "a", type: "kayy-coder", description: "läuft", model: "Sonnet", status: "arbeitet", finished: false, lastTs: NOW - 5000, events: [], activity: [] },
      { id: "b", type: "kayy-coder", description: "fertig", model: "Sonnet", status: "ruhig", finished: true, lastTs: NOW - 5000, events: [], activity: [] },
    ] }] } as unknown as LiveReport;
    const r = buildCrew({ defs, dirPath: "d", dirExists: true, subs: [], live, now: NOW });
    expect(r.agents.find((a) => a.name === "kayy-coder")!.now).toMatchObject([{ description: "läuft", status: "arbeitet", session: "s9" }]);
    expect(r.totals.running).toBe(1);
  });
  it("reports a missing agents dir honestly (empty + note)", () => {
    const r = buildCrew({ defs: [], dirPath: "/nix", dirExists: false, subs: [], live: null, now: NOW });
    expect(r.agents).toEqual([]);
    expect(r.dir.exists).toBe(false);
    expect(r.dir.note).toMatch(/nicht gefunden/);
  });
});

describe("crewReport", () => {
  it("combines definitions from the agents dir with fixture transcripts", async () => {
    const dir = path.join(root, "agents"); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "kayy-coder.md"), "---\nname: kayy-coder\ndescription: Implementierer\nmodel: sonnet\ntools: Read, Edit\n---\n");
    putSub("s1", "a", { agentType: "kayy-coder", description: "Baue Mannschaft" }, [user(300), asst(200, "claude-opus-5-5", 40)], 200);
    const r = await crewReport({ agentsDir: dir, transcriptsDir: path.join(root, "t"), cacheFile: path.join(root, "c.json"), live: null, now: NOW });
    expect(r.agents).toHaveLength(1);
    expect(r.agents[0]).toMatchObject({ name: "kayy-coder", uses: 1, tools: ["Read", "Edit"] });
    expect(r.agents[0].hint?.count).toBe(1);
    expect(r.dir.note).toBeNull();
  });
});

describe("Maskierung, Frontmatter, Cache", () => {
  const SECRET = "ghp_abcdefghijklmnop1234567890";
  it("schwärzt Secrets in Auftragstexten, Hinweisen und Agent-Beschreibungen", () => {
    const s = summarizeSub([asst(10, "claude-opus-4"), user(5)], { agentType: "x", description: `deploy mit ${SECRET} und --password hunter2` }, "i", "s", "p");
    expect(s.description).not.toContain("abcdefghijklmnop");
    expect(s.description).not.toContain("hunter2");
    const r = buildCrew({ defs: [], dirPath: "d", dirExists: true, subs: [{ ...s, type: "x", firstTs: NOW - 20000, lastTs: NOW - 10000, models: { "claude-opus-4": 1 } }], live: null, now: NOW });
    expect(r.hints[0].evidence).not.toContain("abcdefghijklmnop");
    expect(parseAgent(`---\nname: a\ndescription: nutze ${SECRET}\n---\n`, "a.md")!.description).not.toContain("abcdefghijklmnop");
  });
  it("liest Block-Scalars und YAML-Listen im Frontmatter", () => {
    const d = parseAgent("---\nname: a\ndescription: >-\n  Erste Zeile\n  zweite Zeile\nmodel: haiku\ntools:\n  - Read\n  - Grep\n---\n", "a.md")!;
    expect(d.description).toBe("Erste Zeile zweite Zeile");
    expect(d.tools).toEqual(["Read", "Grep"]);
    expect(d.model).toBe("haiku");
    expect(parseAgent("---\nname: b\ndescription: |\n  Eins\n  Zwei\n---\n", "b.md")!.description).toBe("Eins Zwei");
  });
  it("schreibt die Cache-Datei nur bei Änderungen", async () => {
    putSub("s1", "a1", { agentType: "t", description: "d" }, [user(100), asst(90, "claude-sonnet-4")], 80);
    const cacheFile = path.join(root, "cache", "crew.json");
    const opts = { transcriptsDir: path.join(root, "t"), cacheFile, now: NOW };
    await scanSubs(opts);
    const m1 = fs.statSync(cacheFile).mtimeMs;
    await new Promise((r) => setTimeout(r, 30));
    await scanSubs(opts);
    expect(fs.statSync(cacheFile).mtimeMs).toBe(m1);
  });
});
