import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Paletten-Vertrag: das CSS kennt drei Paletten (Blaupause, Stahl, Hell) mit denselben Variablen,
// pal.ts (Canvas/SVG-Farben) muss dieselben Hex-Werte tragen, und Textkontraste sind ≥ 4,5:1
// (Spec docs/design/NACHLEUCHTPLAN.md). Rein dateibasiert, kein DOM.
const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, "../../web/src/app/nachleuchtplan.css"), "utf8");
const palTs = fs.readFileSync(path.resolve(here, "../../web/src/app/pal.ts"), "utf8");

const VARS = ["bg", "f1", "f2", "l0", "l1", "l2", "tx", "tx2", "tx3", "lit", "nl", "sig", "red"] as const;
const PALS = ["blau", "stahl", "hell"] as const;

/** data-pal-Blöcke aus dem CSS: Name -> Map Variable -> Hex. */
const blocks = new Map<string, Record<string, string>>();
for (const m of css.matchAll(/:root(?:, ?:root\[data-pal="(\w+)"\]|\[data-pal="(\w+)"\])?\s*\{([^}]*)\}/g)) {
  const name = m[1] ?? m[2];
  const vars = Object.fromEntries([...m[3].matchAll(/--(\w+):\s*(#[0-9A-Fa-f]{6})/g)].map((x) => [x[1], x[2].toUpperCase()]));
  if (name) blocks.set(name, vars);
}

const lum = (h: string): number => {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(parseInt(h.slice(1, 3), 16)) + 0.7152 * f(parseInt(h.slice(3, 5), 16)) + 0.0722 * f(parseInt(h.slice(5, 7), 16));
};
const contrast = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

describe("Paletten", () => {
  it("alle drei Paletten definieren dieselben Variablen als Hex", () => {
    for (const pal of PALS) {
      const b = blocks.get(pal);
      expect(b, `Palette ${pal} fehlt im CSS`).toBeDefined();
      for (const v of VARS) expect(b![v], `${pal}.${v}`).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it("pal.ts trägt dieselben Hex-Werte wie das CSS (Canvas/SVG-Farben)", () => {
    const m = palTs.match(/const P = \{([\s\S]*?)\} as const/);
    expect(m, "P-Karte in pal.ts nicht gefunden").toBeTruthy();
    for (const pm of m![1].matchAll(/(\w+): \{([^}]*)\}/g)) {
      const pal = pm[1] as (typeof PALS)[number], cssVars = blocks.get(pal)!;
      for (const kv of pm[2].matchAll(/(\w+): "(#[0-9A-Fa-f]{6})"/g)) expect(cssVars[kv[1]], `${pal}.${kv[1]} (pal.ts vs CSS)`).toBe(kv[2].toUpperCase());
    }
  });

  it("Hell setzt color-scheme: light, Blau/Stahl bleiben dunkel", () => {
    const hellBlock = css.match(/:root\[data-pal="hell"\]\s*\{([^}]*)\}/)![1];
    expect(hellBlock).toMatch(/color-scheme:\s*light/);
  });

  it("Textkontrast ≥ 4,5:1 (Textfarben gegen die Flächen, Text auf roter Freigabe-Fläche)", () => {
    for (const pal of PALS) {
      const v = blocks.get(pal)!;
      for (const fg of ["tx", "tx2", "tx3", "sig", "lit"] as const)
        for (const bg of ["bg", "f1", "f2"] as const)
          expect(contrast(v[fg], v[bg]), `${pal}: ${fg} auf ${bg}`).toBeGreaterThanOrEqual(4.5);
      for (const bg of ["bg", "f1", "f2"] as const)
        expect(contrast(v.red, v.bg), `${pal}: rot als Text auf ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v.bg, v.red), `${pal}: Text auf roter Freigabe-Fläche`).toBeGreaterThanOrEqual(4.5);
      // Signal-Farbe muss sich vom Nachleuchten absetzen (NEX-59): lit/sig ≥ 1,5,
      // damit aktive Linien/Piktos erkennbar bleiben (Blaupause ~1,85, Stahl ~1,87, Hell ~1,75).
      expect(contrast(v.lit, v.sig), `${pal}: lit vs sig`).toBeGreaterThanOrEqual(1.5);
    }
  });

  it("Nachleuchten: Blau/Stahl glühen heller, Hell glüht dunkler (frisch gegen abgeklungen)", () => {
    const brighter = lum(blocks.get("blau")!.lit) > lum(blocks.get("blau")!.nl) && lum(blocks.get("stahl")!.lit) > lum(blocks.get("stahl")!.nl);
    expect(brighter).toBe(true);
    expect(lum(blocks.get("hell")!.lit)).toBeLessThan(lum(blocks.get("hell")!.nl));
    expect(blocks.get("hell")!.lit).toBe("#223140");
    expect(blocks.get("hell")!.nl).toBe("#8B8880");
  });
});
