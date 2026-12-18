import { describe, it, expect } from "vitest";
import { changedCount, DEFAULT_CHECKS, loadChecks, QUICK_FIXES, reviewChecklist, reviewProgress, reviewSummary, saveChecks } from "../../web/src/app/review.ts";

describe("reviewSummary", () => {
  it("nimmt den ersten Absatz und glättet Zeilenumbrüche", () => {
    expect(reviewSummary("Datei angelegt.\nGeprüft: ok.\n\nZweiter Absatz")).toBe("Datei angelegt. Geprüft: ok.");
  });
  it("überspringt führende Leerzeilen, leer bleibt leer", () => {
    expect(reviewSummary("\n\n  Hallo  \n\nx")).toBe("Hallo");
    expect(reviewSummary(undefined)).toBe("");
    expect(reviewSummary("   ")).toBe("");
  });
  it("kürzt am Wortende mit Auslassungszeichen", () => {
    const s = reviewSummary("wort ".repeat(100), 40);
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s.endsWith("…")).toBe(true);
    expect(s).not.toMatch(/wor…$/);
  });
});

describe("reviewChecklist + Fortschritt", () => {
  it("Standard ohne Schritte, sonst die Schritte", () => {
    expect(reviewChecklist({})).toEqual(DEFAULT_CHECKS);
    expect(reviewChecklist({ steps: [] })).toEqual(DEFAULT_CHECKS);
    expect(reviewChecklist({ steps: [{ id: "a", title: "Login testen", done: true }, { id: "b", title: "  ", done: false }] })).toEqual([{ id: "s:a", label: "Login testen" }]);
  });
  it("Fortschritt und Hinweis bei fehlenden Haken", () => {
    const p = reviewProgress(DEFAULT_CHECKS, new Set(["read"]));
    expect(p).toMatchObject({ done: 1, total: 3, label: "1/3 geprüft", missing: 2 });
    expect(p.hint).toMatch(/Noch 2 Prüfpunkte offen/);
    expect(reviewProgress(DEFAULT_CHECKS, new Set(["read", "diff", "test", "fremd"])).hint).toBeNull();
    expect(reviewProgress(DEFAULT_CHECKS, new Set(["read", "diff"])).hint).toMatch(/Noch 1 Prüfpunkt offen/);
  });
});

describe("Haken lokal speichern", () => {
  it("round-trip je Task, defekte Daten ergeben leere Menge", () => {
    const m = new Map<string, string>();
    const st = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    saveChecks("t1", new Set(["read", "test"]), st);
    expect([...loadChecks("t1", st)]).toEqual(["read", "test"]);
    expect(loadChecks("t2", st).size).toBe(0);
    m.set("nexus.review.t3", "{kaputt");
    expect(loadChecks("t3", st).size).toBe(0);
    expect(loadChecks("t1", null).size).toBe(0);
  });
});

describe("Sonstiges", () => {
  it("Dateizahl und Schnellknöpfe", () => {
    expect(changedCount({})).toBe(0);
    expect(changedCount({ work: { files: ["a", "b"] } as never })).toBe(2);
    expect(QUICK_FIXES.map((q) => q.label)).toEqual(["Tests ausführen und Fehler beheben", "Kürzer zusammenfassen", "Änderungen erklären"]);
  });
});
