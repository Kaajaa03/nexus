import { describe, it, expect } from "vitest";
import { summarizeLines, buildReport, type FileSummary } from "./coach.ts";
import { DEFAULT_PRICES } from "./pricing.ts";

const NOW = Date.parse("2026-11-26T12:00:00Z");
const user = (text: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ type: "user", sessionId: "s1", timestamp: "2026-11-25T10:00:00Z", isSidechain: false, message: { role: "user", content: text }, ...extra });
const asst = (model: string, out: number, tools: { name: string; input?: unknown }[] = [], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "assistant", sessionId: "s1", timestamp: "2026-11-25T10:01:00Z", isSidechain: false, ...extra, message: { model, usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: 100, cache_creation_input_tokens: 5 }, content: tools.map((t) => ({ type: "tool_use", name: t.name, input: t.input ?? {} })) } });

describe("summarizeLines", () => {
  it("counts only real human prompts", () => {
    const s = summarizeLines([
      user("Bitte baue die Console mit Quellen"),
      user([{ type: "tool_result", content: "x" }]),
      user("<task-notification><task-id>1</task-id></task-notification>"),
      user("Stop hook feedback: Brain-Checkpoint"),
      user("Base directory for this skill: C:/x/skills/brainstorming # Brainstorming"),
      user("Sidechain-Prompt von einem Subagent", { isSidechain: true }),
      user("Bot-Nachricht", { turnOrigin: "peer" }),
      "kaputte zeile {{{",
    ]);
    expect(s.prompts.map((p) => p.text)).toEqual(["Bitte baue die Console mit Quellen"]);
  });
  it("counts tool errors via tool_use_id and raw cat/grep Bash calls", () => {
    const s = summarizeLines([
      JSON.stringify({ type: "assistant", sessionId: "s1", timestamp: "2026-11-25T10:01:00Z", isSidechain: false, message: { model: "claude-sonnet-5-5", usage: { output_tokens: 10 }, content: [{ type: "tool_use", id: "t1", name: "Edit", input: {} }, { type: "tool_use", id: "t2", name: "Bash", input: { command: "grep -rn foo ." } }] } }),
      JSON.stringify({ type: "user", sessionId: "s1", timestamp: "2026-11-25T10:02:00Z", isSidechain: false, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: "not found" }] } }),
      JSON.stringify({ type: "user", sessionId: "s1", timestamp: "2026-11-25T10:03:00Z", isSidechain: false, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "ok" }] } }),
      JSON.stringify({ type: "user", sessionId: "s1", timestamp: "2026-11-25T10:04:00Z", isSidechain: false, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "unbekannt", is_error: true, content: "x" }] } }),
    ]);
    expect(s.errors).toEqual({ Edit: 1, unbekannt: 1 });
    expect(s.bashRaw).toBe(1);
  });
  it("sums tokens per model and counts tools, skills and subagents", () => {
    const s = summarizeLines([
      asst("claude-opus-5-5", 1000, [{ name: "Read" }, { name: "Read" }, { name: "Skill", input: { skill: "brain-save" } }, { name: "Agent", input: { subagent_type: "kayy-scout" } }]),
      asst("claude-haiku-5-5", 200),
    ]);
    expect(s.models["claude-opus-5-5"].out).toBe(1000);
    expect(s.models["claude-haiku-5-5"].cacheRead).toBe(100);
    expect(s.tools.Read).toBe(2);
    expect(s.skills["brain-save"]).toBe(1);
    expect(s.agents["kayy-scout"]).toBe(1);
  });
});

const fs = (over: Partial<FileSummary> = {}): FileSummary => ({ sessionId: "a", project: "p", firstTs: "2026-11-20T00:00:00Z", lastTs: "2026-11-25T00:00:00Z", prompts: [], models: {}, tools: {}, skills: {}, agents: {}, errors: {}, bashRaw: 0, assistantMsgs: 0, days: {}, ...over });

describe("buildReport", () => {
  it("gives no tips and no crash on empty data", () => {
    const r = buildReport([], NOW, []);
    expect(r.tips).toEqual([]);
    expect(r.totals.sessions).toBe(0);
  });
  it("flags a high Opus share with the real numbers as evidence", () => {
    const r = buildReport([fs({ models: { "claude-opus-5-5": { in: 0, out: 80000, cacheRead: 0, cacheCreate: 0, msgs: 10 }, "claude-haiku-5-5": { in: 0, out: 20000, cacheRead: 0, cacheCreate: 0, msgs: 10 } } })], NOW, []);
    const t = r.tips.find((x) => x.id === "opus-share");
    expect(t).toBeDefined();
    expect(t!.evidence.join(" ")).toContain("80 %");
  });
  it("estimates Opus saving: share 80 % -> 15 %, moved part at Sonnet prices", () => {
    const models = { "claude-opus-5-5": { in: 1e6, out: 80000, cacheRead: 0, cacheCreate: 0, msgs: 10 }, "claude-haiku-5-5": { in: 0, out: 20000, cacheRead: 0, cacheCreate: 0, msgs: 10 } };
    const t = buildReport([fs({ models })], NOW, [], undefined, DEFAULT_PRICES).tips.find((x) => x.id === "opus-share")!;
    // Opus: 1 Mio in x4 + 80k out x20/1e6 = 4 + 1.6 = 5.6; Sonnet: 2 + 0.8 = 2.8; Differenz 2.8; f = 1 - 0.15/0.8 = 0.8125
    expect(t.savingUsd).toBeCloseTo(2.8 * 0.8125, 6);
  });
  it("gives no saving without prices", () => {
    const models = { "claude-opus-5-5": { in: 0, out: 80000, cacheRead: 0, cacheCreate: 0, msgs: 10 }, "claude-haiku-5-5": { in: 0, out: 20000, cacheRead: 0, cacheCreate: 0, msgs: 10 } };
    expect(buildReport([fs({ models })], NOW, []).tips.find((x) => x.id === "opus-share")!.savingUsd).toBeUndefined();
  });
  it("finds recurring prompts across sessions and drafts a skill with its own name", () => {
    const p = (t: string) => ({ ts: "2026-11-25T10:00:00Z", text: t });
    const r = buildReport([
      fs({ sessionId: "a", prompts: [p("Brain-Checkpoint bitte aktualisieren 1"), p("anderes")] }),
      fs({ sessionId: "b", prompts: [p("Brain-Checkpoint bitte aktualisieren 2")] }),
      fs({ sessionId: "c", prompts: [p("Brain-Checkpoint bitte aktualisieren 3")] }),
    ], NOW, []);
    const t = r.tips.find((x) => x.id === "repeat-prompts");
    expect(t).toBeDefined();
    expect(t!.evidence.join(" ")).toMatch(/3×/);
    expect(t!.draft).toContain("SKILL");
    expect(t!.draft).toMatch(/name: brain-checkpoint-bitte-aktualisieren/);
  });
  it("flags raw cat/grep usage in Bash", () => {
    const r = buildReport([fs({ bashRaw: 12 }), fs({ bashRaw: 3 })], NOW, []);
    const t = r.tips.find((x) => x.id === "bash-for-search");
    expect(t).toBeDefined();
    expect(t!.evidence.join(" ")).toContain("15");
  });
  it("aggregates tool errors and names the worst tools", () => {
    const r = buildReport([fs({ errors: { Bash: 12, Edit: 4 } }), fs({ errors: { Bash: 2 } })], NOW, []);
    const t = r.tips.find((x) => x.id === "tool-errors");
    expect(t).toBeDefined();
    expect(t!.evidence.join(" ")).toContain("18");
    expect(t!.evidence.join(" ")).toMatch(/Bash: 14×/);
  });
  it("flags sessions that only chase errors", () => {
    const p = (t: string) => ({ ts: "2026-11-25T10:00:00Z", text: t });
    const prompts = [p("nochmal versuchen"), p("funktioniert nicht"), p("immer noch derselbe Fehler"), p("kriege eine Exception"), p("warum geht das nicht"), ...Array.from({ length: 15 }, () => p("regulärer Auftrag mit ausreichend Länge"))];
    const r = buildReport([fs({ prompts })], NOW, []);
    const t = r.tips.find((x) => x.id === "retry-prompts");
    expect(t).toBeDefined();
    expect(t!.evidence.join(" ")).toMatch(/5 von 20/);
  });
  it("flags many edits without a todo list or plan", () => {
    const r = buildReport([fs({ tools: { Edit: 25 } }), fs({ tools: { Write: 25 } })], NOW, []);
    const ids = r.tips.map((x) => x.id);
    expect(ids).toContain("no-todos");
    expect(ids).toContain("no-plan");
  });
  it("drafts a clarification skill for vague prompts", () => {
    const p = (t: string) => ({ ts: "2026-11-25T10:00:00Z", text: t });
    const prompts = [p("mach das mal"), p("passt das so"), p("und jetzt bitte"), p("sieh dir das an"), p("kannst du das machen"), p("mach weiter so"), p("schau mal drauf"), ...Array.from({ length: 13 }, () => p("ausführlicher Auftrag mit Zielangabe und Kontext"))];
    const r = buildReport([fs({ prompts })], NOW, []);
    const t = r.tips.find((x) => x.id === "vague-prompts");
    expect(t).toBeDefined();
    expect(t!.draft).toContain("auftrag-vorlage");
  });
  it("lists installed but unused skills", () => {
    const r = buildReport([fs({ skills: { "brain-save": 3 } })], NOW, ["brain-save", "a", "b", "c", "d"]);
    const t = r.tips.find((x) => x.id === "unused-skills");
    expect(t).toBeDefined();
    expect(t!.evidence.join(" ")).toContain("4 von 5");
    expect(r.skills.unused).toEqual(["a", "b", "c", "d"]);
  });
  it("names what already works well, with numbers", () => {
    const r = buildReport([fs({ tools: { Agent: 30 }, models: { "claude-sonnet-5-5": { in: 100, out: 90000, cacheRead: 9000, cacheCreate: 100, msgs: 5 }, "claude-opus-5-5": { in: 0, out: 1000, cacheRead: 0, cacheCreate: 0, msgs: 1 } } })], NOW, []);
    const g = r.good.join(" ");
    expect(g).toMatch(/Cache/);
    expect(g).toMatch(/Opus/);
    expect(g).toMatch(/30 Subagent/);
    expect(buildReport([], NOW, []).good).toEqual([]);
  });
  it("estimates cost only for models with a user price", () => {
    const u = { in: 1e6, out: 1e6, cacheRead: 0, cacheCreate: 0, msgs: 1 };
    const r = buildReport([fs({ models: { "claude-sonnet-5-5": u, "claude-opus-5-5": u } })], NOW, [], undefined, { sonnet: { inPerM: 1, outPerM: 2, cacheReadPerM: 0, cacheWritePerM: 0 } });
    expect(r.byModel.find((m) => m.model === "Sonnet")?.costUsd).toBeCloseTo(3);
    expect(r.byModel.find((m) => m.model === "Opus")?.costUsd).toBeNull();
    expect(r.totals.costUsd).toBeCloseTo(3);
    expect(buildReport([fs({ models: { "claude-opus-5-5": u } })], NOW, []).totals.costUsd).toBeNull();
  });
  it("ignores sessions older than the 30 day window", () => {
    const r = buildReport([fs({ lastTs: "2026-09-01T00:00:00Z", models: { "claude-opus-5-5": { in: 0, out: 999999, cacheRead: 0, cacheCreate: 0, msgs: 1 } } })], NOW, []);
    expect(r.totals.sessions).toBe(0);
  });
});
