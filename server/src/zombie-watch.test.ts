import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findZombies, ZombieWatch, type LiveRun } from "./zombie-watch.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");
const MIN = 60_000;
const opts = { now: NOW, silenceMs: 30 * MIN, minAgeMs: 5 * MIN };

const run = (o: Partial<LiveRun>): LiveRun => ({ id: o.id ?? "r1", status: "running", startedAt: "2026-12-02T10:00:00Z", lastOutputAt: "2026-12-02T11:00:00Z", agentName: "Coder", ...o });

describe("findZombies (reine Schwellen-Logik)", () => {
  it("meldet running-Läufe über der Stille-Schwelle, mit Lauf- und Agent-Kontext", () => {
    const zs = findZombies([run({ id: "a", lastOutputAt: "2026-12-02T11:00:00Z" })], opts);
    expect(zs).toEqual([{ runId: "a", agentId: null, agentName: "Coder", issueId: null, silenceMs: 60 * MIN, ageMs: 2 * 60 * MIN }]);
  });
  it("übersieht frische, leise und beendete Läufe", () => {
    const zs = findZombies([
      run({ id: "frisch", lastOutputAt: "2026-12-02T11:58:00Z" }), // 2 min still
      run({ id: "stille-29", lastOutputAt: "2026-12-02T11:31:00Z" }), // 29 min — unter der Schwelle
      run({ id: "fertig", status: "finished", lastOutputAt: "2026-12-01T11:00:00Z" }),
      run({ id: "queued", status: "queued", lastOutputAt: "2026-12-01T11:00:00Z" }),
    ], opts);
    expect(zs).toEqual([]);
  });
  it("respektiert die Schonfrist: ganz frisch gestartete Läufe werden nicht gestoppt", () => {
    const zs = findZombies([run({ id: "neu", startedAt: "2026-12-02T11:57:00Z", lastOutputAt: "2026-12-02T11:57:00Z" })], opts);
    expect(zs).toEqual([]);
  });
  it("ohne bewertbaren Aktivitätszeiger nichts erfinden", () => {
    expect(findZombies([run({ id: "ohne", lastOutputAt: null }), run({ id: "müll", lastOutputAt: "kein Datum" })], opts)).toEqual([]);
  });
  it("respektiert den Snooze des Paperclip-Watchdogs", () => {
    const zs = findZombies([run({ id: "gesnoozt", outputSilence: { snoozedUntil: "2026-12-02T13:00:00Z" } })], opts);
    expect(zs).toEqual([]);
  });
  it("sortiert nach Stille-Dauer, längste zuerst", () => {
    const zs = findZombies([
      run({ id: "weniger", lastOutputAt: "2026-12-02T11:00:00Z" }),
      run({ id: "mehr", lastOutputAt: "2026-12-02T10:00:00Z" }),
    ], opts);
    expect(zs.map((z) => z.runId)).toEqual(["mehr", "weniger"]);
  });
});

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "zombie-watch-"));

const deps = (dir: string, o: { runs?: LiveRun[] | null; cancelOk?: boolean; cancelError?: string; audit?: (e: unknown) => void } = {}) => ({
  fetchRuns: async () => (o.runs === undefined ? [run({ id: "a", lastOutputAt: "2026-12-02T10:00:00Z" })] : o.runs),
  cancel: async (id: string) => (o.cancelOk === false ? { ok: false, error: o.cancelError ?? "Lauf ist bereits cancelled" } : { ok: true }),
  dir,
  opts,
  audit: o.audit,
});

describe("ZombieWatch (Engine)", () => {
  it("beobachtet ohne Freigabe: Befund im Protokoll, kein Stopp", async () => {
    const dir = tmpDir();
    const w = new ZombieWatch(deps(dir));
    const r = await w.tick(NOW);
    expect(r).toMatchObject({ mode: "observe", connected: true, stopped: [], failed: [] });
    expect(r.zombies.map((z) => z.runId)).toEqual(["a"]);
    const log = fs.readFileSync(path.join(dir, "log.jsonl"), "utf8");
    expect(log).toContain('"type":"befund"');
    expect(log).toContain("120 min ohne Ausgabe");
    expect(log).not.toContain('"type":"stopp"');
    expect(fs.readFileSync(path.join(dir, "state.json"), "utf8")).toBe('{"mode":"observe"}');
  });

  it("Freigabe „once“: stoppt genau den aktuellen Durchgang und fällt zurück auf observe", async () => {
    const dir = tmpDir();
    const stops: string[] = [];
    const d = deps(dir);
    d.cancel = async (id: string) => { stops.push(id); return { ok: true }; };
    const w = new ZombieWatch(d);
    w.approve("once", "user");
    expect(w.mode()).toBe("once");
    const r = await w.tick(NOW);
    expect(r.stopped).toEqual(["a"]);
    expect(r.failed).toEqual([]);
    expect(w.mode()).toBe("observe");
    expect(fs.readFileSync(path.join(dir, "log.jsonl"), "utf8")).toContain('"type":"stopp"');
    // zweiter Durchgang: weiter beobachten, kein Stopp mehr
    const r2 = await w.tick(NOW + MIN);
    expect(r2.stopped).toEqual([]);
  });

  it("Freigabe „always“: stoppt dauerhaft und meldet fehlgeschlagene Stopps", async () => {
    const dir = tmpDir();
    const w = new ZombieWatch(deps(dir, { cancelOk: false, cancelError: "Lauf ist bereits cancelled" }));
    w.approve("always", "user");
    expect(w.mode()).toBe("auto");
    const r = await w.tick(NOW);
    expect(r.stopped).toEqual([]);
    expect(r.failed).toEqual(["a"]);
    expect(fs.readFileSync(path.join(dir, "log.jsonl"), "utf8")).toContain('"type":"stopp-fehler"');
    // Zustand überlebt einen Neustart
    const w2 = new ZombieWatch(deps(dir));
    expect(w2.mode()).toBe("auto");
  });

  it("Paperclip nicht erreichbar: Tick übersprungen, kein Befund erfunden", async () => {
    const dir = tmpDir();
    const w = new ZombieWatch(deps(dir, { runs: null }));
    const r = await w.tick(NOW);
    expect(r).toMatchObject({ mode: "observe", connected: false, zombies: [], stopped: [], failed: [] });
  });

  it("schreibende Stopps landen im Audit", async () => {
    const dir = tmpDir();
    const audit: unknown[] = [];
    const w = new ZombieWatch({ ...deps(dir), audit: (e) => audit.push(e) });
    w.approve("always", "user");
    await w.tick(NOW);
    expect(audit).toEqual([
      { kind: "freigabe", what: "Zombie-Wächter: Auto-Stopp freigegeben (dauerhaft)", approved: true, detail: "user" },
      { kind: "lauf", what: "Zombie-Lauf automatisch gestoppt (Zombie-Wächter)", target: "a", approved: true, detail: "Coder — 120 min ohne Ausgabe" },
    ]);
  });
});
