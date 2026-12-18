// Detailansicht einer vergangenen Claude-Code-Sitzung: reine Funktion über den Transkript-Text + sicherer Dateizugriff.
// Gibt nur Nutzer-Prompts (geschwärzt, gekürzt), Werkzeug-Zähler und Token-Summen aus, nie Werkzeug-Ergebnisse oder Dateiinhalte.
import fs from "node:fs";
import path from "node:path";
import { maskSecrets, userPromptText, walk } from "./live.ts";
import { costOf, type Price, type Usage } from "./pricing.ts";

export interface SessionDetail {
  id: string; project: string; started: number; ended: number; durationMs: number;
  prompts: { t: number; text: string }[];
  tools: { name: string; count: number; failed: number }[];
  models: { model: string; out: number; in: number; cacheRead: number; cacheCreate: number; costUsd: number | null }[];
  costUsd: number | null; turns: number;
}

export const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_FILE = 50_000_000;
const MAX_PROMPTS = 300;
const family = (m: string) => (/opus/i.test(m) ? "Opus" : /sonnet/i.test(m) ? "Sonnet" : /haiku/i.test(m) ? "Haiku" : m || "–");

export function sessionDetail(text: string, id: string, project: string, prices: Record<string, Price>): SessionDetail {
  const prompts: SessionDetail["prompts"] = [];
  const tools = new Map<string, { count: number; failed: number }>();
  const names = new Map<string, string>();
  const usage = new Map<string, Usage>();
  let first = Infinity, last = -Infinity;
  for (const l of text.split("\n")) {
    if (!l.includes('"type":"user"') && !l.includes('"type":"assistant"')) continue;
    let j: any;
    try { j = JSON.parse(l); } catch { continue; }
    const t = Date.parse(j.timestamp ?? "");
    if (Number.isFinite(t)) { first = Math.min(first, t); last = Math.max(last, t); }
    if (j.type === "user") {
      const c = j.message?.content;
      if (Array.isArray(c)) for (const b of c) {
        if (b?.type !== "tool_result" || !b.is_error) continue;
        const e = tools.get(names.get(b.tool_use_id) ?? "unbekannt") ?? tools.set(names.get(b.tool_use_id) ?? "unbekannt", { count: 0, failed: 0 }).get(names.get(b.tool_use_id) ?? "unbekannt")!;
        e.failed++;
      }
      if (j.isSidechain || j.promptSource === "system") continue;
      const p = userPromptText(j);
      if (p && Number.isFinite(t) && prompts.length < MAX_PROMPTS) prompts.push({ t, text: maskSecrets(p).slice(0, 500) });
    } else if (j.type === "assistant") {
      const m = j.message ?? {};
      if (m.model !== "<synthetic>") {
        const f = family(m.model ?? ""), u = m.usage ?? {};
        const a = usage.get(f) ?? usage.set(f, { in: 0, out: 0, cacheRead: 0, cacheCreate: 0 }).get(f)!;
        a.in += u.input_tokens ?? 0; a.out += u.output_tokens ?? 0; a.cacheRead += u.cache_read_input_tokens ?? 0; a.cacheCreate += u.cache_creation_input_tokens ?? 0;
      }
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b?.type !== "tool_use" || !b.name) continue;
        if (b.id) names.set(b.id, b.name);
        const e = tools.get(b.name) ?? tools.set(b.name, { count: 0, failed: 0 }).get(b.name)!;
        e.count++;
      }
    }
  }
  const models = [...usage].map(([model, u]) => ({ model, ...u, costUsd: costOf(model, u, prices) })).sort((a, b) => b.out - a.out);
  const costs = models.map((m) => m.costUsd).filter((x): x is number => x !== null);
  const started = Number.isFinite(first) ? first : 0, ended = Number.isFinite(last) ? last : started;
  return {
    id, project, started, ended, durationMs: ended - started, prompts,
    tools: [...tools].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    models, costUsd: costs.length ? costs.reduce((a, b) => a + b, 0) : null, turns: prompts.length,
  };
}

/** Sucht die Haupt-Transkriptdatei zur ID unter dir (nie Subagents); null bei ungültiger ID oder keinem Treffer. */
export function findSessionFile(dir: string, id: string): string | null {
  if (!SESSION_ID_RE.test(id)) return null;
  const root = path.resolve(dir);
  for (const f of walk(root)) {
    if (path.basename(f) !== `${id}.jsonl` || /[\\/]subagents[\\/]/.test(f)) continue;
    const rel = path.relative(root, path.resolve(f));
    if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
    return f;
  }
  return null;
}

export function readSessionDetail(dir: string, id: string, prices: Record<string, Price>): SessionDetail | null {
  const f = findSessionFile(dir, id);
  if (!f) return null;
  const st = fs.statSync(f);
  if (st.size > MAX_FILE) return null;
  const rel = path.relative(path.resolve(dir), path.resolve(f)).split(path.sep);
  return sessionDetail(fs.readFileSync(f, "utf8"), id, rel.length > 1 ? rel[0] : path.basename(path.dirname(f)), prices);
}
