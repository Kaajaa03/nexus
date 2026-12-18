import { describe, it, expect } from "vitest";
import { daysUntil, dueInfo, orderCards, stepProgress, todayStr } from "../../web/src/app/task-order.ts";
import { dueAttention } from "../../web/src/app/halle-model.ts";
import { buildCards } from "../../web/src/app/auftragsbuch.ts";
import type { Task } from "../../web/src/app/types.ts";

const NOW = new Date(2026, 11, 6, 14, 30).getTime(); // 6.12.2026 lokal
const tk = (id: string, o: Partial<Task> = {}): Task => ({ id, title: id, status: "offen", created: 1, updated: 1, origin: { runId: "", source: "", quote: "" }, assignee: "Nutzer", ...o });

describe("Fälligkeit", () => {
  it("todayStr / daysUntil", () => {
    expect(todayStr(NOW)).toBe("2026-12-06");
    expect([daysUntil("2026-12-06", NOW), daysUntil("2026-12-08", NOW), daysUntil("2026-12-04", NOW), daysUntil("2027-01-01", NOW)]).toEqual([0, 2, -2, 26]);
  });
  it("dueInfo: heute, morgen, überfällig, Datum", () => {
    expect(dueInfo(undefined, NOW)).toBeNull();
    expect(dueInfo("2026-12-06", NOW)).toEqual({ text: "heute", overdue: false, today: true });
    expect(dueInfo("2026-12-07", NOW)!.text).toBe("morgen");
    expect(dueInfo("2026-12-05", NOW)).toEqual({ text: "überfällig seit 1 Tag", overdue: true, today: false });
    expect(dueInfo("2026-12-04", NOW)!.text).toBe("überfällig seit 2 Tagen");
    expect(dueInfo("2026-12-24", NOW)).toEqual({ text: "24.12.2026", overdue: false, today: false });
  });
});

describe("orderCards", () => {
  const c = (id: string, o: { prio?: "hoch" | "mittel" | "niedrig"; due?: string; updated?: number; lane?: string } = {}) => ({ id, updated: 10, ...o });
  it("überfällig → Prio → Fälligkeit → neueste", () => {
    const l = [
      c("neu", { updated: 99 }), c("alt", { updated: 5 }), c("hoch", { prio: "hoch" }), c("niedrig", { prio: "niedrig" }),
      c("spaet", { due: "2026-12-20" }), c("frueh", { due: "2026-12-10" }),
      c("ueber-niedrig", { due: "2026-12-01", prio: "niedrig" }), c("ueber-hoch", { due: "2026-12-05", prio: "hoch" }),
    ];
    expect(orderCards(l, NOW).map((x) => x.id)).toEqual(["ueber-hoch", "ueber-niedrig", "hoch", "frueh", "spaet", "neu", "alt", "niedrig"]);
  });
  it("erledigte zählen nie als überfällig; Eingabe bleibt unverändert", () => {
    const l = [c("a", { updated: 1, lane: "erledigt", due: "2026-01-01", prio: "niedrig" }), c("b", { updated: 2 })];
    expect(orderCards(l, NOW).map((x) => x.id)).toEqual(["b", "a"]);
    expect(l.map((x) => x.id)).toEqual(["a", "b"]);
  });
  it("Karten tragen Prio, Fälligkeit und Schritte", () => {
    const [card] = buildCards([tk("a", { prio: "hoch", due: "2026-12-06", steps: [{ id: "s1", title: "x", done: true }] })]);
    expect([card.prio, card.due, card.steps?.length]).toEqual(["hoch", "2026-12-06", 1]);
    expect(buildCards([tk("b")])[0].prio).toBeUndefined();
  });
});

describe("stepProgress", () => {
  it("null ohne Schritte, sonst Anzahl", () => {
    expect(stepProgress(undefined)).toBeNull();
    expect(stepProgress([])).toBeNull();
    const p = stepProgress([{ id: "1", title: "a", done: true }, { id: "2", title: "b", done: true }, { id: "3", title: "c", done: false }, { id: "4", title: "d", done: false }, { id: "5", title: "e", done: false }])!;
    expect([p.label, p.ratio]).toEqual(["2/5", 0.4]);
  });
});

describe("Halle: dueAttention", () => {
  it("fällige und überfällige offene Aufgaben mit Sprung zur Aufgabe", () => {
    const items = dueAttention([
      tk("heute", { due: "2026-12-06" }), tk("ueber", { due: "2026-12-04", prio: "hoch" }), tk("morgen", { due: "2026-12-07" }),
      tk("ohne"), tk("erledigt", { due: "2026-12-01", status: "erledigt" }), tk("laeuft", { due: "2026-12-01", status: "in Arbeit" }),
    ], NOW);
    expect(items.map((i) => i.action)).toEqual(expect.arrayContaining([{ type: "view", view: "aufgaben", task: "heute" }, { type: "view", view: "aufgaben", task: "ueber" }]));
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.id.includes("ueber"))!.title).toMatch(/^Überfällig: /);
    expect(items.find((i) => i.id.includes("heute"))!.title).toMatch(/^Heute fällig: /);
    expect(items[0].kind).toBe("Aufgabe");
  });
});
