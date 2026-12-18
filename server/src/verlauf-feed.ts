// Verlauf-Feed: mischt das append-only Audit-Log mit abgeleiteten Einträgen (Vault-Änderungen, Claude-Code-Sitzungen).
// Abgeleitete Einträge werden nie ins Audit geschrieben; sie entstehen bei jeder Abfrage neu.
import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import type { AuditEntry } from "./audit.ts";
import { weekSummary, type WeekNote, type WeekTask } from "./week-summary.ts";
import { maskSecrets, userPromptText, walk } from "./live.ts";

export interface FeedEntry extends AuditEntry { derived?: true }
export interface SessionInfo { id: string; project: string; start: number; prompt: string; prompts: number }

export const FEED_LIMIT = 1000;
const DAY = 86400000;
const MAX_FILE = 50_000_000;

export function buildFeed(o: { audit: AuditEntry[]; notes: { path: string; title: string; mtime: number }[]; sessions: SessionInfo[]; now: number; days: number }): FeedEntry[] {
  const since = o.now - o.days * DAY;
  const out: FeedEntry[] = o.audit.filter((e) => e.t >= since);
  const seen = new Set<string>();
  for (const n of [...o.notes].sort((a, b) => b.mtime - a.mtime)) {
    if (n.mtime < since || seen.has(n.path)) continue; // letzte mtime je Notiz
    seen.add(n.path);
    out.push({ t: n.mtime, kind: "vault", what: `Notiz geändert: ${n.title}`, target: n.path, derived: true });
  }
  for (const s of o.sessions) {
    if (s.start < since) continue;
    const what = s.prompt.length > 120 ? `${s.prompt.slice(0, 119)}…` : s.prompt;
    out.push({ t: s.start, kind: "sitzung", what: what || "(kein Prompt)", target: s.id, detail: `${s.project} · ${s.prompts} ${s.prompts === 1 ? "Prompt" : "Prompts"}`, derived: true });
  }
  return out.sort((a, b) => b.t - a.t).slice(0, FEED_LIMIT);
}

/** Liest eine Transkript-Datei: Start, erster Nutzer-Prompt, Anzahl Prompts. Nur Prompt-Text, nie Werkzeug-Ergebnisse. */
export function parseSession(text: string, id: string, project: string): SessionInfo | null {
  let start = NaN, first = "", prompts = 0;
  for (const l of text.split("\n")) {
    if (!l.includes('"type":"user"')) continue;
    let j: any;
    try { j = JSON.parse(l); } catch { continue; }
    if (j.type !== "user" || j.isSidechain || j.promptSource === "system") continue;
    const ts = Date.parse(j.timestamp ?? "");
    const t = userPromptText(j);
    if (!t) continue;
    prompts++;
    if (!first) { first = maskSecrets(t.replace(/\s+/g, " ")); if (Number.isFinite(ts)) start = ts; }
  }
  return prompts && Number.isFinite(start) ? { id, project, start, prompt: first, prompts } : null;
}

const fileCache = new Map<string, { mtime: number; size: number; info: SessionInfo | null }>();
let listCache: { at: number; key: string; items: SessionInfo[] } | null = null;

/** Sitzungen mit Aktivität seit `since`; pro Datei nach mtime/size gecacht, Gesamtergebnis 30 s. */
export function scanSessions(o: { transcriptsDir: string; since: number; now?: number; ttlMs?: number }): SessionInfo[] {
  const now = o.now ?? Date.now();
  const key = `${o.transcriptsDir}|${Math.floor(o.since / 60000)}`;
  if (listCache && listCache.key === key && now - listCache.at < (o.ttlMs ?? 30000)) return listCache.items;
  const items: SessionInfo[] = [];
  for (const f of walk(o.transcriptsDir)) {
    if (!f.endsWith(".jsonl") || /[\\/]subagents[\\/]/.test(f)) continue;
    let st: fs.Stats; try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < o.since || st.size > MAX_FILE) continue;
    let c = fileCache.get(f);
    if (!c || c.mtime !== st.mtimeMs || c.size !== st.size) {
      let info: SessionInfo | null = null;
      try {
        const rel = path.relative(o.transcriptsDir, f).split(path.sep);
        info = parseSession(fs.readFileSync(f, "utf8"), path.basename(f, ".jsonl"), rel.length > 1 ? rel[0] : path.basename(path.dirname(f)));
      } catch { /* unlesbar: überspringen */ }
      c = { mtime: st.mtimeMs, size: st.size, info };
      fileCache.set(f, c);
    }
    if (c.info) items.push(c.info);
  }
  listCache = { at: now, key, items };
  return items;
}

/** GET /api/verlauf/week: Kennzahlen „Diese Woche“ samt Vorwoche (nur lesend). */
export function registerVerlaufWeek(app: Hono, d: { tasks: () => Iterable<WeekTask>; notes: () => Iterable<WeekNote> }): void {
  app.get("/api/verlauf/week", (c) => c.json(weekSummary([...d.tasks()], [...d.notes()], Date.now())));
}
