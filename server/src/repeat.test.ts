import { describe, it, expect } from "vitest";
import { isRepeat, nextDue } from "./repeat.ts";

describe("isRepeat", () => {
  it("erkennt nur gültige Werte", () => {
    for (const r of ["täglich", "werktags", "wöchentlich", "monatlich"]) expect(isRepeat(r)).toBe(true);
    for (const r of ["daily", "", null, 5, undefined]) expect(isRepeat(r)).toBe(false);
  });
});
describe("nextDue", () => {
  it("täglich +1 Tag, auch über Monats-/Jahresgrenze", () => {
    expect(nextDue("2026-12-06", "täglich", "2026-12-01")).toBe("2026-12-07");
    expect(nextDue("2026-12-31", "täglich", "2026-12-01")).toBe("2027-01-01");
  });
  it("werktags überspringt das Wochenende", () => {
    expect(nextDue("2026-12-04", "werktags", "2026-12-01")).toBe("2026-12-07"); // Fr → Mo
    expect(nextDue("2026-12-05", "werktags", "2026-12-01")).toBe("2026-12-07"); // Sa → Mo
    expect(nextDue("2026-12-07", "werktags", "2026-12-01")).toBe("2026-12-08"); // Mo → Di
  });
  it("wöchentlich +7", () => {
    expect(nextDue("2026-12-06", "wöchentlich", "2026-12-01")).toBe("2026-12-13");
  });
  it("monatlich: gleicher Tag, auf Monatsende gekappt", () => {
    expect(nextDue("2026-11-15", "monatlich", "2026-11-01")).toBe("2026-12-15");
    expect(nextDue("2026-01-31", "monatlich", "2026-01-01")).toBe("2026-02-28");
    expect(nextDue("2028-01-31", "monatlich", "2028-01-01")).toBe("2028-02-29");
    expect(nextDue("2026-12-31", "monatlich", "2026-12-01")).toBe("2027-01-31");
  });
  it("überfällige Basis: weiter, bis Ergebnis > heute", () => {
    expect(nextDue("2026-12-01", "täglich", "2026-12-06")).toBe("2026-12-07");
    expect(nextDue("2026-11-20", "wöchentlich", "2026-12-06")).toBe("2026-12-11");
    expect(nextDue("2026-09-10", "monatlich", "2026-12-06")).toBe("2026-12-10");
  });
  it("ohne due: Basis ist heute", () => {
    expect(nextDue(undefined, "täglich", "2026-12-06")).toBe("2026-12-07");
    expect(nextDue(undefined, "werktags", "2026-12-04")).toBe("2026-12-07");
    expect(nextDue(undefined, "monatlich", "2026-01-31")).toBe("2026-02-28");
  });
  it("Fälligkeit in der Zukunft: genau ein Schritt", () => {
    expect(nextDue("2026-12-20", "täglich", "2026-12-06")).toBe("2026-12-21");
  });
});
