import { describe, it, expect } from "vitest";
import { boardAction, stepCard } from "../../web/src/app/board-keys.ts";
import { inProject, matchProject } from "../../web/src/app/projects.ts";

const ev = (key: string, o: object = {}) => ({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...o });
const free = { typing: false, dialog: false };

describe("boardAction", () => {
  it("bildet j/k, Pfeile, Enter, e, s und / ab", () => {
    expect(["j", "ArrowDown", "k", "ArrowUp", "Enter", "e", "s", "f"].map((k) => boardAction(ev(k), free))).toEqual(["next", "next", "prev", "prev", "detail", "done", "start", "search"]);
  });
  it("schweigt in Eingabefeldern und bei offenem Dialog", () => {
    expect(boardAction(ev("j"), { typing: true, dialog: false })).toBeNull();
    expect(boardAction(ev("f"), { typing: false, dialog: true })).toBeNull();
  });
  it("lässt Strg/Alt/Meta (Alt+1…6, Strg+K) und Enter auf Buttons durch", () => {
    expect(boardAction(ev("j", { ctrlKey: true }), free)).toBeNull();
    expect(boardAction(ev("1", { altKey: true }), free)).toBeNull();
    expect(boardAction(ev("k", { metaKey: true }), free)).toBeNull();
    expect(boardAction(ev("Enter"), { ...free, onButton: true })).toBeNull();
    expect(boardAction(ev("x"), free)).toBeNull();
    expect(boardAction(ev("?", { shiftKey: true }), free)).toBeNull();
  });
});

describe("stepCard", () => {
  const k = ["a", "b", "c"];
  it("geht in Lesereihenfolge und bleibt an den Enden stehen", () => {
    expect(stepCard(k, "a", 1)).toBe("b");
    expect(stepCard(k, "c", 1)).toBe("c");
    expect(stepCard(k, "a", -1)).toBe("a");
    expect(stepCard(k, "c", -1)).toBe("b");
  });
  it("ohne (sichtbare) Auswahl: erste bzw. letzte Karte; leer → null", () => {
    expect(stepCard(k, null, 1)).toBe("a");
    expect(stepCard(k, "weg", -1)).toBe("c");
    expect(stepCard([], "a", 1)).toBeNull();
  });
});

describe("web matchProject / inProject", () => {
  const p = [{ name: "Nexus", path: "x", keywords: ["nexus"] }];
  it("gleiche Regeln wie der Server", () => {
    expect(matchProject("Nexus fixen", p)?.name).toBe("Nexus");
    expect(matchProject("Nexus2 fixen", p)).toBeNull();
  });
  it("filtert nach Projekt; leer = alle", () => {
    expect(inProject("A", "")).toBe(true);
    expect(inProject(undefined, "A")).toBe(false);
    expect(inProject("A", "A")).toBe(true);
  });
});
