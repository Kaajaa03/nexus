import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { appendDailyLog, DailyLogSetting, registerDailyLog } from "./daily-log.ts";

let dir = "", vault = "";
const now = new Date(2026, 11, 6, 9, 5);
const file = () => path.join(vault, "Mensch", "Daily", "2026-12-06.md");
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-dl-"));
  vault = path.join(dir, "vault");
  fs.mkdirSync(vault);
});

describe("appendDailyLog", () => {
  it("legt neue Datei mit Frontmatter und Abschnitt an", () => {
    const r = appendDailyLog(vault, "Test", now);
    expect(r.ok).toBe(true);
    const t = fs.readFileSync(file(), "utf8");
    expect(t).toContain("type: daily\ncreated: 2026-12-06\nupdated: 2026-12-06\ntags: [daily]");
    expect(t).toContain("# 2026-12-06\n\n## Agent-Log\n- 09:05 – NEXUS: Test\n");
  });
  it("hängt fehlenden Abschnitt an", () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), "# Tag\n\nText\n");
    appendDailyLog(vault, "A", now);
    expect(fs.readFileSync(file(), "utf8")).toBe("# Tag\n\nText\n\n## Agent-Log\n- 09:05 – NEXUS: A\n");
  });
  it("fügt vor der nächsten Überschrift ein, nach vorhandenen Zeilen", () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), "## Agent-Log\n- alt\n\n## Notizen\nx\n");
    appendDailyLog(vault, "neu", now);
    expect(fs.readFileSync(file(), "utf8")).toBe("## Agent-Log\n- alt\n- 09:05 – NEXUS: neu\n\n## Notizen\nx\n");
  });
  it("behält CRLF", () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), "## Agent-Log\r\n- alt\r\n## Ende\r\n");
    appendDailyLog(vault, "neu", now);
    const t = fs.readFileSync(file(), "utf8");
    expect(t).toBe("## Agent-Log\r\n- alt\r\n- 09:05 – NEXUS: neu\r\n## Ende\r\n");
  });
  it("macht einzeilig, kürzt und maskiert Secrets", () => {
    appendDailyLog(vault, `a\nb token=abcdefghijklmnop sk-ABCDEFGHIJKL ${"x".repeat(300)}`, now);
    const l = fs.readFileSync(file(), "utf8").split("\n").find((x) => x.startsWith("- 09:05"))!;
    expect(l).not.toContain("abcdefghijklmnop");
    expect(l).not.toContain("ABCDEFGHIJKL");
    expect(l).toContain("a b token=***");
    expect(l.length).toBeLessThanOrEqual("- 09:05 – NEXUS: ".length + 200);
  });
  it("weist Pfad außerhalb des Vaults ab", () => {
    const outside = path.join(dir, "outside");
    fs.mkdirSync(outside);
    fs.mkdirSync(path.join(vault, "Mensch"));
    try { fs.symlinkSync(outside, path.join(vault, "Mensch", "Daily"), "junction"); } catch { return; }
    const r = appendDailyLog(vault, "x", now);
    expect(r.ok).toBe(false);
    expect(fs.readdirSync(outside)).toEqual([]);
  });
});

describe("Schalter /api/settings/daily-log", () => {
  const mk = (fallback = true, writable = true) => {
    const s = new DailyLogSetting(path.join(dir, "daily-log.json"), fallback, writable);
    const app = new Hono();
    registerDailyLog(app, s);
    return { s, app };
  };
  it("Standard, setzen und persistent", async () => {
    const { app } = mk();
    expect(await (await app.request("/api/settings/daily-log")).json()).toEqual({ on: true, writable: true });
    const r = await app.request("/api/settings/daily-log", { method: "POST", body: JSON.stringify({ on: false }), headers: { "content-type": "application/json" } });
    expect(await r.json()).toEqual({ on: false, writable: true });
    expect(mk().s.on).toBe(false);
  });
  it("env-Standard aus, ungültiger Body 400, log() respektiert Schalter/writable", async () => {
    const { s, app } = mk(false, false);
    expect(s.on).toBe(false);
    expect((await app.request("/api/settings/daily-log", { method: "POST", body: "{}" })).status).toBe(400);
    s.set(true); s.log(vault, "x");
    expect(fs.existsSync(path.join(vault, "Mensch"))).toBe(false);
  });
});
