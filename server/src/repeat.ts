export type Repeat = "täglich" | "werktags" | "wöchentlich" | "monatlich";
const REPEATS: readonly string[] = ["täglich", "werktags", "wöchentlich", "monatlich"];
export const isRepeat = (x: unknown): x is Repeat => typeof x === "string" && REPEATS.includes(x);

const parse = (s: string) => { const [y, m, d] = s.split("-").map(Number); return { y, m, d }; };
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const utc = (s: string) => { const { y, m, d } = parse(s); return Date.UTC(y, m - 1, d); };
const DAY = 86400000;

/** Ein Schritt ab `s` (YYYY-MM-DD). Monatlich: gleicher Tag im Folgemonat, auf Monatsende gekappt. */
function step(s: string, r: Repeat): string {
  if (r === "täglich") return fmt(utc(s) + DAY);
  if (r === "wöchentlich") return fmt(utc(s) + 7 * DAY);
  if (r === "werktags") {
    let t = utc(s) + DAY;
    while ([0, 6].includes(new Date(t).getUTCDay())) t += DAY;
    return fmt(t);
  }
  const { y, m, d } = parse(s);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // Tage im Folgemonat
  return fmt(Date.UTC(y, m, Math.min(d, last)));
}

/**
 * Nächste Fälligkeit: Basis = due (sonst today), mindestens ein Schritt, dann weiter bis Ergebnis > today.
 * Monatlich rechnet jeweils vom vorherigen Ergebnis (31.01. → 28.02. → 28.03.; der Ursprungstag geht nach Kappung verloren).
 */
export function nextDue(due: string | undefined, repeat: Repeat, today: string): string {
  let cur = step(due || today, repeat);
  while (cur <= today) cur = step(cur, repeat);
  return cur;
}
