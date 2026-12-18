import { describe, it, expect } from "vitest";
import { dueLabel, parseQuickAdd as p, quickPreview } from "../../web/src/app/quick-add.ts";

const T = "2026-12-09"; // Mittwoch

describe("parseQuickAdd: Prio", () => {
  it("Langform, Kurzform, !!!", () => {
    expect(p("Rechnung !hoch", T).prio).toBe("hoch");
    expect(p("Rechnung !H", T).prio).toBe("hoch");
    expect(p("Rechnung !!!", T).prio).toBe("hoch");
    expect(p("Rechnung !m", T).prio).toBe("mittel");
    expect(p("Rechnung !Niedrig", T).prio).toBe("niedrig");
    expect(p("Rechnung !n", T).prio).toBe("niedrig");
  });
  it("auch mitten im Titel, Marke wird entfernt", () => {
    const r = p("Rechnung !hoch prüfen", T);
    expect(r.title).toBe("Rechnung prüfen");
    expect(r.prio).toBe("hoch");
  });
  it("kein Treffer in Wörtern", () => {
    expect(p("Hallo!hoch", T)).toMatchObject({ title: "Hallo!hoch", tokens: [] });
    expect(p("Das war toll!!", T).title).toBe("Das war toll!!");
  });
});

describe("parseQuickAdd: Fälligkeit", () => {
  it("heute, morgen, übermorgen", () => {
    expect(p("A bis heute", T).due).toBe("2026-12-09");
    expect(p("A bis morgen", T).due).toBe("2026-12-10");
    expect(p("A bis Übermorgen", T).due).toBe("2026-12-11");
  });
  it("Wochentag: nächster, nicht heute", () => {
    expect(p("A bis freitag", T).due).toBe("2026-12-11");
    expect(p("A bis fr", T).due).toBe("2026-12-11");
    expect(p("A bis mittwoch", T).due).toBe("2026-12-16");
    expect(p("A bis mi", T).due).toBe("2026-12-16");
    expect(p("A bis montag", T).due).toBe("2026-12-14");
    expect(p("A bis so", T).due).toBe("2026-12-13");
    expect(p("A bis Sonntag", T).due).toBe("2026-12-13");
    expect(p("A bis DO", T).due).toBe("2026-12-10");
  });
  it("in N Tagen / Wochen", () => {
    expect(p("A bis in 3 tagen", T).due).toBe("2026-12-12");
    expect(p("A bis in 1 tag", T).due).toBe("2026-12-10");
    expect(p("A bis in 2 Wochen", T).due).toBe("2026-12-23");
    expect(p("A bis in 1 woche", T).due).toBe("2026-12-16");
  });
  it("Datum mit und ohne Jahr", () => {
    expect(p("A bis 24.12.", T).due).toBe("2026-12-24");
    expect(p("A bis 9.12.", T).due).toBe("2026-12-09");
    expect(p("A bis 05.03.2027", T).due).toBe("2027-03-05");
    expect(p("A bis 05.03.2020", T).due).toBe("2020-03-05");
  });
  it("Datum in der Vergangenheit → nächstes Jahr", () => {
    expect(p("A bis 01.03.", T).due).toBe("2027-03-01");
    expect(p("A bis 8.12.", T).due).toBe("2027-12-08");
  });
  it("ungültige Daten bleiben im Titel", () => {
    expect(p("A bis 31.02.", T)).toMatchObject({ title: "A bis 31.02.", tokens: [] });
    expect(p("A bis 13.13.", T).due).toBeUndefined();
    expect(p("A bis 29.02.2027", T).due).toBeUndefined();
  });
  it("Schaltjahr: 29.02. fällt aufs nächste gültige Jahr nur wenn gültig", () => {
    expect(p("A bis 29.02.", "2027-12-09").due).toBeUndefined();
    expect(p("A bis 29.02.", "2028-01-10").due).toBe("2028-02-29");
  });
  it("Jahreswechsel bei Wochentag und Tagen", () => {
    expect(p("A bis fr", "2026-12-30").due).toBe("2027-01-01");
    expect(p("A bis in 3 tagen", "2026-12-30").due).toBe("2027-01-02");
  });
  it("ohne „bis“ unangetastet", () => {
    expect(p("Bericht über Freitag schreiben", T)).toMatchObject({ title: "Bericht über Freitag schreiben", tokens: [] });
    expect(p("Meeting morgen", T)).toMatchObject({ title: "Meeting morgen", tokens: [] });
    expect(p("Termin in 3 Tagen", T).due).toBeUndefined();
  });
  it("„bis“ nur am Titel-Ende", () => {
    expect(p("Bericht bis freitag schreiben", T)).toMatchObject({ title: "Bericht bis freitag schreiben", tokens: [] });
    expect(p("Bis morgen warten", T).due).toBeUndefined();
  });
  it("nur Fälligkeit getippt: Titel bleibt erhalten", () => {
    expect(p("bis morgen", T)).toMatchObject({ title: "bis morgen", tokens: [] });
  });
});

describe("parseQuickAdd: Wiederholung", () => {
  it("alle Formen", () => {
    expect(p("A täglich", T).repeat).toBe("täglich");
    expect(p("A jeden Tag", T).repeat).toBe("täglich");
    expect(p("A werktags", T).repeat).toBe("werktags");
    expect(p("A wöchentlich", T).repeat).toBe("wöchentlich");
    expect(p("A jede Woche", T).repeat).toBe("wöchentlich");
    expect(p("A MONATLICH", T).repeat).toBe("monatlich");
    expect(p("A jeden monat", T).repeat).toBe("monatlich");
  });
  it("nur am Ende", () => {
    expect(p("Täglich Backup prüfen", T)).toMatchObject({ title: "Täglich Backup prüfen", tokens: [] });
    expect(p("Wöchentlich-Bericht senden", T).repeat).toBeUndefined();
  });
  it("Titel besteht nur aus dem Wort: nicht entfernen", () => {
    expect(p("täglich", T)).toMatchObject({ title: "täglich", tokens: [] });
  });
});

describe("parseQuickAdd: Kombination", () => {
  it("alles zusammen in beliebiger Reihenfolge am Ende", () => {
    const a = p("Backup prüfen !hoch bis freitag wöchentlich", T);
    expect(a).toMatchObject({ title: "Backup prüfen", prio: "hoch", due: "2026-12-11", repeat: "wöchentlich" });
    const b = p("Backup prüfen wöchentlich bis freitag !h", T);
    expect(b).toMatchObject({ title: "Backup prüfen", prio: "hoch", due: "2026-12-11", repeat: "wöchentlich" });
  });
  it("Vorschau-Tokens", () => {
    const r = p("Backup prüfen !hoch bis freitag wöchentlich", T);
    expect(r.tokens).toEqual(["fällig Fr 11.12.", "Prio hoch", "wöchentlich"]);
    expect(quickPreview(r)).toBe("erkannt: fällig Fr 11.12. · Prio hoch · wöchentlich");
    expect(quickPreview(p("nix", T))).toBe("");
  });
  it("jeden Montag bis … bleibt: nur feste Phrasen", () => {
    expect(p("Müll raus jeden Montag", T)).toMatchObject({ title: "Müll raus jeden Montag", tokens: [] });
  });
  it("Whitespace, leer, Mehrfachnennung", () => {
    expect(p("   ", T)).toMatchObject({ title: "", tokens: [] });
    expect(p("  A   bis   morgen  ", T)).toMatchObject({ title: "A", due: "2026-12-10" });
    expect(p("A !hoch !n", T)).toMatchObject({ title: "A !n", prio: "hoch" });
    expect(p("A bis morgen bis freitag", T)).toMatchObject({ title: "A bis morgen", due: "2026-12-11" });
  });
});

describe("dueLabel", () => {
  it("Wochentag + TT.MM.", () => { expect(dueLabel("2026-12-12")).toBe("Sa 12.12."); });
});
