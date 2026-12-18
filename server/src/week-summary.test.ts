import { describe, it, expect } from "vitest";
import { weekStart, weekSummary } from "./week-summary.ts";

// Mittwoch 2026-12-09 12:00 lokal; Woche beginnt Montag 2026-12-07 00:00
const now = new Date(2026, 11, 9, 12).getTime();
const mon = new Date(2026, 11, 7).getTime();
const H = 3600000, D = 24 * H;

describe("weekStart", () => {
  it("Montag 00:00 lokal, Sonntag gehört zur alten Woche", () => {
    expect(weekStart(now)).toBe(mon);
    expect(weekStart(new Date(2026, 11, 13, 23).getTime())).toBe(mon);
    expect(weekStart(mon)).toBe(mon);
  });
});

describe("weekSummary", () => {
  const tasks = [
    { status: "erledigt", created: mon - 3 * D, updated: mon + H },
    { status: "erledigt", created: mon - 9 * D, updated: mon - 6 * D },
    { status: "offen", created: mon + 2 * H, due: "2026-12-08" },
    { status: "in Arbeit", created: mon - 8 * D, due: "2026-12-09" },
    { status: "erledigt", created: mon - 20 * D, updated: mon - 20 * D, due: "2026-01-01" },
    { status: "offen", created: mon - 5 * D, work: { finished: mon + 5 * H, stats: { costUsd: 0.014 }, attempts: [{ started: mon + 4 * H, finished: mon + 5 * H, state: "fertig" }, { started: mon + H, finished: mon + 2 * H, state: "fehler" }, { started: now - H, state: "läuft" }] } },
    { status: "erledigt", created: mon - 7 * D, updated: mon - 6 * D, work: { finished: mon - 6 * D, stats: { costUsd: 0.5 }, attempts: [{ started: mon - 6 * D, finished: mon - 6 * D + H, state: "fertig" }] } },
  ];
  const notes = [{ path: "A.md", mtime: mon + H }, { path: "A.md", mtime: mon + 2 * H }, { path: "B.md", mtime: mon - 6 * D }, { path: "C.md", mtime: mon - 30 * D }];

  it("zählt aktuelle Woche", () => {
    const w = weekSummary(tasks, notes, now);
    expect(w).toMatchObject({ done: 1, created: 1, runsOk: 1, runsFail: 1, notes: 1, overdue: 1, since: mon });
    expect(w.costUsd).toBeCloseTo(0.014);
  });
  it("Vorwoche bis zur gleichen Wochenstunde", () => {
    const w = weekSummary(tasks, notes, now);
    expect(w.prev).toMatchObject({ done: 2, created: 2, runsOk: 1, runsFail: 0, notes: 1 });
    expect(w.prev.costUsd).toBeCloseTo(0.5);
  });
  it("leer", () => {
    expect(weekSummary([], [], now)).toMatchObject({ done: 0, created: 0, runsOk: 0, runsFail: 0, costUsd: 0, notes: 0, overdue: 0 });
  });
});

describe("weekSummary · doneAt", () => {
  it("zählt nach Erledigt-Zeitpunkt, nicht nach späterem Kommentar", () => {
    const t = [{ status: "erledigt", created: mon - 20 * D, doneAt: mon - 10 * D, updated: mon + H }];
    expect(weekSummary(t, [], now).done).toBe(0);
  });
});
