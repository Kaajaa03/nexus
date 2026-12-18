import { createHash } from "node:crypto";

export interface VaultNoteInput { path: string; title: string; body: string; mtime: number; frontmatter?: Record<string, unknown> }
export interface CoachTipInput { id: string; title: string; why?: string; action?: string; severity: string }
export interface RunInput { id: string; kind?: string; what: string; t: number | string; status: string }
export interface ExistingTask { title: string; origin?: { quote?: string } }
export interface SuggestInput {
  notes?: VaultNoteInput[];
  coach?: CoachTipInput[];
  runs?: RunInput[];
  tasks?: ExistingTask[];
  dismissed?: string[];
  now?: number;
}
export interface Suggestion {
  key: string;
  title: string;
  description: string;
  source: "vault" | "coach" | "verlauf";
  ref: string;
  why: string;
}

const DAY = 86_400_000;
const HEADING = /^#{1,6}\s*(to-?do|offen|nächste schritte)\b/i;
const ANY_HEADING = /^#{1,6}\s/;
const CHECKBOX = /^\s*[-*]\s+\[ \]\s+(.+?)\s*$/;
const LISTITEM = /^\s*(?:[-*]|\d+\.)\s+(?!\[[xX]\])(?:\[ \]\s+)?(.+?)\s*$/;
const FAILED = /^(failed|error|fehler|fehlgeschlagen|fail)$/i;

export const suggestionKey = (source: string, text: string): string =>
  createHash("sha1").update(`${source}\n${norm(text)}`).digest("hex").slice(0, 16);

function norm(s: string): string {
  return s.toLowerCase().replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, "$2 $1").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
const tokens = (s: string) => new Set(norm(s).split(" ").filter(Boolean));
function jaccard(a: string, b: string): number {
  const x = tokens(a), y = tokens(b);
  if (!x.size || !y.size) return 0;
  let i = 0;
  for (const t of x) if (y.has(t)) i++;
  return i / (x.size + y.size - i);
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function noteAge(n: VaultNoteInput, now: number): number {
  const m = /(\d{4}-\d{2}-\d{2})/.exec(n.path.split("/").pop() ?? "");
  const t = m ? Date.parse(m[1]) : n.mtime;
  return now - (Number.isFinite(t) ? t : n.mtime);
}

function noteTodos(body: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => {
    if (s.includes("~~") || !s.trim() || seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  let inSection = false;
  let inCode = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { inCode = !inCode; continue; }
    if (inCode) continue;
    if (ANY_HEADING.test(line)) { inSection = HEADING.test(line); continue; }
    const cb = CHECKBOX.exec(line);
    if (cb) { add(cb[1]); continue; }
    if (inSection) {
      const li = LISTITEM.exec(line);
      if (li) add(li[1]);
    }
  }
  return out;
}

export function suggestTasks(input: SuggestInput): Suggestion[] {
  const now = input.now ?? Date.now();
  const dismissed = new Set(input.dismissed ?? []);
  const existing = (input.tasks ?? []).flatMap((t) => [t.title, t.origin?.quote].filter((x): x is string => !!x));
  type Ranked = Suggestion & { rank: number; ts: number };
  const all: Ranked[] = [];

  for (const n of input.notes ?? []) {
    if (/\/Daily\//i.test("/" + n.path) && noteAge(n, now) > 14 * DAY) continue;
    if (String(n.frontmatter?.status ?? "").toLowerCase() === "fertig") continue;
    for (const text of noteTodos(n.body).slice(0, 3)) {
      all.push({
        key: suggestionKey("vault:" + n.path, text), title: clip(text, 120), description: `Aus Notiz „${n.title}“ (${n.path})`,
        source: "vault", ref: n.path, why: `Offener Punkt in „${n.title}“`, rank: 1, ts: n.mtime,
      });
    }
  }
  for (const c of input.coach ?? []) {
    const sev = c.severity.toLowerCase();
    if (sev !== "hoch" && sev !== "mittel") continue;
    all.push({
      key: suggestionKey("coach:" + c.id, c.title), title: clip(c.action || c.title, 120),
      description: [c.title, c.why].filter(Boolean).join(" – "), source: "coach", ref: c.id,
      why: `Coach-Tipp (${sev})`, rank: sev === "hoch" ? 0 : 2, ts: 0,
    });
  }
  for (const r of input.runs ?? []) {
    if (!FAILED.test(r.status)) continue;
    const t = typeof r.t === "number" ? r.t : Date.parse(r.t);
    if (!Number.isFinite(t) || now - t > 7 * DAY) continue;
    all.push({
      key: suggestionKey("verlauf:" + r.id, r.what), title: clip(`Fehler prüfen: ${r.what}`, 120),
      description: `${r.kind ?? "Lauf"} ${r.id} ist fehlgeschlagen`, source: "verlauf", ref: r.id,
      why: "Fehlgeschlagen in den letzten 7 Tagen", rank: 3, ts: t,
    });
  }

  all.sort((a, b) => a.rank - b.rank || b.ts - a.ts);
  const out: Suggestion[] = [];
  for (const s of all) {
    if (dismissed.has(s.key)) continue;
    if (existing.some((e) => jaccard(e, s.title) >= 0.6)) continue;
    if (out.some((o) => o.key === s.key || jaccard(o.title, s.title) >= 0.6)) continue;
    const { rank: _r, ts: _t, ...pub } = s;
    out.push(pub);
    if (out.length >= 20) break;
  }
  return out;
}
