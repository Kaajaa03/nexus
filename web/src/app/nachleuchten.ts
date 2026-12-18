// Nachleuchten: Alter der letzten Berührung -> flache Farbe. Rein und ohne DOM (getestet in server/src/nachleuchten.test.ts).
// 15 min exponentiell von „frisch“ (--lit) nach „abgeklungen“ (--nl); die Hex-Werte kommen aus der aktiven Palette (pal.ts).

export const DECAY_TAU = 230; // Sekunden (Zeitkonstante der Exponentialkurve)
export const DECAY_MAX = 900; // 15 min: danach ist nichts mehr hell
const E0 = Math.exp(-DECAY_MAX / DECAY_TAU);

export interface GlowPal { lit: string; nl: string }
export const BLAU: GlowPal = { lit: "#E8F4FF", nl: "#4B6286" };
export const STAHL: GlowPal = { lit: "#F2F5F8", nl: "#5C626B" };
// Hell: das Glühen ist umgekehrt kalibriert — frisch = dunkle Tinte auf Papier, abgeklungen = verblasst Richtung Papier.
export const HELL: GlowPal = { lit: "#223140", nl: "#8B8880" };

/** Helligkeit 1 (frisch) bis 0 (abgeklungen); exakt 1 bei Alter 0 und exakt 0 ab 15 min. */
export function decayFactor(ageSeconds: number): number {
  if (!Number.isFinite(ageSeconds) || ageSeconds >= DECAY_MAX) return 0;
  const a = Math.max(0, ageSeconds);
  return Math.max(0, (Math.exp(-a / DECAY_TAU) - E0) / (1 - E0));
}

const hex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
const rgb = (h: string): [number, number, number] => { const s = h.replace("#", ""); return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]; };

/** Lineare RGB-Mischung: t=0 ergibt a, t=1 ergibt b. */
export function mixHex(a: string, b: string, t: number): string {
  const x = rgb(a), y = rgb(b);
  return `#${hex2(x[0] + (y[0] - x[0]) * t)}${hex2(x[1] + (y[1] - x[1]) * t)}${hex2(x[2] + (y[2] - x[2]) * t)}`.toUpperCase();
}

/** Farbe (flach) und Helligkeit zu einem Alter in Sekunden. */
export function decay(ageSeconds: number, pal: GlowPal = BLAU): { f: number; color: string } {
  const f = decayFactor(ageSeconds);
  return { f, color: mixHex(pal.nl, pal.lit, f) };
}

/** Ab dieser Helligkeit gilt etwas als „berührt/leuchtend“ (sonst ruhige Darstellung). */
export const GLOW_MIN = 0.05;
