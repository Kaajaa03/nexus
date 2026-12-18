// Kostenschätzung aus Token-Zahlen. Preise (USD je Million Tokens) trägt der Nutzer in nexus.config.json unter "prices" ein,
// z. B. { "sonnet": { "inPerM": 0, "outPerM": 0, "cacheReadPerM": 0, "cacheWritePerM": 0 } }. Ohne Eintrag gelten DEFAULT_PRICES (Listenpreise), für unbekannte Modelle gibt es keine Zahl.
export interface Price { inPerM: number; outPerM: number; cacheReadPerM: number; cacheWritePerM: number }
/** Listenpreise der aktuellen Generation (Opus 5.5, Sonnet 5.5, Haiku 5.5; Stand 2026-11), USD je Million Tokens.
 * Cache-Schreiben ≈ 1,25 × Eingabe. Ergebnis ist ein API-Gegenwert, keine Abo-Rechnung; "prices" in der Config überschreibt. */
export const DEFAULT_PRICES: Record<string, Price> = {
  opus: { inPerM: 4, outPerM: 20, cacheReadPerM: 0.2, cacheWritePerM: 5 },
  sonnet: { inPerM: 2, outPerM: 10, cacheReadPerM: 0.1, cacheWritePerM: 2.5 },
  haiku: { inPerM: 0.1, outPerM: 0.5, cacheReadPerM: 0.01, cacheWritePerM: 0.125 },
};
export interface Usage { in: number; out: number; cacheRead: number; cacheCreate: number }

export function costOf(family: string, u: Usage, prices: Record<string, Price>): number | null {
  const p = prices[family.toLowerCase()];
  if (!p) return null;
  return (u.in * p.inPerM + u.out * p.outPerM + u.cacheRead * p.cacheReadPerM + u.cacheCreate * p.cacheWritePerM) / 1e6;
}

/** Prüft den "prices"-Block aus der Konfiguration; ungültige Einträge werden verworfen. */
export function parsePrices(raw: unknown): Record<string, Price> {
  const out: Record<string, Price> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const x = v as Partial<Price> | null;
    if (!x || typeof x !== "object") continue;
    const nums = [x.inPerM, x.outPerM, x.cacheReadPerM, x.cacheWritePerM];
    if (nums.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) out[k.toLowerCase()] = x as Price;
  }
  return out;
}
