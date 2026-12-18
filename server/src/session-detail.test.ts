import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_PRICES } from "./pricing.ts";
import { findSessionFile, readSessionDetail, sessionDetail } from "./session-detail.ts";

const line = (o: object) => JSON.stringify(o);
const T0 = Date.UTC(2026, 11, 5, 10), iso = (m: number) => new Date(T0 + m * 60000).toISOString();
const fixture = [
  line({ type: "user", timestamp: iso(0), message: { role: "user", content: "Erster Prompt " + "x".repeat(600) } }),
  line({ type: "assistant", timestamp: iso(1), message: { model: "claude-opus-5-5", usage: { input_tokens: 100, output_tokens: 1000, cache_read_input_tokens: 5000, cache_creation_input_tokens: 200 }, content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "geheim.txt" } }, { type: "tool_use", id: "t2", name: "Bash", input: { command: "ls" } }] } }),
  line({ type: "user", timestamp: iso(2), message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: "GEHEIMER DATEIINHALT" }] } }),
  line({ type: "user", timestamp: iso(3), message: { role: "user", content: "Zweiter Prompt token=abcd1234secret" } }),
  line({ type: "user", timestamp: iso(4), isSidechain: true, message: { role: "user", content: "Subagent-Prompt" } }),
  line({ type: "assistant", timestamp: iso(5), message: { model: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 500 }, content: [{ type: "tool_use", id: "t3", name: "Read", input: {} }] } }),
  line({ type: "assistant", timestamp: iso(6), message: { model: "<synthetic>", usage: { output_tokens: 99 }, content: [] } }),
  "kaputte zeile",
].join("\n");

describe("sessionDetail", () => {
  const d = sessionDetail(fixture, "abc", "proj", DEFAULT_PRICES);
  it("Kopf: Zeitraum, Dauer, Runden", () => {
    expect(d).toMatchObject({ id: "abc", project: "proj", started: T0, ended: T0 + 6 * 60000, durationMs: 6 * 60000, turns: 2 });
  });
  it("Prompts: nur Nutzer, gekürzt, geschwärzt, keine Ergebnisse", () => {
    expect(d.prompts).toHaveLength(2);
    expect(d.prompts[0].text).toHaveLength(500);
    expect(d.prompts[1].text).toContain("token=***");
    expect(JSON.stringify(d)).not.toMatch(/GEHEIMER|Subagent-Prompt|geheim\.txt/);
  });
  it("Werkzeuge: Anzahl und Fehler", () => {
    expect(d.tools).toEqual([{ name: "Read", count: 2, failed: 0 }, { name: "Bash", count: 1, failed: 1 }]);
  });
  it("Modelle und Kosten, synthetisch ignoriert", () => {
    expect(d.models.map((m) => m.model)).toEqual(["Opus", "Sonnet"]);
    expect(d.models[0]).toMatchObject({ out: 1000, in: 100, cacheRead: 5000, cacheCreate: 200 });
    const opus = (100 * 4 + 1000 * 20 + 5000 * 0.2 + 200 * 5) / 1e6, sonnet = (10 * 2 + 500 * 10) / 1e6;
    expect(d.costUsd).toBeCloseTo(opus + sonnet, 9);
  });
  it("unbekanntes Modell: costUsd null", () => {
    const x = sessionDetail(line({ type: "assistant", timestamp: iso(0), message: { model: "foo", usage: { output_tokens: 5 }, content: [] } }), "a", "p", DEFAULT_PRICES);
    expect(x.costUsd).toBeNull();
  });
});

describe("findSessionFile / readSessionDetail", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-"));
  fs.mkdirSync(path.join(dir, "proj", "s1", "subagents"), { recursive: true });
  fs.writeFileSync(path.join(dir, "proj", "s1.jsonl"), fixture);
  fs.writeFileSync(path.join(dir, "proj", "s1", "subagents", "agent-x.jsonl"), fixture);
  fs.writeFileSync(path.join(dir, "..", "outside-sd.jsonl"), fixture);
  it("findet Haupt-Datei, nie Subagents", () => {
    expect(findSessionFile(dir, "s1")).toBe(path.join(dir, "proj", "s1.jsonl"));
    expect(findSessionFile(dir, "agent-x")).toBeNull();
    expect(readSessionDetail(dir, "s1", DEFAULT_PRICES)?.project).toBe("proj");
  });
  it("lehnt Traversal und Fremdzeichen ab", () => {
    for (const id of ["../outside-sd", "..\\outside-sd", "a/b", "", "x.y", "outside-sd", "%2e%2e", "a".repeat(101)]) expect(readSessionDetail(dir, id, DEFAULT_PRICES)).toBeNull();
  });
});
