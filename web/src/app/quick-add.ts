// Schnell-Anlegen in Alltagssprache: „Rechnung prüfen !hoch bis freitag wöchentlich“ → Titel + Prio + Fällig + Wiederholung. Rein, ohne Zugriff auf Uhr/DOM.
export type Repeat = "täglich" | "werktags" | "wöchentlich" | "monatlich";
export type QuickPrio = "hoch" | "mittel" | "niedrig";
export interface QuickAdd { title: string; prio?: QuickPrio; due?: string; repeat?: Repeat; tokens: string[] }

export const REPEATS: Repeat[] = ["täglich", "werktags", "wöchentlich", "monatlich"];
const PRIO_TOK: Record<string, QuickPrio> = { "!hoch": "hoch", "!h": "hoch", "!!!": "hoch", "!mittel": "mittel", "!m": "mittel", "!niedrig": "niedrig", "!n": "niedrig" };
const REPEAT_PH: [string[], Repeat][] = [
  [["täglich"], "täglich"], [["jeden", "tag"], "täglich"], [["werktags"], "werktags"],
  [["wöchentlich"], "wöchentlich"], [["jede", "woche"], "wöchentlich"], [["monatlich"], "monatlich"], [["jeden", "monat"], "monatlich"],
];
const WD: Record<string, number> = { so: 0, sonntag: 0, mo: 1, montag: 1, di: 2, dienstag: 2, mi: 3, mittwoch: 3, do: 4, donnerstag: 4, fr: 5, freitag: 5, sa: 6, samstag: 6 };
export const WD_SHORT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

const parse = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fmt = (dt: Date) => dt.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => { const d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
const valid = (y: number, m: number, d: number) => { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; };
const iso = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Fälligkeit aus den Wörtern NACH „bis“; null = nicht erkannt. */
function dueFrom(words: string[], today: string): string | null {
  const w = words.map((x) => x.toLowerCase());
  if (w.length === 1) {
    const s = w[0];
    if (s === "heute") return today;
    if (s === "morgen") return addDays(today, 1);
    if (s === "übermorgen" || s === "uebermorgen") return addDays(today, 2);
    if (s in WD) { const diff = (WD[s] - parse(today).getUTCDay() + 7) % 7; return addDays(today, diff === 0 ? 7 : diff); }
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/.exec(s);
    if (m) {
      const d = +m[1], mo = +m[2];
      if (m[3]) return valid(+m[3], mo, d) ? iso(+m[3], mo, d) : null;
      const y = +today.slice(0, 4);
      if (!valid(y, mo, d)) return null;
      const t = iso(y, mo, d);
      if (t >= today) return t;
      return valid(y + 1, mo, d) ? iso(y + 1, mo, d) : null;
    }
    return null;
  }
  if (w.length === 3 && w[0] === "in" && /^\d{1,3}$/.test(w[1])) {
    const n = +w[1];
    if (/^tag(en|e)?$/.test(w[2])) return addDays(today, n);
    if (/^wochen?$/.test(w[2])) return addDays(today, n * 7);
  }
  return null;
}

export function parseQuickAdd(raw: string, today: string): QuickAdd {
  const orig = raw.trim().replace(/\s+/g, " ");
  let words = orig ? orig.split(" ") : [];
  let prio: QuickPrio | undefined, due: string | undefined, repeat: Repeat | undefined;

  // Prio-Marken: überall, aber nur als eigenständiges Wort
  if (words.some((x) => x.toLowerCase() in PRIO_TOK)) {
    const keep: string[] = [];
    for (const x of words) { const p = PRIO_TOK[x.toLowerCase()]; if (p && !prio) prio = p; else keep.push(x); }
    words = keep;
  }
  // Fälligkeit und Wiederholung: nur am Ende, in beliebiger Reihenfolge, so lange etwas passt
  for (let again = true; again && words.length > 1;) {
    again = false;
    const low = words.map((x) => x.toLowerCase());
    if (!repeat) {
      for (const [ph, r] of REPEAT_PH) {
        const n = ph.length;
        if (words.length > n && ph.every((p, i) => low[low.length - n + i] === p)) { repeat = r; words = words.slice(0, -n); again = true; break; }
      }
      if (again) continue;
    }
    if (!due) {
      for (const n of [1, 3]) {
        if (words.length < n + 2 || low[low.length - n - 1] !== "bis") continue;
        const d = dueFrom(words.slice(-n), today);
        if (d) { due = d; words = words.slice(0, -(n + 1)); again = true; break; }
      }
    }
  }

  let title = words.join(" ");
  if (!title) return { title: orig, tokens: [] }; // nur Marken getippt: nichts wegwerfen
  title = title.trim();
  const tokens: string[] = [];
  if (due) tokens.push(`fällig ${dueLabel(due)}`);
  if (prio) tokens.push(`Prio ${prio}`);
  if (repeat) tokens.push(repeat);
  return { title, ...(prio ? { prio } : {}), ...(due ? { due } : {}), ...(repeat ? { repeat } : {}), tokens };
}

/** „Fr 12.12.“ für die Vorschau. */
export function dueLabel(isoDate: string): string {
  const d = parse(isoDate);
  return `${WD_SHORT[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.`;
}
export const quickPreview = (q: { tokens: string[] }) => (q.tokens.length ? `erkannt: ${q.tokens.join(" · ")}` : "");
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
