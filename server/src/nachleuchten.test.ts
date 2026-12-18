import { describe, it, expect } from "vitest";
import { decay, decayFactor, mixHex, BLAU, STAHL, HELL, DECAY_MAX } from "../../web/src/app/nachleuchten.ts";

describe("Nachleuchten", () => {
  it("ist frisch bei Alter 0 und abgeklungen ab 15 min", () => {
    expect(decay(0).color).toBe("#E8F4FF");
    expect(decay(DECAY_MAX).color).toBe("#4B6286");
    expect(decay(5000).f).toBe(0);
    expect(decayFactor(-10)).toBe(1);
  });
  it("klingt monoton und exponentiell ab (anfangs steil)", () => {
    let last = 2;
    for (const s of [0, 30, 60, 120, 300, 600, 899]) { const f = decayFactor(s); expect(f).toBeLessThan(last); last = f; }
    expect(decayFactor(60)).toBeLessThan(0.8);
    expect(decayFactor(300) - decayFactor(600)).toBeLessThan(decayFactor(0) - decayFactor(300));
  });
  it("kennt die Stahl-Palette", () => {
    expect(decay(0, STAHL).color).toBe("#F2F5F8");
    expect(decay(900, STAHL).color).toBe("#5C626B");
    expect(decay(0, BLAU).color).not.toBe(decay(0, STAHL).color);
  });
  it("kennt die Hell-Palette: das Glühen ist dunkel statt hell (frisch dunkler als alt)", () => {
    expect(decay(0, HELL).color).toBe("#223140");
    expect(decay(DECAY_MAX, HELL).color).toBe("#8B8880");
    const lum = (h: string) => parseInt(h.slice(1, 3), 16) * 0.3 + parseInt(h.slice(3, 5), 16) * 0.59 + parseInt(h.slice(5, 7), 16) * 0.11;
    expect(lum(decay(10, HELL).color)).toBeLessThan(lum(decay(600, HELL).color));
  });
  it("frisch ist heller als alt (Luminanz)", () => {
    const lum = (h: string) => parseInt(h.slice(1, 3), 16) * 0.3 + parseInt(h.slice(3, 5), 16) * 0.59 + parseInt(h.slice(5, 7), 16) * 0.11;
    expect(lum(decay(10).color)).toBeGreaterThan(lum(decay(600).color));
  });
  it("mischt Hex-Farben linear", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(decay(Number.NaN).f).toBe(0);
  });
});
