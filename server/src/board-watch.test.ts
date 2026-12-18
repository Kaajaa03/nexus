import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findStuck, BoardWatch, ACTIVE_RUN_STATUSES, type WatchIssue, type WatchRun } from "./board-watch.ts";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const MIN = 60_000;
const opts = { now: NOW, graceMs: 30 * MIN };

const issue = (o: Partial<WatchIssue>): WatchIssue => ({ id: o.id ?? "i1", identifier: "NEX-1", status: "in_progress", assigneeAgentId: "a1", updatedAt: "2026-12-03T10:00:00Z", ...o });
const run = (o: Partial<WatchRun>): WatchRun => ({ issueId: o.issueId ?? "i1", status: o.status ?? "running", ...o });

describe("findStuck (reine Schwellen-Logik)", () => {
  it("meldet zugewiesene in_progress-Aufgaben ohne aktiven Lauf, mit Identifikator", () => {
    const s = findStuck([issue({ id: "a" })], [], opts);
    expect(s).toEqual([{ issueId: "a", identifier: "NEX-1", agentId: "a1", staleMs: 2 * 60 * MIN }]);
  });
  it("übersieht frische, abgeschlossene, nicht zugewiesene Aufgaben und Aufgaben mit aktivem Lauf", () => {
    const s = findStuck([
      issue({ id: "frisch", updatedAt: "2026-12-03T11:50:00Z" }), // 10 min — unter der Schonfrist
      issue({ id: "fertig", status: "done" }),
      issue({ id: "ohne-agent", assigneeAgentId: null }),
      issue({ id: "geplant", updatedAt: "2026-12-03T08:00:00Z" }),
    ], [run({ issueId: "geplant", status: "queued" })], opts);
    expect(s).toEqual([]);
  });
  it("zählt geplante Retries (scheduled_retry) als in Arbeit", () => {
    expect(ACTIVE_RUN_STATUSES).toContain("scheduled_retry");
    const s = findStuck([issue({ id: "retry" })], [run({ issueId: "retry", status: "scheduled_retry" })], opts);
    expect(s).toEqual([]);
  });
  it("läuft in Prüfung oder blockiert sind nicht betroffen", () => {
    const s = findStuck([issue({ id: "rev", status: "in_review" }), issue({ id: "blk", status: "blocked" })], [], opts);
    expect(s).toEqual([]);
  });
  it("ohne bewertbaren Zeitstempel nichts erfinden", () => {
    expect(findStuck([issue({ id: "ohne", updatedAt: null }), issue({ id: "müll", updatedAt: "kein Datum" })], [], opts)).toEqual([]);
  });
  it("sortiert nach Staleness, älteste zuerst", () => {
    const s = findStuck([
      issue({ id: "weniger", updatedAt: "2026-12-03T11:00:00Z" }),
      issue({ id: "mehr", updatedAt: "2026-12-03T09:00:00Z" }),
    ], [], opts);
    expect(s.map((x) => x.issueId)).toEqual(["mehr", "weniger"]);
  });
});

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "board-watch-"));

const deps = (dir: string, o: { issues?: WatchIssue[] | null; runs?: WatchRun[]; retryOk?: boolean; retryState?: string; retryError?: string; audit?: (e: unknown) => void } = {}) => ({
  fetchBoard: async () => (o.issues === null ? null : o.issues === undefined ? { issues: [issue({ id: "a", updatedAt: "2026-12-03T10:00:00Z" })], runs: o.runs ?? [] } : { issues: o.issues!, runs: o.runs ?? [] }),
  retry: async () => (o.retryOk === false ? { ok: false, state: o.retryState, error: o.retryError ?? "Fehler 409" } : { ok: true, state: "working" }),
  dir,
  opts: { graceMs: 30 * MIN, cooldownMs: 60 * MIN },
  audit: o.audit,
});

describe("BoardWatch (Engine)", () => {
  it("beobachtet ohne Freigabe: Befund im Protokoll, kein Anstoß", async () => {
    const dir = tmpDir();
    const w = new BoardWatch(deps(dir));
    const r = await w.tick(NOW);
    expect(r.mode).toBe("observe");
    expect(r.stuck).toHaveLength(1);
    expect(r.nudged).toEqual([]);
    const log = fs.readFileSync(path.join(dir, "log.jsonl"), "utf8");
    expect(log).toContain("befund");
    expect(log).not.toContain("anstoss");
  });
  it("stößt nach Freigabe an und landet im Audit", async () => {
    const dir = tmpDir();
    const audit: unknown[] = [];
    const w = new BoardWatch(deps(dir, { audit: (e) => audit.push(e) }));
    w.approve("always", "test");
    const r = await w.tick(NOW);
    expect(r.nudged).toEqual(["a"]);
    expect(audit).toHaveLength(2); // Freigabe + Anstoß
    const log = fs.readFileSync(path.join(dir, "log.jsonl"), "utf8");
    expect(log).toContain("Automatisch angestoßen");
  });
  it("„once“ stößt genau einen Durchgang an, dann wieder observe", async () => {
    const dir = tmpDir();
    const w = new BoardWatch(deps(dir));
    w.approve("once", "test");
    const r = await w.tick(NOW);
    expect(r.nudged).toEqual(["a"]);
    expect(w.mode()).toBe("observe");
  });
  it("respektiert die Abklingzeit: kein zweiter Anstoß im selben Fenster", async () => {
    const dir = tmpDir();
    const w = new BoardWatch(deps(dir, { retryOk: true }));
    w.approve("always", "test");
    await w.tick(NOW);
    const r = await w.tick(NOW + 5 * MIN);
    expect(r.nudged).toEqual([]);
  });
  it("wartet der Agent auf eine Antwort, kein Dauer-Loop: lange Abklingzeit, Typ wartet-auf-nutzer", async () => {
    const dir = tmpDir();
    const w = new BoardWatch(deps(dir, { retryOk: false, retryState: "waiting_for_user" }));
    w.approve("always", "test");
    const r = await w.tick(NOW);
    expect(r.nudged).toEqual([]);
    expect(r.waiting).toEqual(["a"]);
    const log = fs.readFileSync(path.join(dir, "log.jsonl"), "utf8");
    expect(log).toContain("wartet-auf-nutzer");
    const r2 = await w.tick(NOW + 5 * MIN);
    expect(r2.nudged).toEqual([]);
    expect(r2.waiting).toEqual([]);
  });
  it("fehlgeschlagener Anstoß landet als Fehler im Protokoll", async () => {
    const dir = tmpDir();
    const w = new BoardWatch(deps(dir, { retryOk: false, retryError: "Fehler 500" }));
    w.approve("always", "test");
    const r = await w.tick(NOW);
    expect(r.failed).toEqual(["a"]);
    const log = fs.readFileSync(path.join(dir, "log.jsonl"), "utf8");
    expect(log).toContain("Anstoß fehlgeschlagen: Fehler 500");
  });
  it("ohne Verbindung: Tick übersprungen, Zustand unverändert", async () => {
    const dir = tmpDir();
    const w = new BoardWatch(deps(dir, { issues: null }));
    const r = await w.tick(NOW);
    expect(r.connected).toBe(false);
    expect(r.stuck).toEqual([]);
  });
  it("Freigabe und Widerruf überleben Neustart", () => {
    const dir = tmpDir();
    const a = new BoardWatch(deps(dir));
    a.approve("always", "test");
    const b = new BoardWatch(deps(dir));
    expect(b.mode()).toBe("auto");
    b.revoke("test");
    const c = new BoardWatch(deps(dir));
    expect(c.mode()).toBe("observe");
  });
  it("status() rechnet Befunde altersaktuell ab jetzt", async () => {
    const dir = tmpDir();
    const w = new BoardWatch(deps(dir, { issues: [issue({ id: "a", updatedAt: new Date(NOW - 2 * 60 * MIN).toISOString() })] }));
    await w.tick(NOW - 10 * MIN);
    const st = w.status();
    expect(st.mode).toBe("observe");
    expect(st.stuck).toHaveLength(1);
    expect(st.stuck[0].issueId).toBe("a");
  });
});
