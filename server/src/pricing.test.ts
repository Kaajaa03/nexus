import { describe, it, expect } from "vitest";
import { DEFAULT_PRICES, costOf, parsePrices } from "./pricing.ts";

const P = { sonnet: { inPerM: 3, outPerM: 15, cacheReadPerM: 0.3, cacheWritePerM: 3.75 } };

describe("costOf", () => {
  it("computes dollars from the user's own price table", () => {
    expect(costOf("Sonnet", { in: 1e6, out: 1e6, cacheRead: 1e6, cacheCreate: 1e6 }, P)).toBeCloseTo(3 + 15 + 0.3 + 3.75);
  });
  it("returns null for models without a price and 0 for no usage", () => {
    expect(costOf("opus", { in: 5, out: 5, cacheRead: 0, cacheCreate: 0 }, P)).toBeNull();
    expect(costOf("sonnet", { in: 0, out: 0, cacheRead: 0, cacheCreate: 0 }, P)).toBe(0);
  });
});

describe("parsePrices", () => {
  it("keeps valid entries (lower-cased) and drops invalid ones", () => {
    const r = parsePrices({ Sonnet: P.sonnet, haiku: { inPerM: "x" }, opus: null, kaputt: 5 });
    expect(Object.keys(r)).toEqual(["sonnet"]);
  });
  it("handles non-objects", () => {
    expect(parsePrices(undefined)).toEqual({});
    expect(parsePrices("x")).toEqual({});
  });
});

describe("DEFAULT_PRICES", () => {
  it("rechnet ohne Config für Opus, Sonnet, Haiku einen API-Gegenwert", () => {
    const u = { in: 1e6, out: 1e6, cacheRead: 1e6, cacheCreate: 0 };
    expect(costOf("Opus", u, DEFAULT_PRICES)).toBeCloseTo(24.2);
    expect(costOf("Sonnet", u, DEFAULT_PRICES)).toBeCloseTo(12.1);
    expect(costOf("Haiku", u, DEFAULT_PRICES)).toBeCloseTo(0.61);
    expect(costOf("gpt", u, DEFAULT_PRICES)).toBeNull();
  });
});
