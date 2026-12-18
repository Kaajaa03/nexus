import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildFeed, parseSession, scanSessions } from "./verlauf-feed.ts";

const now = Date.UTC(2026, 11, 5, 12);
const H = 3600000, D = 24 * H;
const line = (o: object) => JSON.stringify(o);

describe("buildFeed", () => {
  const audit = [{ t: now - H, kind: "aufgabe" as const, what: "Agent gestartet", target: "abc123" }, { t: now - 10 * D, kind: "lauf" as const, what: "alt" }];
  const notes = [{ path: "A.md", title: "A", mtime: now - 3 * H }, { path: "A.md", title: "A", mtime: now - 2 * H }, { path: "B.md", title: "B", mtime: now - 9 * D }];
  const sessions = [{ id: "s1", project: "proj", start: now - 5 * H, prompt: "x".repeat(300), prompts: 3 }, { id: "s0", project: "p", start: now - 20 * D, prompt: "alt", prompts: 1 }];

  it("mischt, dedupliziert Notizen, begrenzt Zeitraum, sortiert absteigend", () => {
    const f = buildFeed({ audit, notes, sessions, now, days: 7 });
    expect(f.map((e) => e.kind)).toEqual(["aufgabe", "vault", "sitzung"]);
    const v = f[1];
    expect(v).toMatchObject({ what: "Notiz geändert: A", target: "A.md", derived: true, t: now - 2 * H });
    expect(f[2].what.length).toBe(120);
    expect(f[2].detail).toBe("proj · 3 Prompts");
    expect(f[0].derived).toBeUndefined();
  });
  it("größerer Zeitraum nimmt ältere Einträge mit", () => {
    expect(buildFeed({ audit, notes, sessions, now, days: 30 })).toHaveLength(6);
  });
  it("Limit 1000", () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({ path: `n${i}.md`, title: "n", mtime: now - i }));
    expect(buildFeed({ audit: [], notes: many, sessions: [], now, days: 7 })).toHaveLength(1000);
  });
});

describe("parseSession / scanSessions", () => {
  const user = (text: unknown, ts: string, extra = {}) => line({ type: "user", timestamp: ts, message: { role: "user", content: text }, ...extra });
  it("erster Prompt, Anzahl, keine Tool-Ergebnisse, Secrets maskiert", () => {
    const txt = [
      user([{ type: "tool_result", content: "GEHEIM" }], "2026-12-05T10:00:00Z"),
      user("Nutze token=abc123456789 bitte", "2026-12-05T10:01:00Z"),
      user("zweiter", "2026-12-05T10:02:00Z"),
      user("sub", "2026-12-05T10:03:00Z", { isSidechain: true }),
    ].join("\n");
    const s = parseSession(txt, "id", "proj")!;
    expect(s.prompts).toBe(2);
    expect(s.start).toBe(Date.parse("2026-12-05T10:01:00Z"));
    expect(s.prompt).not.toContain("abc123456789");
    expect(s.prompt).not.toContain("GEHEIM");
  });
  it("leer → null; scan findet Hauptdateien, ignoriert subagents", () => {
    expect(parseSession("", "i", "p")).toBeNull();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vf-"));
    fs.mkdirSync(path.join(dir, "projX", "sess", "subagents"), { recursive: true });
    fs.writeFileSync(path.join(dir, "projX", "sess.jsonl"), user("Hallo Welt", new Date().toISOString()));
    fs.writeFileSync(path.join(dir, "projX", "sess", "subagents", "a.jsonl"), user("Sub", new Date().toISOString()));
    const r = scanSessions({ transcriptsDir: dir, since: Date.now() - D, ttlMs: 0 });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: "sess", project: "projX", prompt: "Hallo Welt", prompts: 1 });
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
