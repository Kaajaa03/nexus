// Live-Lage: welche Claude-Code-Sessions und Subagents arbeiten gerade, was tun sie, welche Vault-Notizen berühren sie.
// Rein lokal aus den Transkript-Dateien (nur der Schwanz jeder aktiven Datei). Keine Hooks nötig.
import fs from "node:fs";
import path from "node:path";

export type LiveStatus = "arbeitet" | "wartet" | "ruhig";
export interface LiveEvent { ts: number; tool: string; target: string }
export interface LiveSub { id: string; type: string; description: string; model: string; status: LiveStatus; finished: boolean; lastTs: number; events: LiveEvent[]; activity: number[] }
/** profile: Aktivität der letzten 15 min in 30 Buckets à 30 s (älteste zuerst); profileSpan: wie viele Sekunden davon aus dem gelesenen Transkript-Schwanz belegt sind (≤ 900). */
export interface LiveSession { id: string; project: string; title: string; name: string; model: string; status: LiveStatus; lastTs: number; outTokens: number; events: LiveEvent[]; activity: number[]; profile: number[]; profileSpan: number; subs: LiveSub[] }
export interface LiveReport { now: number; sessions: LiveSession[]; touches: { path: string; ts: number; tool: string; by: string }[] }

const TAIL = 300_000;
const SHOW_MS = 15 * 60_000;
const BUCKETS = 60;
const BUCKET_MS = 5000;
const PROFILE_MS = 15 * 60_000;
const PROFILE_BUCKETS = 30;

export const statusOf = (ageMs: number): LiveStatus => (ageMs < 20_000 ? "arbeitet" : ageMs < 180_000 ? "wartet" : "ruhig");

export function toVaultRel(file: string, vault: string): string | null {
  const norm = (p: string) => path.resolve(p).replace(/\\/g, "/");
  const f = norm(file), v = norm(vault).replace(/\/$/, "");
  const win = process.platform === "win32";
  const fc = win ? f.toLowerCase() : f, vc = win ? v.toLowerCase() : v;
  if (!fc.startsWith(vc + "/") || !f.endsWith(".md")) return null;
  return f.slice(v.length + 1);
}

export function bucketActivity(stamps: number[], now: number, buckets = BUCKETS, bucketMs = BUCKET_MS): number[] {
  const b = new Array<number>(buckets).fill(0);
  for (const t of stamps) {
    const age = now - t;
    if (age < 0 || age >= buckets * bucketMs) continue;
    b[buckets - 1 - Math.floor(age / bucketMs)]++;
  }
  return b;
}

function tailLines(file: string): string[] {
  const st = fs.statSync(file);
  const fd = fs.openSync(file, "r");
  try {
    const len = Math.min(st.size, TAIL);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    const lines = buf.toString("utf8").split("\n");
    if (st.size > len) lines.shift(); // erste Zeile ist angeschnitten
    return lines.filter(Boolean);
  } finally { fs.closeSync(fd); }
}

/** Prompt-Text einer Nutzerzeile (kein Werkzeug-Ergebnis, kein System-/Hook-Text); "" wenn keiner. */
export function userPromptText(j: any): string {
  const c = j?.message?.content;
  // Prompts kommen als Text oder als Blöcke (App-Hinweise als eigene <…>-Blöcke davor); Werkzeug-Ergebnisse haben keinen Text-Block
  const t = (typeof c === "string" ? c : Array.isArray(c)
    ? c.filter((b: any) => b?.type === "text" && typeof b.text === "string" && !b.text.trim().startsWith("<")).map((b: any) => b.text).join(" ")
    : "").trim();
  return t && !t.startsWith("<") && !t.startsWith("Stop hook") && !t.startsWith("[SYSTEM") && !t.startsWith("[Request interrupted") ? t : "";
}

interface Parsed { events: LiveEvent[]; stamps: number[]; title: string; name: string; model: string; out: number }
function parse(lines: string[], vault: string): Parsed & { touches: { path: string; ts: number; tool: string }[] } {
  const p: Parsed & { touches: { path: string; ts: number; tool: string }[] } = { events: [], stamps: [], title: "", name: "", model: "", out: 0, touches: [] };
  let lastPrompt = "";
  for (const l of lines) {
    // Sessionname (vom Nutzer oder der App vergeben) und letzter Prompt überstehen eine Kompaktierung, der Prompt-Text im Schwanz oft nicht
    if (l.includes('"type":"custom-title"') || l.includes('"type":"agent-name"') || l.includes('"type":"last-prompt"')) {
      try {
        const j = JSON.parse(l);
        if (typeof j.customTitle === "string") p.name = j.customTitle;
        else if (typeof j.agentName === "string" && !p.name) p.name = j.agentName;
        else if (typeof j.lastPrompt === "string") lastPrompt = j.lastPrompt;
      } catch { /* kaputte Zeile */ }
      continue;
    }
    if (!l.includes('"type":"user"') && !l.includes('"type":"assistant"')) continue;
    let j: any;
    try { j = JSON.parse(l); } catch { continue; }
    const ts = Date.parse(j.timestamp ?? "");
    if (j.type === "user" && !j.isSidechain && j.promptSource !== "system") {
      const t = userPromptText(j);
      if (t) p.title = t.replace(/\s+/g, " ").slice(0, 110);
    }
    if (j.type !== "assistant") continue;
    if (j.message?.model && j.message.model !== "<synthetic>") p.model = j.message.model;
    p.out += j.message?.usage?.output_tokens ?? 0;
    if (!Number.isFinite(ts)) continue;
    p.stamps.push(ts);
    for (const b of Array.isArray(j.message?.content) ? j.message.content : []) {
      if (b?.type !== "tool_use" || !b.name) continue;
      const i = b.input ?? {};
      const file: string | undefined = i.file_path ?? i.path ?? i.notebook_path;
      // Pfade bleiben fast ganz (die Halle kürzt sie selbst und zeigt den vollen Pfad als Tooltip); Befehle und Muster auf 90 Zeichen
      const raw = String(file ?? i.command ?? i.pattern ?? i.query ?? i.subagent_type ?? i.skill ?? i.description ?? "").replace(/\s+/g, " ");
      const target = file ? raw.slice(0, 300) : maskSecrets(raw).slice(0, 90); // erst schwärzen, dann kürzen (kein halbes Token im UI)
      p.events.push({ ts, tool: b.name, target });
      if (file) { const rel = toVaultRel(file, vault); if (rel) p.touches.push({ path: rel, ts, tool: b.name }); }
    }
  }
  if (!p.title && lastPrompt.trim()) p.title = lastPrompt.trim().replace(/\s+/g, " ").slice(0, 110);
  p.title = maskSecrets(p.title); // Prompts können Tokens enthalten
  return p;
}

/** Geheimnisse in Befehlstexten (Tokens, Passwörter, Schlüssel) schwärzen, bevor sie ins UI gehen. Muster bewusst großzügig. */
const SECRET_RES: [RegExp, string | ((m: string) => string)][] = [
  [/\b(authorization|proxy-authorization|x-api-key|x-auth-token)(\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?["']?[^\s"']+["']?/gi, "$1$2***"],
  [/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 ***"],
  [/--?(?:token|access-?token|auth-?token|password|passwd|pwd|secret|client-?secret|api-?key|apikey|key|pat)(?:=|\s+)(?:"[^"]*"|'[^']*'|\S+)/gi, (x: string) => `${x.match(/^--?[A-Za-z-]+/)![0]} ***`],
  [/\b([A-Za-z0-9_.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credential)[A-Za-z0-9_.-]*)(\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s"';&|]+)/gi, "$1$2***"],
  [/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-***"],
  [/\b(gh[pousr]_)[A-Za-z0-9]{16,}/g, "$1***"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "github_pat_***"],
  [/\b(xox[abprs]-)[A-Za-z0-9-]{10,}/g, "$1***"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "AKIA***"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, "eyJ***"],
  [/(:\/\/)[^\s/:@]+:[^\s/@]+@/g, "$1***@"],
];
export function maskSecrets(text: string): string {
  let t = text;
  for (const [re, to] of SECRET_RES) t = t.replace(re, to as never);
  return t;
}

const family = (m: string) => (/opus/i.test(m) ? "Opus" : /sonnet/i.test(m) ? "Sonnet" : /haiku/i.test(m) ? "Haiku" : m || "–");

export function* walk(dir: string, depth = 0): Generator<string> {
  if (depth > 4) return;
  let ents: fs.Dirent[] = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p, depth + 1);
    else if (e.name.endsWith(".jsonl")) yield p;
  }
}

export function scanLive(o: { transcriptsDir: string; vault: string; now?: number }): LiveReport {
  const now = o.now ?? Date.now();
  const mains = new Map<string, { file: string; mtime: number; size: number }>();
  const subsBy = new Map<string, { file: string; mtime: number; size: number }[]>();
  for (const f of walk(o.transcriptsDir)) {
    let st: fs.Stats; try { st = fs.statSync(f); } catch { continue; }
    if (now - st.mtimeMs > SHOW_MS) continue;
    const norm = f.replace(/\\/g, "/");
    const m = norm.match(/\/([^/]+)\/subagents\/[^/]+\.jsonl$/);
    if (m) { const key = norm.slice(0, norm.indexOf(`/${m[1]}/subagents/`)) + "/" + m[1]; (subsBy.get(key) ?? subsBy.set(key, []).get(key)!).push({ file: f, mtime: st.mtimeMs, size: st.size }); }
    else mains.set(norm.replace(/\.jsonl$/, ""), { file: f, mtime: st.mtimeMs, size: st.size });
  }
  const touches: LiveReport["touches"] = [];
  const projOf = (k: string) => path.basename(path.dirname(k));
  const sessions: LiveSession[] = [];
  const keys = new Set<string>([...mains.keys(), ...subsBy.keys()]);
  for (const key of keys) {
    const main = mains.get(key);
    const subs: LiveSub[] = [];
    // Profil über 15 min: nur belegt, soweit der gelesene Schwanz zurückreicht (große Dateien werden angeschnitten).
    const allStamps: number[] = [];
    let coveredFrom = now - PROFILE_MS;
    const cover = (size: number, stamps: number[]) => { if (size > TAIL) coveredFrom = Math.max(coveredFrom, stamps.length ? Math.min(...stamps) : now); };
    for (const s of subsBy.get(key) ?? []) {
      const pr = parse(tailLines(s.file), o.vault);
      allStamps.push(...pr.stamps); cover(s.size, pr.stamps);
      touches.push(...pr.touches.map((t) => ({ ...t, by: projOf(key) })));
      let meta: { agentType?: string; description?: string; model?: string; finished?: boolean } = {};
      try { meta = JSON.parse(fs.readFileSync(s.file.replace(/\.jsonl$/, ".meta.json"), "utf8")); } catch { /* ohne Meta */ }
      subs.push({
        id: path.basename(s.file, ".jsonl"), type: meta.agentType ?? "Subagent", description: maskSecrets(meta.description ?? ""), model: family(meta.model ?? pr.model),
        status: meta.finished ? "ruhig" : statusOf(now - s.mtime), finished: !!meta.finished, lastTs: s.mtime,
        events: pr.events.slice(-20).reverse(), activity: bucketActivity(pr.stamps, now),
      });
    }
    if (!main && !subs.length) continue;
    const pr = main ? parse(tailLines(main.file), o.vault) : null;
    if (pr) { touches.push(...pr.touches.map((t) => ({ ...t, by: projOf(key) }))); allStamps.push(...pr.stamps); cover(main!.size, pr.stamps); }
    const last = Math.max(main?.mtime ?? 0, ...subs.map((s) => s.lastTs));
    sessions.push({
      id: path.basename(key), project: path.basename(path.dirname(key)), title: pr ? pr.title || "(kein Prompt im gelesenen Ausschnitt)" : "(Subagents ohne Haupt-Transkript)", name: pr?.name ?? "", model: family(pr?.model ?? ""),
      status: statusOf(now - last), lastTs: last, outTokens: pr?.out ?? 0, events: (pr?.events ?? []).slice(-40).reverse(),
      profile: bucketActivity(allStamps, now, PROFILE_BUCKETS, PROFILE_MS / PROFILE_BUCKETS), profileSpan: Math.min(900, Math.round((now - coveredFrom) / 1000)),
      activity: bucketActivity([...(pr?.stamps ?? []), ...subs.flatMap((s) => s.activity.flatMap((n, i) => new Array<number>(n).fill(now - (BUCKETS - 1 - i) * BUCKET_MS - 1)))], now), subs,
    });
  }
  sessions.sort((a, b) => b.lastTs - a.lastTs);
  const seen = new Map<string, { path: string; ts: number; tool: string; by: string }>();
  for (const t of touches.sort((a, b) => b.ts - a.ts)) if (now - t.ts < SHOW_MS && !seen.has(t.path)) seen.set(t.path, t);
  return { now, sessions, touches: [...seen.values()] };
}
