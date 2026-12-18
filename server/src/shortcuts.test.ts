import { describe, it, expect } from "vitest";
import { GROUPS, SHORTCUTS, TAB_VIEWS, isHelpKey, viewForAltDigit } from "../../web/src/app/shortcuts.ts";

const ev = (o: Partial<Parameters<typeof viewForAltDigit>[0]>) => ({ key: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...o });

describe("viewForAltDigit", () => {
  it("bildet Alt+1 … Alt+6 auf die Tab-Reihenfolge ab", () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => viewForAltDigit(ev({ altKey: true, code: `Digit${n}` })))).toEqual(["halle", "aufgaben", "wissen", "automationen", "verlauf", "coach"]);
    expect(TAB_VIEWS).toHaveLength(6);
  });
  it("nutzt code statt key (Alt verändert key je nach Layout)", () => {
    expect(viewForAltDigit(ev({ altKey: true, key: "¡", code: "Digit1" }))).toBe("halle");
  });
  it("löst ohne Alt, mit Strg/AltGr, Meta oder Shift nicht aus", () => {
    expect(viewForAltDigit(ev({ code: "Digit2", key: "2" }))).toBeNull();
    expect(viewForAltDigit(ev({ altKey: true, ctrlKey: true, code: "Digit2" }))).toBeNull();
    expect(viewForAltDigit(ev({ altKey: true, metaKey: true, code: "Digit2" }))).toBeNull();
    expect(viewForAltDigit(ev({ altKey: true, shiftKey: true, code: "Digit2" }))).toBeNull();
  });
  it("ignoriert 0 sowie 7 bis 9", () => {
    for (const n of [0, 7, 8, 9]) expect(viewForAltDigit(ev({ altKey: true, code: `Digit${n}` }))).toBeNull();
  });
});

describe("isHelpKey", () => {
  it("erkennt „?“ nur ohne Strg/Alt/Meta", () => {
    expect(isHelpKey(ev({ key: "?" }))).toBe(true);
    expect(isHelpKey(ev({ key: "?", ctrlKey: true }))).toBe(false);
    expect(isHelpKey(ev({ key: "?", altKey: true }))).toBe(false);
    expect(isHelpKey(ev({ key: "/" }))).toBe(false);
  });
});

describe("SHORTCUTS", () => {
  it("hat in jeder Gruppe Einträge und nur bekannte Gruppen", () => {
    for (const g of GROUPS) expect(SHORTCUTS.some((s) => s.group === g)).toBe(true);
    expect(SHORTCUTS.every((s) => GROUPS.includes(s.group))).toBe(true);
  });
  it("enthält die Alt+Zahl-Zeile mit allen Tabs und keine doppelten Zeilen", () => {
    const alt = SHORTCUTS.find((s) => s.keys.startsWith("Alt"));
    expect(alt?.text).toMatch(/1 Halle.*2 Arbeit.*3 Wissen.*4 Automationen.*5 Verlauf.*6 Coach/);
    const keys = SHORTCUTS.map((s) => `${s.group}|${s.keys}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
