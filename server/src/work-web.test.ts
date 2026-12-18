import { describe, it, expect } from "vitest";
import { crewNow, newlyFinished, parallelLabel, statsLine, toReview, workAttention, workBlock } from "../../web/src/app/work.ts";
import type { Task, TaskWork } from "../../web/src/app/types.ts";

const w = (state: TaskWork["state"], agent: string | null, queuePos?: number): TaskWork => ({ agent, cwd: "C:/x", why: { agent: "", cwd: "" }, state, queuePos, attempts: [] });
const t = (id: string, work?: TaskWork, status: Task["status"] = "in Arbeit"): Task => ({ id, title: id, status, created: 0, origin: { runId: "", source: "", quote: "" }, assignee: "Agent", work });

describe("crewNow", () => {
  it("gruppiert laufende und wartende Läufe je Agent, laufende zuerst, dann nach Platz", () => {
    const m = crewNow([t("a", w("wartet", "kayy-coder", 2)), t("b", w("läuft", "kayy-coder")), t("c", w("wartet", "kayy-coder", 1)), t("d", w("fertig", "kayy-tester")), t("e", w("läuft", null)), t("f", w("läuft", "kayy-scout"), "erledigt"), t("g")]);
    expect(m.get("kayy-coder")!.map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect(m.get("ohne Agent")!.map((x) => x.id)).toEqual(["e"]);
    expect(m.has("kayy-tester")).toBe(false);
    expect(m.has("kayy-scout")).toBe(false);
  });
  it("parallelLabel", () => { expect([parallelLabel(0), parallelLabel(2)]).toEqual(["∞", "2"]); });
});

describe("workBlock", () => {
  const o = (exe: boolean, loggedIn?: boolean | null) => ({ agents: [], folders: [], maxParallel: 2, running: 0, queued: 0, exe, permissionMode: "auto", loggedIn });
  it("nennt den Grund, warum lokale Agents nicht starten", () => {
    expect(workBlock(null)).toBeNull();
    expect(workBlock(o(false))).toBe("Claude CLI nicht gefunden");
    expect(workBlock(o(true, false))).toBe("Claude CLI nicht angemeldet");
    expect(workBlock(o(true, null))).toBeNull();
    expect(workBlock(o(true, true))).toBeNull();
  });
});

describe("workAttention / toReview", () => {
  const fin = (state: TaskWork["state"], extra: Partial<TaskWork> = {}): TaskWork => ({ ...w(state, "kayy-coder"), cwd: "C:/ai/nexus", finished: 5, ...extra });
  it("fertige Läufe → Prüfen, Fehler → Fehler; erledigte, laufende und ohne Lauf nicht", () => {
    const items = workAttention([t("a", fin("fertig")), t("b", fin("fehler", { error: "Claude CLI ist nicht angemeldet." })), t("c", fin("fertig"), "erledigt"), t("d", fin("läuft")), t("e")]);
    expect(items).toEqual([
      { id: "w-a-5", kind: "Aufgabe", title: "Prüfen: a", meta: "kayy-coder in nexus fertig · Ergebnis ansehen", at: 5, action: { type: "view", view: "aufgaben", task: "a" } },
      { id: "w-b-5", kind: "Fehler", title: "Agent-Lauf fehlgeschlagen: b", meta: "kayy-coder in nexus · Claude CLI ist nicht angemeldet.", at: 5, action: { type: "view", view: "aufgaben", task: "b" } },
    ]);
    expect(toReview([t("a", fin("fertig")), t("b", fin("fehler")), t("c", fin("fertig"), "erledigt")])).toBe(1);
  });
  it("neuer Lauf bekommt neue ID (alte Quittung blendet ihn nicht aus)", () => {
    expect(workAttention([t("a", fin("fertig", { finished: 9 }))])[0].id).toBe("w-a-9");
  });
});

describe("statsLine", () => {
  it("nur vorhandene Werte, deutsch formatiert", () => {
    expect(statsLine(undefined)).toBe("");
    expect(statsLine({ turns: 12, ms: 185000, costUsd: 0.4219 })).toBe("12 Schritte · 3 min · ≈ 0,42 $");
    expect(statsLine({ turns: 1, ms: 300 })).toBe("1 Schritt · 1 s");
    expect(statsLine({ costUsd: 0 })).toBe("≈ 0,00 $");
  });
});

describe("newlyFinished", () => {
  const it1 = (id: string) => ({ id, kind: "Aufgabe" as const, title: id, meta: "", action: { type: "view" as const, view: "aufgaben" as const } });
  it("erstes Laden meldet nichts, danach nur neue IDs", () => {
    expect(newlyFinished(null, [it1("a")])).toEqual([]);
    expect(newlyFinished(new Set(["a"]), [it1("a"), it1("b")]).map((i) => i.id)).toEqual(["b"]);
  });
});
