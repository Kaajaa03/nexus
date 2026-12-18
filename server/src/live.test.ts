import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanLive, toVaultRel, bucketActivity, maskSecrets } from "./live.ts";

const NOW = Date.parse("2026-11-26T12:00:00Z");
let root: string; let vault: string;
const iso = (s: number) => new Date(NOW - s * 1000).toISOString();
const line = (o: unknown) => JSON.stringify(o);
const asst = (ago: number, tools: { name: string; input: unknown }[], model = "claude-sonnet-5-5") =>
  line({ type: "assistant", sessionId: "s1", timestamp: iso(ago), isSidechain: false, message: { model, usage: { output_tokens: 100 }, content: tools.map((t) => ({ type: "tool_use", name: t.name, input: t.input })) } });
const human = (ago: number, text: string) => line({ type: "user", sessionId: "s1", timestamp: iso(ago), isSidechain: false, message: { role: "user", content: text } });
const put = (rel: string, lines: string[], ageSec: number) => {
  const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, lines.join("\n") + "\n");
  const t = new Date(NOW - ageSec * 1000); fs.utimesSync(f, t, t);
  return f;
};
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-live-")); vault = path.join(root, "VaultX"); fs.mkdirSync(vault); });

describe("toVaultRel", () => {
  it("maps files inside the vault to relative note paths, ignores others", () => {
    expect(toVaultRel(path.join(vault, "Projekte", "A.md"), vault)).toBe("Projekte/A.md");
    expect(toVaultRel(path.join(root, "anders", "B.md"), vault)).toBeNull();
    expect(toVaultRel(path.join(vault, "bild.png"), vault)).toBeNull();
  });
});

describe("bucketActivity", () => {
  it("counts events per 5 s bucket over the last 5 minutes (oldest first)", () => {
    const b = bucketActivity([NOW - 2000, NOW - 3000, NOW - 61000], NOW);
    expect(b).toHaveLength(60);
    expect(b[59]).toBe(2);
    expect(b[59 - 12]).toBe(1);
  });
});

describe("scanLive", () => {
  it("reports an active session with prompt, tool events and activity", () => {
    put("proj/s1.jsonl", [human(40, "Baue die Halle mit Live-Stationen"), asst(10, [{ name: "Read", input: { file_path: path.join(vault, "Projekte", "A.md") } }]), asst(3, [{ name: "Bash", input: { command: "npm test" } }])], 3);
    const r = scanLive({ transcriptsDir: root, vault, now: NOW });
    expect(r.sessions).toHaveLength(1);
    const s = r.sessions[0];
    expect(s.status).toBe("arbeitet");
    expect(s.title).toContain("Halle");
    expect(s.events.map((e) => e.tool)).toEqual(["Bash", "Read"]);
    expect(r.touches.map((t) => t.path)).toEqual(["Projekte/A.md"]);
    expect(s.activity[59]).toBeGreaterThan(0);
  });
  it("classifies waiting and idle sessions and drops old ones", () => {
    put("p/a.jsonl", [human(100, "wartet gerade"), asst(90, [])], 90);
    put("p/b.jsonl", [human(1000, "ruhig"), asst(900, [])], 900);
    put("p/c.jsonl", [human(5000, "alt"), asst(4900, [])], 4900);
    const r = scanLive({ transcriptsDir: root, vault, now: NOW });
    const by = Object.fromEntries(r.sessions.map((s) => [s.title, s.status]));
    expect(by["wartet gerade"]).toBe("wartet");
    expect(by["ruhig"]).toBe("ruhig");
    expect(by["alt"]).toBeUndefined();
  });
  it("attaches subagents with type, description and model from their meta file", () => {
    put("p/s1.jsonl", [human(30, "Hauptauftrag"), asst(5, [])], 5);
    put("p/s1/subagents/agent-abc.jsonl", [asst(4, [{ name: "Grep", input: { pattern: "x" } }])], 4);
    fs.writeFileSync(path.join(root, "p", "s1", "subagents", "agent-abc.meta.json"), JSON.stringify({ agentType: "kayy-scout", description: "Suche Dateien", model: "haiku", finished: false }));
    const r = scanLive({ transcriptsDir: root, vault, now: NOW });
    expect(r.sessions).toHaveLength(1);
    expect(r.sessions[0].subs).toHaveLength(1);
    expect(r.sessions[0].subs[0]).toMatchObject({ type: "kayy-scout", description: "Suche Dateien", status: "arbeitet" });
  });
  it("liest Titel auch aus Inhalts-Blöcken und den Sessionnamen aus custom-title", () => {
    const blocks = line({ type: "user", sessionId: "s1", timestamp: iso(20), isSidechain: false, message: { role: "user", content: [{ type: "text", text: "<system-reminder>x</system-reminder>" }, { type: "text", text: "Geh das Board durch" }] } });
    put("proj/s1.jsonl", [line({ type: "custom-title", customTitle: "Nexus Aussehen", sessionId: "s1" }), blocks, asst(5, [])], 5);
    const s = scanLive({ transcriptsDir: root, vault, now: NOW }).sessions[0];
    expect(s.title).toBe("Geh das Board durch");
    expect(s.name).toBe("Nexus Aussehen");
  });
  it("fällt nach einer Kompaktierung auf last-prompt zurück", () => {
    put("proj/s1.jsonl", [line({ type: "last-prompt", lastPrompt: "zeig mal das dashboard", sessionId: "s1" }), asst(5, [])], 5);
    const s = scanLive({ transcriptsDir: root, vault, now: NOW }).sessions[0];
    expect(s.title).toBe("zeig mal das dashboard");
    expect(s.name).toBe("");
  });
  it("survives broken lines and an empty folder", () => {
    put("p/x.jsonl", ["{{kaputt", human(10, "ok"), asst(5, [])], 5);
    expect(scanLive({ transcriptsDir: root, vault, now: NOW }).sessions).toHaveLength(1);
    expect(scanLive({ transcriptsDir: path.join(root, "nix"), vault, now: NOW }).sessions).toEqual([]);
  });
});

describe("scanLive: 15-Minuten-Fenster für Nachleuchten", () => {
  it("keeps touches of the last 15 minutes and drops older ones", () => {
    put("p/t.jsonl", [human(900, "alt"), asst(600, [{ name: "Read", input: { file_path: path.join(vault, "Alt", "A.md") } }]), asst(100, [{ name: "Edit", input: { file_path: path.join(vault, "Neu", "B.md") } }]), asst(1000, [{ name: "Read", input: { file_path: path.join(vault, "Zu", "Alt.md") } }])], 100);
    const r = scanLive({ transcriptsDir: root, vault, now: NOW });
    expect(r.touches.map((t) => t.path)).toEqual(["Neu/B.md", "Alt/A.md"]);
  });
  it("builds a 15 min profile (30 buckets of 30 s) and reports full coverage for small files", () => {
    put("p/u.jsonl", [human(500, "profil"), asst(400, []), asst(10, []), asst(5, [])], 5);
    const s = scanLive({ transcriptsDir: root, vault, now: NOW }).sessions[0];
    expect(s.profile).toHaveLength(30);
    expect(s.profile[29]).toBe(2);
    expect(s.profile[29 - Math.floor(400 / 30)]).toBe(1);
    expect(s.profileSpan).toBe(900);
  });
  it("marks the profile as only partly covered when the transcript tail was cut", () => {
    const filler = Array.from({ length: 4000 }, (_, i) => asst(300 - i * 0.05, [{ name: "Bash", input: { command: "x".repeat(60) } }]));
    put("p/v.jsonl", [human(900, "gross"), ...filler], 1);
    const s = scanLive({ transcriptsDir: root, vault, now: NOW }).sessions[0];
    expect(s.profileSpan).toBeLessThan(900);
  });
});

describe("maskSecrets", () => {
  const cases: [string, string][] = [
    ["curl -H 'Authorization: Bearer abcdef1234567890XYZ' https://x", "Authorization: ***"],
    ["curl -H Authorization:Basic dXNlcjpwYXNz https://x", "Authorization:***"],
    ["gh api -H \"X-Api-Key: k_12345678\" /user", "X-Api-Key: ***"],
    ["export ANTHROPIC_API_KEY=sk-ant-api03-AbCdEf123456_xyz && run", "ANTHROPIC_API_KEY=***"],
    ["echo sk-proj-abcdefghijkl1234", "sk-***"],
    ["git push https://ghp_abcdefghijklmnop1234567890@github.com/a/b", "ghp_***"],
    ["gh auth login --with-token ghp_abcdefghijklmnop1234567890", "--with-token ***"],
    ["tool --token abc123 --verbose", "--token ***"],
    ["tool --password=hunter2 --x", "--password ***"],
    ["tool --api-key \"mit Leerzeichen drin\" --x", "--api-key ***"],
    ["mysql password=geheim123 db", "password=***"],
    ["set DB_PASSWORD='ein langes Passwort' && x", "DB_PASSWORD=***"],
    ["curl https://user:pw123@host.example/x", "://***@"],
    ["az login --service-principal --client-secret s3cr3t", "--client-secret ***"],
    ["aws s3 ls AKIAABCDEFGHIJKLMNOP", "AKIA***"],
    ["curl -H 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc'", "Bearer ***"],
  ];
  it.each(cases)("schwärzt %s", (input, expected) => {
    const out = maskSecrets(input);
    expect(out).toContain(expected);
    for (const leak of ["abcdef1234567890XYZ", "dXNlcjpwYXNz", "k_12345678", "AbCdEf123456", "abcdefghijkl1234", "abcdefghijklmnop1234567890", "abc123", "hunter2", "mit Leerzeichen", "geheim123", "ein langes Passwort", "pw123", "s3cr3t", "ABCDEFGHIJKLMNOP", "eyJhbGciOiJIUzI1NiJ9"]) expect(out).not.toContain(leak);
  });
  it("lässt harmlose Befehle unverändert", () => {
    for (const t of ["npm test", "git status --short", "rg 'token count' src", "ls -la C:/ai", "node scripts/dev.mjs --port 5180"]) expect(maskSecrets(t)).toBe(t);
  });
});

describe("scanLive schwärzt Befehle, bevor sie ins UI gehen", () => {
  it("maskiert command-Text in Events (Session und Subagent), Pfade bleiben", () => {
    const cmd = "curl -H 'Authorization: Bearer abcdef1234567890XYZ' https://api.example/x && export GH=ghp_abcdefghijklmnop1234567890";
    put("proj/s9.jsonl", [human(30, "Ping"), asst(5, [{ name: "Bash", input: { command: cmd } }, { name: "Read", input: { file_path: path.join(vault, "Projekte", "A.md") } }])], 3);
    const s = scanLive({ transcriptsDir: root, vault, now: NOW }).sessions.find((x) => x.id === "s9")!;
    const bash = s.events.find((e) => e.tool === "Bash")!;
    expect(bash.target).toContain("Authorization: ***");
    expect(bash.target).not.toMatch(/abcdef1234567890XYZ|ghp_abcdefghijklmnop/);
    expect(s.events.find((e) => e.tool === "Read")!.target).toContain("Projekte");
  });
  it("schwärzt vor dem Kürzen: ein Token an der 90-Zeichen-Grenze bleibt nicht halb stehen", () => {
    const cmd = `${"x".repeat(80)} sk-abcdefghijklmnopqrstuvwxyz0123456789`;
    put("proj/s8.jsonl", [human(30, "Ping"), asst(5, [{ name: "Bash", input: { command: cmd } }])], 3);
    const t = scanLive({ transcriptsDir: root, vault, now: NOW }).sessions.find((x) => x.id === "s8")!.events[0].target;
    expect(t).toContain("sk-***");
    expect(t).not.toContain("sk-abc");
  });
});
