import path from "node:path";
import type { Vault, NoteMeta } from "./vault.js";

export interface Source { path: string; title: string; mtime: number }
export interface Finding { text: string; quote: string; source: string }
export interface Understanding { tokens: string[]; decisions: boolean; open: boolean; recent: boolean; scope: string | null }
export interface Proposal { title: string; quote: string; source: string }
export interface Report { markdown: string; sources: Source[]; proposals: Proposal[]; verified: number; failed: number }

export type Emit = (e: RunEvent) => void;
export type RunEvent =
  | { type: "step"; id: StepId; status: "active" | "done" | "skipped" | "failed"; detail?: string }
  | { type: "tool"; name: string; input: string; output: string; ok: boolean }
  | { type: "text"; text: string };
export type StepId = "request" | "understand" | "context" | "plan" | "tools" | "approval" | "execute" | "verify" | "result" | "history";

const STOP = new Set("der die das den dem des ein eine einer einen und oder aber mit für von zu zum zur im in am an auf aus bei nach über unter alle alles meine meinen mein meiner ist sind war waren wird werden hat haben ich mir mich wir was wie wo welche welcher welches diese diesen dieser dieses nur auch noch bitte mal finde finden zeige zeig analysiere analysiere erstelle erstellen gib gibt liste aktuell aktuellen aktuelle current issues the and for with from all my find show list about projekt projekte notizen notiz".split(" "));

export function understand(req: string, vault: Vault): Understanding {
  const low = req.toLowerCase();
  const tokens = [...new Set(low.split(/[^\p{L}\p{N}_-]+/u).filter((t) => t.length >= 3 && !STOP.has(t)))];
  const folders = new Map<string, string>();
  for (const n of vault.notes.values()) {
    const p = n.path.split("/");
    if (p[0] === "Projekte" && p.length > 2) folders.set(p[1].toLowerCase(), `Projekte/${p[1]}/`);
    else if (p.length > 1) folders.set(p[0].toLowerCase(), `${p[0]}/`);
  }
  const hit = tokens.find((t) => folders.has(t));
  return {
    tokens: tokens.filter((t) => t !== hit),
    decisions: /entscheid|decision|adr/.test(low),
    open: /offen|problem|blocker|risik|todo|fehl|issue|ungekl/.test(low),
    recent: /woche|letzte|geändert|änderung|aktuell|status|recent|neu/.test(low),
    scope: hit ? folders.get(hit)! : null,
  };
}

export interface Hit { path: string; score: number; why: string[] }

export function retrieve(u: Understanding, vault: Vault, limit = 8): Hit[] {
  const now = Date.now();
  const hits: Hit[] = [];
  for (const n of vault.notes.values()) {
    if (u.scope && !n.path.startsWith(u.scope)) continue;
    let score = 0; const why: string[] = [];
    const title = n.title.toLowerCase(), pth = n.path.toLowerCase();
    let body = "";
    try { body = vault.readRaw(n.path).toLowerCase(); } catch { continue; }
    for (const t of u.tokens) {
      if (title.includes(t)) { score += 8; why.push(`Titel „${t}“`); }
      else if (pth.includes(t)) { score += 4; why.push(`Pfad „${t}“`); }
      if (n.tags.some((x) => x.toLowerCase().includes(t))) { score += 5; why.push(`Tag „${t}“`); }
      const c = body.split(t).length - 1;
      if (c > 0) { score += Math.min(c, 5); why.push(`${c}× „${t}“`); }
    }
    if (u.tokens.length === 0) score += 1; // nur Umfang gewählt: alle Notizen im Umfang
    const isDecision = /entscheidung|decision|adr/i.test(n.path) || String(n.props.type ?? "") === "decision";
    if (u.decisions && isDecision) { score += 6; why.push("Entscheidung"); }
    if (u.recent && now - n.mtime < 7 * 86400e3) { score += 3; why.push("≤7 Tage alt"); }
    if (score > 0 && !(u.tokens.length && score === 1)) hits.push({ path: n.path, score, why: [...new Set(why)].slice(0, 4) });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

const OPEN_RE = /\b(offen|TODO|Waiting|ungekl[aä]rt|blockiert|fehlt|fehlen|nicht produktionsreif|nicht weitergeführt|Risiko)\b|^\s*[-*]\s*\[ \]/i;

function strip(raw: string) { return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, ""); }

function summarize(body: string): string {
  const kz = body.match(/^#{1,4}\s*Kurzfazit[^\n]*\n+((?:\s*[-*][^\n]*\n?)+)/im);
  const lines = kz ? kz[1].split("\n").map((l) => l.replace(/^\s*[-*]\s*/, "").trim()).filter(Boolean).slice(0, 2) : [];
  if (lines.length) return lines.join(" ");
  for (const l of body.split("\n")) {
    const t = l.trim();
    if (!t || t.startsWith("#") || t.startsWith("|") || t.startsWith(">") || t.startsWith("```") || /^[-*]\s*$/.test(t)) continue;
    if (/^(Zurück|Hub|Siehe|Weiter|Navigation)(\s|:|$)/i.test(t) || t.length < 25) continue;
    return t;
  }
  return "";
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const plain = (s: string) => s.replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_, a, b) => b || a).replace(/\*\*/g, "");
const rel = (ms: number) => { const d = Math.round((Date.now() - ms) / 86400e3); return d <= 0 ? "heute" : d === 1 ? "gestern" : `vor ${d} Tagen`; };

export function report(req: string, u: Understanding, hits: Hit[], vault: Vault, emit: Emit): Report {
  const facts: Finding[] = [], decisions: Finding[] = [], open: Finding[] = [];
  const sources: Source[] = [];
  for (const h of hits) {
    const n = vault.notes.get(h.path) as NoteMeta;
    const raw = vault.readRaw(h.path);
    emit({ type: "tool", name: "Read", input: h.path, output: `${raw.length} Zeichen`, ok: true });
    const body = strip(raw);
    sources.push({ path: h.path, title: n.title, mtime: n.mtime });
    const sum = summarize(body);
    // Zitat = erste vollständige Zeile, die mit dem Zusammenfassungsanfang beginnt (wörtlich prüfbar)
    const srcLine = body.split("\n").find((l) => sum && l.includes(sum.slice(0, 30))) ?? "";
    if (sum && srcLine) {
      const f = { text: clip(plain(sum), 240), quote: srcLine.trim(), source: h.path };
      const isDec = /entscheidung|decision|adr/i.test(h.path) || String(n.props.type ?? "") === "decision";
      (isDec ? decisions : facts).push(f);
    }
    let c = 0;
    for (const l of body.split("\n")) {
      if (c >= 3) break;
      const t = l.trim();
      if (!t || t.startsWith("|") || t.startsWith("#") || t.length < 12) continue;
      if (OPEN_RE.test(t)) { open.push({ text: clip(plain(t.replace(/^[-*]\s*(\[ \]\s*)?/, "")), 220), quote: t, source: h.path }); c++; }
    }
  }
  // Verifikation: jedes Zitat muss wörtlich in der frischen Quelldatei stehen
  let verified = 0, failed = 0;
  for (const f of [...facts, ...decisions, ...open]) {
    try { vault.readRaw(f.source).includes(f.quote) ? verified++ : failed++; } catch { failed++; }
  }
  const link = (p: string) => `[[${p.replace(/\.md$/, "")}|${path.posix.basename(p, ".md")}]]`;
  const list = (xs: Finding[], none: string) => xs.length ? xs.map((f) => `- ${f.text} — ${link(f.source)}`).join("\n") : `_${none}_`;
  const recent = [...sources].sort((a, b) => b.mtime - a.mtime).slice(0, 5);
  const md = [
    `# ${clip(req, 90)}`,
    `**Umfang:** ${u.scope ?? "gesamtes Vault"} · **Suchbegriffe:** ${u.tokens.join(", ") || "–"} · **Gelesen:** ${sources.length} Notizen`,
    `## Kernaussagen\n${list(facts, "Keine passenden Kernaussagen gefunden.")}`,
    `## Entscheidungen\n${list(decisions, "Keine Entscheidungsnotizen im Treffer.")}`,
    `## Offene Punkte\n${list(open, "Keine offenen Punkte in den gelesenen Notizen erkannt.")}`,
    `## Zuletzt geändert\n${recent.map((s) => `- ${link(s.path)} — ${rel(s.mtime)}`).join("\n") || "_–_"}`,
    `## Quellen\n${sources.map((s) => `- ${link(s.path)}`).join("\n") || "_–_"}`,
    `---\n_Methode: extraktiv, ohne KI. ${verified} von ${verified + failed} Zitaten wörtlich in der Quelldatei verifiziert. Dies ist keine Bewertung, sondern ein Auszug; Aktualität laut Dateidatum._`,
  ].join("\n\n");
  const proposals = open.slice(0, 3).map((o) => ({ title: `Klären: ${clip(o.text, 90)}`, quote: o.quote, source: o.source }));
  return { markdown: md, sources, proposals, verified, failed };
}
