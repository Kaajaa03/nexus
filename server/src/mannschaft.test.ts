import { describe, it, expect } from "vitest";
import { barFrac, fmtAlter, fmtDauer, lastColor, localRows, localWay, orderText, pcRows, pcWay, shortProject, type CrewReport } from "../../web/src/app/mannschaft.ts";
import type { PcOverview } from "../../web/src/app/pc.ts";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const agent = (p: Record<string, unknown>) => ({ name: "a", defined: true, description: "d", model: "sonnet", tools: [], uses: 0, lastTs: null, medianDurationMs: null, outTokens: 0, inTokens: 0, models: [], runs: [], now: [], opusUses: 0, hint: null, ...p });
const crew = (agents: unknown[]) => ({ generatedAt: NOW, windowDays: 30, dir: { path: "x", exists: true, note: null }, agents, totals: { defined: 0, uses: 0, running: 0 }, hints: [] }) as unknown as CrewReport;

describe("Mannschaft: Formate", () => {
  it("fmtAlter/fmtDauer", () => {
    expect(fmtAlter(30)).toBe("30 s"); expect(fmtAlter(600)).toBe("10 min"); expect(fmtAlter(7200)).toBe("2 h"); expect(fmtAlter(3 * 86400)).toBe("3 d");
    expect(fmtDauer(null)).toBe("–"); expect(fmtDauer(45_000)).toBe("45 s"); expect(fmtDauer(600_000)).toBe("10 min"); expect(fmtDauer(5_400_000)).toBe("1,5 h");
  });
  it("shortProject, barFrac, orderText", () => {
    expect(shortProject("C--ai-nexus")).toBe("ai-nexus");
    expect(barFrac(5, 10)).toBe(0.5); expect(barFrac(1, 0)).toBe(0);
    expect(orderText("kayy-scout", "  Suche\n  nach X ")).toBe("Nutze den Agent kayy-scout: Suche nach X");
  });
  it("lastColor: alt = Text2, frisch = Nachleuchten, ohne Zeit = Text2", () => {
    expect(lastColor(null, "#9AAAC0", "#E8F4FF")).toBe("#9AAAC0");
    expect(lastColor(3600, "#9AAAC0", "#E8F4FF")).toBe("#9AAAC0");
    expect(lastColor(0, "#9AAAC0", "#E8F4FF")).toBe("#E8F4FF");
  });
});

describe("Mannschaft: Zeilen", () => {
  it("lokale Zeilen: laufend = arbeitet, Werkstoff aus Definition oder tatsächlichem Modell, Regel-Flag", () => {
    const rows = localRows(crew([
      agent({ name: "kayy-coder", uses: 3, now: [{ id: "1" }], hint: { agent: "kayy-coder", count: 1, evidence: "e", last: 1 } }),
      agent({ name: "Explore", defined: false, model: null, models: [{ model: "Haiku", uses: 2 }], uses: 2 }),
    ]));
    expect(rows.map((r) => [r.pos, r.name, r.status, r.model, r.hint])).toEqual([["1", "kayy-coder", "arbeitet", "sonnet", true], ["2", "Explore", "bereit", "haiku", false]]);
    expect(rows[1].role).toMatch(/ohne Definitionsdatei/);
    expect(localRows(null)).toEqual([]);
  });
  const ov = {
    status: { connected: true },
    agents: [
      { id: "ceo", name: "CEO", role: "ceo", title: "Leitung", status: "paused", reportsTo: null, model: "opus", lastHeartbeatAt: "2026-11-29T11:00:00Z" },
      { id: "r", name: "Researcher", role: "researcher", title: null, status: "running", reportsTo: "ceo", model: "haiku", lastHeartbeatAt: null },
    ],
    runs: [
      { id: "r1", agentId: "r", status: "succeeded", startedAt: "2026-11-29T10:00:00Z", issueId: "i1", model: "claude-haiku-5-5", error: null },
      { id: "r2", agentId: "r", status: "failed", startedAt: "2026-09-01T10:00:00Z", issueId: null, model: null, error: "boom" },
    ],
    issues: [
      { id: "i1", identifier: "NEX-1", title: "Smoke", status: "done", assigneeAgentId: "r", createdAt: "2026-11-29T09:00:00Z" },
      { id: "i2", identifier: "NEX-2", title: "Offen", status: "todo", assigneeAgentId: "r", createdAt: "2026-11-29T11:30:00Z" },
    ],
  } as unknown as PcOverview;
  it("Paperclip-Zeilen als Baum (P1, P1.1), Einsätze nur 30 Tage, Status deutsch", () => {
    const rows = pcRows(ov, NOW);
    expect(rows.map((r) => [r.pos, r.depth, r.status, r.uses])).toEqual([["P1", 0, "pausiert", 0], ["P1.1", 1, "arbeitet", 1]]);
    expect(rows[0].lastTs).toBe(Date.parse("2026-11-29T11:00:00Z"));
    expect(rows[1].lastTs).toBeNull();
    expect(pcRows({ status: { connected: false } }, NOW)).toEqual([]);
  });
  it("Laufwege: lokal aus Einsätzen, Paperclip aus Läufen und Aufgaben ohne Lauf, neueste zuerst", () => {
    const w = pcWay("r", ov, (i) => Date.parse(i.createdAt ?? ""));
    expect(w.map((x) => x.title)).toEqual(["NEX-2 Offen", "NEX-1 Smoke", "Lauf ohne Aufgabe"]);
    expect(w[2].sub).toMatch(/fehlgeschlagen/);
    const l = localWay(agent({ runs: [{ id: "x", ts: NOW, durationMs: 90_000, description: "", model: "Sonnet", session: "abcdef123456", project: "C--ai-x", outTokens: 1 }] }) as never);
    expect(l[0]).toMatchObject({ title: "(ohne Auftragstext)", sub: "Sonnet · 2 min · ai-x · abcdef12" });
  });
});
