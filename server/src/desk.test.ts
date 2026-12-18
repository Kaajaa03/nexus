import { describe, it, expect } from "vitest";
import { actionLabel, deskRows } from "../../web/src/app/desk.ts";
import { vmRuns } from "../../web/src/app/vm-runs.ts";
import type { Approval, AttentionItem } from "../../web/src/app/types.ts";

const ap = (id: string, createdAt: number | null = 1): Approval => ({ id, source: "run", title: `F ${id}`, detail: "", createdAt, actions: [], ref: id });
const at = (id: string, kind: AttentionItem["kind"], when?: number): AttentionItem => ({ id, kind, title: `T ${id}`, meta: "m", at: when, action: { type: "url", url: "https://x" } });

describe("deskRows", () => {
  it("ordnet Freigabe > Fehler > Aufgabe, je Gruppe neueste zuerst, ohne Zeit hinten", () => {
    const { rows } = deskRows([ap("a1", 5), ap("a2", 9)], [at("t1", "Aufgabe", 3), at("e1", "Fehler", 1), at("e2", "Fehler", 7), at("t0", "Aufgabe")], []);
    expect(rows.map((r) => r.id)).toEqual(["a2", "a1", "e2", "e1", "t1", "t0"]);
    expect(rows.map((r) => r.kind)).toEqual(["freigabe", "freigabe", "fehler", "fehler", "aufgabe", "aufgabe"]);
  });
  it("Attention-Freigaben werden ignoriert, die Approvals-Liste ist maßgeblich", () => {
    const { rows } = deskRows([ap("a1")], [at("x", "Freigabe", 1)], []);
    expect(rows.map((r) => r.id)).toEqual(["a1"]);
  });
  it("Quittierte Fehler/Aufgaben fallen weg und werden gezählt, Freigaben nie", () => {
    const { rows, ackedCount } = deskRows([ap("a1")], [at("e1", "Fehler", 1), at("t1", "Aufgabe", 1)], ["a1", "e1", "t1"]);
    expect(rows.map((r) => r.id)).toEqual(["a1"]);
    expect(ackedCount).toBe(2);
  });
  it("Freigabe-Zeile trägt die Approval, Attention-Zeile das Item", () => {
    const { rows } = deskRows([ap("a1")], [at("e1", "Fehler", 1)], []);
    expect(rows[0].approval?.id).toBe("a1");
    expect(rows[1].item?.id).toBe("e1");
  });
});

describe("actionLabel", () => {
  it("benennt die Hauptaktion je Typ", () => {
    expect(actionLabel({ type: "url", url: "u" })).toBe("Öffnen ↗");
    expect(actionLabel({ type: "run", id: "r" })).toBe("Anfrage öffnen");
    expect(actionLabel({ type: "note", path: "p" })).toBe("Notiz öffnen");
    expect(actionLabel({ type: "view", view: "aufgaben" })).toBe("Bereich öffnen");
    expect(actionLabel({ type: "view", view: "aufgaben", task: "t1" })).toBe("Aufgabe öffnen");
  });
});

describe("vmRuns", () => {
  const ov = {
    status: { connected: true },
    agents: [{ id: "g1", name: "Researcher" }],
    issues: [{ id: "i1", identifier: "NEX-61", title: "Quellen sammeln" }],
    runs: [
      { id: "r1", agentId: "g1", issueId: "i1", status: "running", startedAt: "2026-12-04T10:00:00Z", model: "haiku" },
      { id: "r2", agentId: "g9", issueId: null, status: "queued", startedAt: "2026-12-04T11:00:00Z", triggerDetail: "Zeitplan" },
      { id: "r3", agentId: "g1", issueId: "i1", status: "succeeded", startedAt: "2026-12-04T09:00:00Z" },
    ],
  };
  it("nimmt nur laufende/wartende Läufe, löst Agent und Issue auf, neueste zuerst", () => {
    const v = vmRuns(ov);
    expect(v.connected).toBe(true);
    expect(v.runs.map((r) => r.id)).toEqual(["r2", "r1"]);
    expect(v.runs[1]).toMatchObject({ agent: "Researcher", issue: "NEX-61 · Quellen sammeln", status: "running", model: "haiku", startedAt: Date.parse("2026-12-04T10:00:00Z") });
  });
  it("Fallbacks für unbekannten Agent und fehlendes Issue", () => {
    expect(vmRuns(ov).runs[0]).toMatchObject({ agent: "Agent ?", issue: "Zeitplan" });
    const v = vmRuns({ status: { connected: true }, runs: [{ id: "x", status: "running" }] });
    expect(v.runs[0]).toMatchObject({ agent: "Agent ?", issue: "ohne Issue", startedAt: null, model: null });
  });
  it("nicht verbunden oder Müll: keine Läufe, kein Absturz", () => {
    expect(vmRuns({ status: { connected: false } })).toEqual({ connected: false, runs: [] });
    expect(vmRuns(null)).toEqual({ connected: false, runs: [] });
    expect(vmRuns({ status: { connected: true }, runs: "kaputt" })).toEqual({ connected: true, runs: [] });
  });
});
