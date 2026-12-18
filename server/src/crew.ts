// Mannschaft: lokale Claude-Code-Agents (Definitionen + Nutzung aus den Subagent-Transkripten, 30 Tage).
// Liest nur: Agents-Ordner, <projekt>/<session>/subagents/*.jsonl + *.meta.json und den Live-Bericht. Eigener Cache (Version!).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { maskSecrets, type LiveReport } from "./live.ts";

export interface CrewDef { name: string; description: string; model: string | null; tools: string[]; file: string }
export interface CrewRun { id: string; ts: number; durationMs: number | null; description: string; model: string; session: string; project: string; outTokens: number }
export interface CrewNow { id: string; description: string; model: string; status: "arbeitet" | "wartet"; lastTs: number; session: string; project: string }
export interface CrewHint { agent: string; count: number; evidence: string; last: number }
export interface CrewAgent {
  name: string; defined: boolean; description: string; model: string | null; tools: string[];
  uses: number; lastTs: number | null; medianDurationMs: number | null; outTokens: number; inTokens: number;
  models: { model: string; uses: number }[];
  runs: CrewRun[]; now: CrewNow[]; opusUses: number; hint: CrewHint | null;
}
export interface CrewReport {
  generatedAt: number; windowDays: number;
  dir: { path: string; exists: boolean; note: string | null };
  agents: CrewAgent[];
  totals: { defined: number; uses: number; running: number };
  hints: CrewHint[];
}

export interface SubSummary {
  id: string; session: string; project: string; type: string; description: string; metaModel: string;
  firstTs: number; lastTs: number; models: Record<string, number>; inTokens: number; outTokens: number;
}

const WINDOW_DAYS = 30;
const MAX_RUNS = 8;
const DESC_MAX = 160;
const ARCH_RE = /architect|architekt|design/i;

export const family = (m: string): string => (/opus/i.test(m) ? "Opus" : /sonnet/i.test(m) ? "Sonnet" : /haiku/i.test(m) ? "Haiku" : m || "–");

/** Frontmatter (--- … ---) einer Agent-Datei; ohne gültigen Namen wird die Datei übersprungen. */
export function parseAgent(text: string, file: string): CrewDef | null {
  const m = text.replace(/^﻿/, "").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const fm: Record<string, string | string[]> = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const k = lines[i].match(/^([A-Za-z_-]+):\s*(.*)$/);
    if (!k) continue;
    const key = k[1].toLowerCase(), val = k[2].trim();
    const block = /^[>|][+-]?\d*$/.test(val);
    if (block || val === "") {
      // Block-Scalar (>- , |) oder YAML-Liste: eingerückte Folgezeilen einsammeln
      const rest: string[] = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || (block && lines[i + 1].trim() === "") || (!block && /^-\s/.test(lines[i + 1])))) rest.push(lines[++i]);
      if (block) fm[key] = rest.map((x) => x.trim()).filter(Boolean).join(" ");
      else if (rest.length && rest.every((x) => /^\s*-\s/.test(x))) fm[key] = rest.map((x) => x.replace(/^\s*-\s*/, "").trim().replace(/^["']|["']$/g, "")).filter(Boolean);
      else fm[key] = rest.map((x) => x.trim()).join(" ");
    } else fm[key] = val.replace(/^["']|["']$/g, "");
  }
  const str = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(", ") : v ?? "");
  const name = str(fm.name) || path.basename(file, ".md");
  if (!name) return null;
  const d = maskSecrets(str(fm.description)).replace(/\\n/g, " ").replace(/\s+/g, " ").trim();
  return {
    name, description: d.length > DESC_MAX ? d.slice(0, DESC_MAX - 1).trimEnd() + "…" : d,
    model: str(fm.model) || null, tools: (Array.isArray(fm.tools) ? fm.tools : str(fm.tools).split(",")).map((t) => t.trim()).filter(Boolean), file,
  };
}

export function readDefs(dir: string): { defs: CrewDef[]; exists: boolean } {
  let names: string[];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith(".md")).sort(); } catch { return { defs: [], exists: false }; }
  const defs: CrewDef[] = [];
  for (const n of names) {
    try { const d = parseAgent(fs.readFileSync(path.join(dir, n), "utf8"), path.join(dir, n)); if (d) defs.push(d); } catch { /* unlesbare Datei */ }
  }
  return { defs, exists: true };
}

type SubMeta = { agentType?: string; description?: string; model?: string };
const newSub = (meta: SubMeta, id: string, session: string, project: string): SubSummary =>
  ({ id, session, project, type: meta.agentType || "Subagent", description: maskSecrets((meta.description ?? "").replace(/\s+/g, " ").trim()), metaModel: meta.model ?? "", firstTs: 0, lastTs: 0, models: {}, inTokens: 0, outTokens: 0 });

/** Eine Transkriptzeile in die Zusammenfassung einrechnen. Kaputte Zeilen werden übersprungen. */
function addLine(s: SubSummary, l: string): void {
  if (!l.includes('"type":"assistant"') && !l.includes('"type":"user"')) return;
  let j: any;
  try { j = JSON.parse(l); } catch { return; }
  if (j.type !== "assistant" && j.type !== "user") return;
  const ts = Date.parse(j.timestamp ?? "");
  if (Number.isFinite(ts)) { if (!s.firstTs || ts < s.firstTs) s.firstTs = ts; if (ts > s.lastTs) s.lastTs = ts; }
  if (j.type !== "assistant") return;
  const m = j.message ?? {};
  if (!m.model || m.model === "<synthetic>") return;
  s.models[m.model] = (s.models[m.model] ?? 0) + 1;
  s.inTokens += (m.usage?.input_tokens ?? 0) + (m.usage?.cache_creation_input_tokens ?? 0);
  s.outTokens += m.usage?.output_tokens ?? 0;
}

/** Eine Subagent-Datei: Zeitspanne, Modelle (tatsächlich aus den Antworten), Tokens. */
export function summarizeSub(lines: Iterable<string>, meta: SubMeta, id: string, session: string, project: string): SubSummary {
  const s = newSub(meta, id, session, project);
  for (const l of lines) addLine(s, l);
  return s;
}

function* walkSubs(dir: string, depth = 0): Generator<string> {
  if (depth > 4) return;
  let ents: fs.Dirent[] = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walkSubs(p, depth + 1);
    else if (e.name.endsWith(".jsonl") && path.basename(dir) === "subagents") yield p;
  }
}

async function summarizeFile(f: string): Promise<SubSummary> {
  let meta: { agentType?: string; description?: string; model?: string } = {};
  try { meta = JSON.parse(fs.readFileSync(f.replace(/\.jsonl$/, ".meta.json"), "utf8")); } catch { /* ohne Meta */ }
  const sessDir = path.dirname(path.dirname(f));
  const rl = readline.createInterface({ input: fs.createReadStream(f, { encoding: "utf8" }), crlfDelay: Infinity });
  const s = newSub(meta, path.basename(f, ".jsonl"), path.basename(sessDir), path.basename(path.dirname(sessDir)));
  for await (const l of rl) addLine(s, l);
  return s;
}

// Bei Änderungen an der Auswertung die Version erhöhen, sonst liefert der Cache alte Zusammenfassungen.
const CACHE_VERSION = 2;
type Cache = Record<string, { size: number; mtime: number; sum: SubSummary }>;

/** Subagent-Transkripte der letzten 30 Tage; unveränderte Dateien kommen aus dem Cache. */
export async function scanSubs(opts: { transcriptsDir: string; cacheFile: string; now?: number }): Promise<SubSummary[]> {
  const now = opts.now ?? Date.now();
  const cutoff = now - WINDOW_DAYS * 86400000;
  let cache: Cache = {};
  try { const c = JSON.parse(fs.readFileSync(opts.cacheFile, "utf8")) as { v?: number; files?: Cache }; if (c.v === CACHE_VERSION && c.files) cache = c.files; } catch { /* kein Cache */ }
  const next: Cache = {};
  let dirty = false;
  const out: SubSummary[] = [];
  for (const f of walkSubs(opts.transcriptsDir)) {
    let st: fs.Stats;
    try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < cutoff) continue;
    const hit = cache[f];
    const fresh = !(hit && hit.size === st.size && hit.mtime === st.mtimeMs);
    const sum = fresh ? await summarizeFile(f).catch(() => null) : hit.sum;
    if (!sum) continue;
    if (fresh) dirty = true;
    next[f] = { size: st.size, mtime: st.mtimeMs, sum };
    out.push(sum);
  }
  if (Object.keys(next).length !== Object.keys(cache).length) dirty = true; // Dateien weggefallen
  if (dirty) try { fs.mkdirSync(path.dirname(opts.cacheFile), { recursive: true }); fs.writeFileSync(opts.cacheFile, JSON.stringify({ v: CACHE_VERSION, files: next })); } catch { /* Cache ist optional */ }
  return out;
}

/** Median statt Mittelwert: fortgesetzte (wieder aufgeweckte) Subagents haben sehr lange Spannen und würden das Ø verzerren. */
const median = (a: number[]): number | null => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); const m = b.length >> 1; return Math.round(b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2); };
const topModel = (s: SubSummary): string => {
  const e = Object.entries(s.models).sort((a, b) => b[1] - a[1])[0];
  return family(e ? e[0] : s.metaModel);
};
const dayStr = (ts: number) => new Date(ts).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });

/** Definitionen, Nutzung und Live-Lage zu einem Bericht verbinden und die Regel „Opus nur Architektur/Design“ prüfen. */
export function buildCrew(o: { defs: CrewDef[]; dirPath: string; dirExists: boolean; subs: SubSummary[]; live: LiveReport | null; now?: number }): CrewReport {
  const now = o.now ?? Date.now();
  const cutoff = now - WINDOW_DAYS * 86400000;
  const byType = new Map<string, SubSummary[]>();
  for (const s of o.subs) if (s.lastTs >= cutoff) (byType.get(s.type) ?? byType.set(s.type, []).get(s.type)!).push(s);
  const nowBy = new Map<string, CrewNow[]>();
  for (const ses of o.live?.sessions ?? []) for (const sub of ses.subs) {
    if (sub.finished || sub.status === "ruhig") continue;
    (nowBy.get(sub.type) ?? nowBy.set(sub.type, []).get(sub.type)!).push({ id: sub.id, description: sub.description, model: sub.model, status: sub.status as "arbeitet" | "wartet", lastTs: sub.lastTs, session: ses.id, project: ses.project });
  }
  const names = new Set<string>([...o.defs.map((d) => d.name), ...byType.keys(), ...nowBy.keys()]);
  const agents: CrewAgent[] = [];
  for (const name of names) {
    const def = o.defs.find((d) => d.name === name);
    const subs = (byType.get(name) ?? []).slice().sort((a, b) => b.lastTs - a.lastTs);
    const durs = subs.filter((s) => s.firstTs && s.lastTs > s.firstTs).map((s) => s.lastTs - s.firstTs);
    const mc = new Map<string, number>();
    for (const s of subs) { const m = topModel(s); mc.set(m, (mc.get(m) ?? 0) + 1); }
    const opus = subs.filter((s) => topModel(s) === "Opus");
    const allowed = ARCH_RE.test(name) || ARCH_RE.test(def?.description ?? "");
    const hint: CrewHint | null = opus.length && !allowed ? {
      agent: name, count: opus.length, last: opus[0].lastTs,
      evidence: maskSecrets(`${opus.length} von ${subs.length} Einsätzen mit Opus in 30 Tagen (zuletzt ${dayStr(opus[0].lastTs)}${opus[0].description ? `: „${opus[0].description.slice(0, 60)}“` : ""}); Regel: Opus nur für Architektur/Design.`),
    } : null;
    agents.push({
      name, defined: !!def, description: def?.description ?? "", model: def?.model ?? null, tools: def?.tools ?? [],
      uses: subs.length, lastTs: subs[0]?.lastTs ?? null, medianDurationMs: median(durs),
      outTokens: subs.reduce((a, s) => a + s.outTokens, 0), inTokens: subs.reduce((a, s) => a + s.inTokens, 0),
      models: [...mc.entries()].sort((a, b) => b[1] - a[1]).map(([model, uses]) => ({ model, uses })),
      runs: subs.slice(0, MAX_RUNS).map((s) => ({ id: s.id, ts: s.lastTs, durationMs: s.firstTs && s.lastTs > s.firstTs ? s.lastTs - s.firstTs : null, description: s.description, model: topModel(s), session: s.session, project: s.project, outTokens: s.outTokens })),
      now: nowBy.get(name) ?? [], opusUses: opus.length, hint,
    });
  }
  // Definierte zuerst (alphabetisch), danach nur genutzte nach Einsätzen
  agents.sort((a, b) => (a.defined === b.defined ? (a.defined ? a.name.localeCompare(b.name) : b.uses - a.uses || a.name.localeCompare(b.name)) : a.defined ? -1 : 1));
  const hints = agents.map((a) => a.hint).filter((h): h is CrewHint => !!h);
  return {
    generatedAt: now, windowDays: WINDOW_DAYS,
    dir: { path: o.dirPath, exists: o.dirExists, note: o.dirExists ? (o.defs.length ? null : "Agents-Ordner ist leer.") : "Agents-Ordner nicht gefunden (claudeAgentsDir in nexus.config.json setzen)." },
    agents,
    totals: { defined: o.defs.length, uses: agents.reduce((a, x) => a + x.uses, 0), running: agents.reduce((a, x) => a + x.now.length, 0) },
    hints,
  };
}

export async function crewReport(o: { agentsDir: string; transcriptsDir: string; cacheFile: string; live: LiveReport | null; now?: number }): Promise<CrewReport> {
  const { defs, exists } = readDefs(o.agentsDir);
  const subs = await scanSubs({ transcriptsDir: o.transcriptsDir, cacheFile: o.cacheFile, now: o.now });
  return buildCrew({ defs, dirPath: o.agentsDir, dirExists: exists, subs, live: o.live, now: o.now });
}
