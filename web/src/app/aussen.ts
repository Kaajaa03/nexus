// Außenraum der Halle: Azure DevOps und GitHub als Anlage AUSSERHALB des Gebäudes. Rein und ohne DOM (getestet in server/src/aussen.test.ts).
// Quelle sind /api/ado/items und /api/github/prs (Server filtert Pipelines bereits auf „meine“ und die letzten 48 h). Nichts wird erfunden:
// ohne Konfiguration „nicht angebunden“, bei Fehlern die Meldung des Servers, ohne Antwort „nicht abrufbar“.

export interface AdoRaw { configured?: boolean; error?: string; items?: { kind: string; title: string; url: string; meta: string }[] }
export interface GhRaw { configured?: boolean; error?: string; items?: { repo: string; number: number; title: string; url: string; checks: string; reason: string }[] }

/** lade = noch keine Antwort, offline = Server antwortet nicht, none = nicht konfiguriert, error = Quelle meldet Fehler. */
export type Src = "lade" | "offline" | "none" | "error" | "ok";
export type AKind = "pipeline" | "workitem" | "pr" | "prfail";
export interface AItem { key: string; kind: AKind; title: string; meta: string; url: string }
export interface Aussen {
  ado: { src: Src; msg: string; pipelines: AItem[]; items: AItem[] };
  gh: { src: Src; msg: string; fails: AItem[]; reviews: AItem[] };
  /** Rote Pipelines plus eigene PRs mit roten Checks: die Fehler, die der Fehler-Fokus auf diesen Raum zeigt. */
  errors: number;
}

const srcOf = (r: { configured?: boolean; error?: string } | null | undefined): { src: Src; msg: string } =>
  r === undefined ? { src: "lade", msg: "" } : r === null ? { src: "offline", msg: "" } : r.configured === false ? { src: "none", msg: "" } : r.error ? { src: "error", msg: r.error } : { src: "ok", msg: "" };

/** Nur http(s)-Links werden zu Links; alles andere bleibt ohne Ziel. */
export const safeUrl = (u: string): string | null => { try { const p = new URL(u).protocol; return p === "https:" || p === "http:" ? u : null; } catch { return null; } };

/** `undefined` = noch nicht geladen, `null` = Antwort fehlgeschlagen. */
export function buildAussen(ado: AdoRaw | null | undefined, gh: GhRaw | null | undefined): Aussen {
  const a = srcOf(ado), g = srcOf(gh);
  const ai = a.src === "ok" ? ado?.items ?? [] : [];
  const gi = g.src === "ok" ? gh?.items ?? [] : [];
  const pipelines: AItem[] = ai.filter((x) => x.kind === "Pipeline").map((x) => ({ key: `ado-${x.url}`, kind: "pipeline", title: x.title, meta: `Azure DevOps · Pipeline ${x.meta || "fehlgeschlagen"}`, url: x.url }));
  const items: AItem[] = ai.filter((x) => x.kind !== "Pipeline").map((x) => ({ key: `ado-${x.url}`, kind: "workitem", title: x.title, meta: `Azure DevOps · Work Item${x.meta ? ` · ${x.meta}` : ""}`, url: x.url }));
  const reviews: AItem[] = gi.filter((p) => p.reason === "Review angefragt").map((p) => ({ key: `gh-${p.repo}-${p.number}`, kind: "pr", title: p.title, meta: `GitHub · ${p.repo}#${p.number} · Review angefragt · Checks ${p.checks}`, url: p.url }));
  const fails: AItem[] = gi.filter((p) => p.reason !== "Review angefragt" && p.checks === "fehler").map((p) => ({ key: `gh-${p.repo}-${p.number}`, kind: "prfail", title: p.title, meta: `GitHub · ${p.repo}#${p.number} · eigener PR, Checks fehlgeschlagen`, url: p.url }));
  return { ado: { ...a, pipelines, items }, gh: { ...g, fails, reviews }, errors: pipelines.length + fails.length };
}

// ── Layout ────────────────────────────────────────────────────────────────
export interface Rect { x: number; y: number; w: number; h: number }
export interface ARow { key: string; kind: AKind; x: number; y: number; w: number; h: number; text: string; item: AItem }
/** Ein Absatz Text; `lines` sind die Umbruchzeilen (jede außer der letzten endet mit Leerzeichen, damit textContent zusammenhängend bleibt). */
export interface ANote { x: number; y: number; text: string; lines: string[]; full?: string }
export interface ASec { id: "ado" | "gh"; label: string; src: Src; x: number; y: number; w: number; h: number; ty: number; count: number | null; rows: ARow[]; notes: ANote[]; more: { x: number; y: number; n: number } | null }
export interface AussenL { rect: Rect; sections: ASec[]; bound: boolean; errors: number }

export const A_HEAD = 52, A_SUB = 30, A_GAP = 8, A_PAD = 6, H_FAIL = 32, H_ROW = 26, H_NOTE = 22, H_MORE = 22;
const CHAR = 7.3; // B612 Mono 12 px (Näherung, konservativ)
const CHAR_S = 6.5; // B612 (Text) 12 px
export const cut = (t: string, w: number, ch = CHAR): string => { const n = Math.max(4, Math.floor(w / ch)); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

const NAME = { ado: "ADO", gh: "GitHub" } as const;
/** Bricht an Wortgrenzen um; was über `maxLines` hinausgeht, wird mit „…“ gekürzt. */
export function wrap(text: string, w: number, ch = CHAR_S, maxLines = 2): string[] {
  const cap = Math.max(6, Math.floor(w / ch));
  const words = text.split(/\s+/).filter(Boolean), out: string[] = [];
  let cur = "";
  for (const word of words) {
    const nx = cur ? `${cur} ${word}` : word;
    if (nx.length <= cap) { cur = nx; continue; }
    if (cur) out.push(cur);
    cur = word;
  }
  if (cur) out.push(cur);
  if (out.length > maxLines) { const keep = out.slice(0, maxLines); keep[maxLines - 1] = cut(out.slice(maxLines - 1).join(" "), w, ch); return keep; }
  return out.map((l) => (l.length > cap ? cut(l, w, ch) : l));
}

function stateParas(id: "ado" | "gh", src: Src, msg: string): { text: string; full?: string }[] {
  const n = NAME[id];
  if (src === "lade") return [{ text: "lädt …" }];
  if (src === "offline") return [{ text: `${n} nicht abrufbar` }, { text: "Server antwortet nicht" }];
  if (src === "none") return [{ text: `${n} nicht angebunden` }, { text: "nicht konfiguriert" }];
  return [{ text: `${n} nicht erreichbar` }, { text: msg, full: msg }];
}

/**
 * Außenraum in der Fläche `O`: Kopf, dann je Quelle ein Teilraum. Platz geht zuerst an rote Pipelines, dann an rote PRs, Reviews, Work Items;
 * was nicht passt, fällt zu „+n weitere“ zusammen. Das Rechteck wird nur so hoch wie sein Inhalt (kein leerer Raum ohne Aussage).
 */
interface G { k: AKind; items: AItem[]; h: number; none: string }
export function layoutAussen(O: Rect, A: Aussen): AussenL {
  const secs: { id: "ado" | "gh"; label: string; s: { src: Src; msg: string; pipelines?: AItem[]; items?: AItem[]; fails?: AItem[]; reviews?: AItem[] }; groups: G[] }[] = [
    { id: "ado", label: "AZURE DEVOPS", s: A.ado, groups: [{ k: "pipeline", items: A.ado.pipelines, h: H_FAIL, none: "keine rote Pipeline" }, { k: "workitem", items: A.ado.items, h: H_ROW, none: "keine offenen Work Items" }] },
    { id: "gh", label: "GITHUB", s: A.gh, groups: [{ k: "prfail", items: A.gh.fails, h: H_FAIL, none: "" }, { k: "pr", items: A.gh.reviews, h: H_ROW, none: "keine Review-Anfrage" }] },
  ];
  const inner = O.w - 2 * A_PAD;
  const textW = inner - 32, noteW = inner - 16;
  // Zustandsboxen (nicht angebunden / Fehler) brechen um, ihre Höhe ist damit bekannt, bevor der Rest verteilt wird
  const block = new Map(secs.filter((s) => s.s.src !== "ok").map((s) => [s.id, stateParas(s.id, s.s.src, s.s.msg).map((p) => ({ ...p, lines: wrap(p.text, noteW) }))] as const));
  const stateH = (id: string) => { const b = block.get(id as "ado"); return b ? 14 + b.reduce((n, p) => n + p.lines.length, 0) * 16 + 6 : 0; };
  // Platz: Kopf und Teilraum-Köpfe sowie Zustandsboxen sind gesetzt, der Rest wird nach Priorität verteilt
  let avail = O.h - A_HEAD - A_PAD;
  for (const s of secs) avail -= A_SUB + A_GAP + stateH(s.id);
  const take = new Map<string, { n: number; more: number }>();
  const order = [secs[0].groups[0], secs[1].groups[0], secs[1].groups[1], secs[0].groups[1]];
  for (const g of order) {
    const sec = secs.find((s) => s.groups.includes(g))!;
    if (sec.s.src !== "ok") continue;
    const need = g.items.length ? g.items.length * g.h : g.none ? H_NOTE : 0;
    if (!g.items.length) { if (need <= avail) { take.set(g.k, { n: 0, more: 0 }); avail -= need; } continue; }
    if (need <= avail) { take.set(g.k, { n: g.items.length, more: 0 }); avail -= need; continue; }
    const fit = Math.max(0, Math.floor((avail - H_MORE) / g.h));
    take.set(g.k, { n: Math.min(fit, g.items.length), more: Math.max(0, g.items.length - fit) });
    avail = 0;
  }
  const sections: ASec[] = [];
  let y = O.y + A_HEAD;
  for (const s of secs) {
    const x = O.x + A_PAD, w = inner;
    const top = y, rows: ARow[] = [], notes: ANote[] = [];
    let cy = top + A_SUB, more: ASec["more"] = null;
    if (s.s.src !== "ok") {
      let ny = cy + 16;
      for (const p of block.get(s.id)!) { notes.push({ x: x + 12, y: ny, text: p.text, lines: p.lines, full: p.full }); ny += p.lines.length * 16; }
      cy += stateH(s.id);
    } else {
      for (const g of s.groups) {
        const t = take.get(g.k) ?? { n: 0, more: 0 };
        if (!g.items.length) { if (g.none && t.n === 0 && !t.more && take.has(g.k)) { notes.push({ x: x + 12, y: cy + 15, text: g.none, lines: [cut(g.none, noteW, CHAR_S)], full: g.none === "keine rote Pipeline" ? "keine fehlgeschlagene eigene Pipeline in den letzten 48 h" : g.none }); cy += H_NOTE; } continue; }
        for (const it of g.items.slice(0, t.n)) { rows.push({ key: it.key, kind: it.kind, x, y: cy, w, h: g.h, text: cut(it.title, g.h === H_FAIL ? inner - 24 : textW), item: it }); cy += g.h; }
        if (t.more) { more = { x: x + 12, y: cy + 15, n: t.more }; cy += H_MORE; }
      }
    }
    const h = cy - top + A_GAP / 2;
    sections.push({ id: s.id, label: s.label, src: s.s.src, x, y: top, w, h, ty: top + 20, count: s.s.src === "ok" ? s.groups.reduce((n, g) => n + g.items.length, 0) : null, rows, notes, more });
    y = top + h + A_GAP / 2;
  }
  const rect: Rect = { x: O.x, y: O.y, w: O.w, h: Math.min(O.h, y - O.y + A_PAD) };
  return { rect, sections, bound: A.ado.src === "ok" || A.gh.src === "ok", errors: A.errors };
}
