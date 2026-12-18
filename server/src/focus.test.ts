import { describe, it, expect } from "vitest";
import { briefing, buildCauses, computeFocus, cycle, pickFocus, HYSTERESIS_MS, type Cause } from "../../web/src/app/focus.ts";
import type { AttentionItem } from "../../web/src/app/types.ts";

const c = (id: string, kind: Cause["kind"], label = id, at?: number): Cause => ({ id, kind, label, at });
const FR = c("w-1", "freigabe"), FE = c("f-1", "fehler"), AR = c("a-s1", "arbeitet");

describe("pickFocus", () => {
  it("wählt feste Priorität Freigabe > Fehler > arbeitet > Ruhe", () => {
    expect(pickFocus([AR, FE, FR], []).kind).toBe("freigabe");
    expect(pickFocus([AR, FE], []).kind).toBe("fehler");
    expect(pickFocus([AR], []).kind).toBe("arbeitet");
    expect(pickFocus([], []).kind).toBe("ruhe");
  });
  it("liefert nur die Ursachen des gewählten Fokus", () => {
    expect(pickFocus([AR, FE, FR, c("w-2", "freigabe")], []).causes.map((x) => x.id)).toEqual(["w-1", "w-2"]);
  });
  it("überspringt quittierte Ursachen, bis eine neue kommt", () => {
    expect(pickFocus([FR, FE], ["w-1"]).kind).toBe("fehler");
    expect(pickFocus([FR, FE], ["w-1", "f-1"]).kind).toBe("ruhe");
    expect(pickFocus([FR, FE, c("w-2", "freigabe")], ["w-1", "f-1"]).causes.map((x) => x.id)).toEqual(["w-2"]);
  });
});

describe("computeFocus: Hysterese", () => {
  it("startet sofort mit dem aktuellen Fokus", () => {
    expect(computeFocus([AR], [], null, 1000)).toMatchObject({ kind: "arbeitet", since: 1000, fall: null });
  });
  it("wechselt nach oben sofort", () => {
    const a = computeFocus([AR], [], null, 0);
    const b = computeFocus([AR, FR], [], a, 100);
    expect(b).toMatchObject({ kind: "freigabe", since: 100 });
    expect(computeFocus([AR, FR, FE], [], computeFocus([AR, FE], [], a, 50), 60).kind).toBe("freigabe");
  });
  it("hält den Fokus nach unten genau HYSTERESIS_MS, dann fällt er", () => {
    const f = computeFocus([FR], [], null, 0);
    const g = computeFocus([], [], f, 1000); // Ursache weg bei t=1000
    expect(g).toMatchObject({ kind: "freigabe", fall: 1000 });
    expect(computeFocus([], [], g, 1000 + HYSTERESIS_MS - 1).kind).toBe("freigabe");
    const h = computeFocus([], [], g, 1000 + HYSTERESIS_MS);
    expect(h).toMatchObject({ kind: "ruhe", since: 1000 + HYSTERESIS_MS, fall: null });
  });
  it("fällt auf die jeweils aktuelle niedrigere Stufe, nicht auf die zuerst gesehene", () => {
    const f = computeFocus([FR], [], null, 0);
    const g = computeFocus([FE], [], f, 0);
    expect(g.kind).toBe("freigabe");
    expect(computeFocus([AR], [], g, 9000).kind).toBe("arbeitet");
  });
  it("kehrt die Ursache während der Haltezeit zurück, startet die Hysterese neu", () => {
    const f = computeFocus([FR], [], null, 0);
    const g = computeFocus([], [], f, 1000);
    const back = computeFocus([FR], [], g, 5000);
    expect(back).toMatchObject({ kind: "freigabe", fall: null });
    expect(back.since).toBe(0);
    expect(computeFocus([], [], back, 6000).fall).toBe(6000);
  });
  it("liefert dieselbe Identität, wenn sich nichts ändert", () => {
    const f = computeFocus([FR], [], null, 0);
    expect(computeFocus([FR], [], f, 500)).toBe(f);
    const g = computeFocus([], [], f, 1000);
    expect(computeFocus([], [], g, 2000)).toBe(g);
  });
  it("Quittierung (prev = null) hebt den Fokus sofort auf, nicht erst nach 8 s", () => {
    const f = computeFocus([FR, AR], [], null, 0);
    const q = computeFocus([FR, AR], ["w-1"], null, 10);
    expect(f.kind).toBe("freigabe");
    expect(q).toMatchObject({ kind: "arbeitet", since: 10 });
  });
  it("eine neue Ursache nach der Quittierung holt den Fokus sofort zurück", () => {
    const q = computeFocus([FR], ["w-1"], null, 0);
    expect(q.kind).toBe("ruhe");
    expect(computeFocus([FR, c("w-2", "freigabe")], ["w-1"], q, 50)).toMatchObject({ kind: "freigabe", since: 50 });
  });
});

describe("buildCauses", () => {
  const att: AttentionItem[] = [
    { id: "w-1", kind: "Freigabe", title: "Vorschläge prüfen", meta: "", since: 5, action: { type: "run", id: "1" } },
    { id: "ado-x", kind: "Fehler", title: "Pipeline fehlgeschlagen: X", meta: "", action: { type: "url", url: "u" } },
    { id: "t-1", kind: "Aufgabe", title: "Aufgabe", meta: "", action: { type: "view", view: "aufgaben" } },
  ];
  it("macht Freigaben und Fehler zu Ursachen, Aufgaben nicht; nur arbeitende Sessions zählen", () => {
    const ss = [{ id: "s1", project: "p", title: "t", status: "arbeitet" as const, lastTs: 9 }, { id: "s2", project: "q", title: "u", status: "wartet" as const, lastTs: 8 }];
    const cs = buildCauses(att, ss);
    expect(cs.map((x) => [x.id, x.kind])).toEqual([["w-1", "freigabe"], ["ado-x", "fehler"], ["a-s1", "arbeitet"]]);
    expect(cs[0].at).toBe(5);
    expect(cs[2].at).toBe(9);
  });
  it("nimmt Freigaben einzeln aus der approvals-Liste, wenn sie vorliegt (keine Doppelzählung mit der Attention-Meldung)", () => {
    const cs = buildCauses(att, [], [{ id: "w-1", title: "Run 1", createdAt: 1 }, { id: "p-9", title: "Paperclip 9", createdAt: null }]);
    expect(cs.filter((x) => x.kind === "freigabe").map((x) => [x.id, x.label, x.at])).toEqual([["w-1", "Run 1", 1], ["p-9", "Paperclip 9", undefined]]);
    expect(buildCauses(att, [], []).filter((x) => x.kind === "freigabe")).toEqual([]);
  });
  it("kennt kein 'wartet' als Freigabe", () => {
    expect(buildCauses([], [{ id: "s", project: "p", title: "t", status: "wartet", lastTs: 1 }])).toEqual([]);
  });
});

describe("cycle (Tab-Kandidaten)", () => {
  const keys = ["door", "stoerung", "A"];
  it("beginnt vorne, geht vor und verlässt am Ende den Zyklus", () => {
    expect(cycle(keys, null, 1)).toBe("door");
    expect(cycle(keys, "door", 1)).toBe("stoerung");
    expect(cycle(keys, "stoerung", 1)).toBe("A");
    expect(cycle(keys, "A", 1)).toBeNull();
  });
  it("Shift+Tab: beginnt hinten, verlässt vorne", () => {
    expect(cycle(keys, null, -1)).toBe("A");
    expect(cycle(keys, "stoerung", -1)).toBe("door");
    expect(cycle(keys, "door", -1)).toBeNull();
  });
  it("ohne Kandidaten gibt es nichts zu springen", () => { expect(cycle([], null, 1)).toBeNull(); });
});

describe("briefing", () => {
  it("nennt nur echte Zahlen", () => {
    const a = (id: string, kind: AttentionItem["kind"]) => ({ id, kind, title: id });
    expect(briefing([a("w-1", "Freigabe"), a("ado-1", "Fehler"), a("ado-2", "Fehler"), a("gh-1", "Aufgabe"), a("t-1", "Aufgabe"), a("t-2", "Aufgabe")])).toBe("1 Freigabe · 2 rote Pipelines · 1 PR-Review · 2 offene Aufgaben");
  });
  it("zählt blockierte Aufgaben (Fehler b-) eigens", () => {
    expect(briefing([{ id: "b-1", kind: "Fehler", title: "Blockiert: x" }, { id: "b-2", kind: "Fehler", title: "Blockiert: y" }])).toBe("2 blockierte Aufgaben");
  });
  it("sagt ohne Befund 'Alles ruhig'", () => { expect(briefing([])).toBe("Alles ruhig"); });
});
