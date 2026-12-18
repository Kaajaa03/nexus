// AI-Coach: wertet echte Claude-Code-Transkripte (JSONL) lokal aus und leitet nachvollziehbare Tipps ab.
// Jeder Tipp trägt seine Belege (Zahlen). Der Coach liest nur, schreibt nichts außer seinem Cache und sendet nichts nach außen.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { costOf, type Price, type Usage } from "./pricing.ts";

export interface ModelUse { in: number; out: number; cacheRead: number; cacheCreate: number; msgs: number }
export interface FileSummary {
  sessionId: string; project: string; firstTs: string; lastTs: string;
  prompts: { ts: string; text: string }[];
  models: Record<string, ModelUse>;
  tools: Record<string, number>; skills: Record<string, number>; agents: Record<string, number>;
  errors: Record<string, number>; // Werkzeugname -> fehlgeschlagene Aufrufe (tool_result mit is_error)
  bashRaw: number; // Bash-Aufrufe, die nur cat/grep/find/ls/head/tail/wc ausführen
  assistantMsgs: number;
  days: Record<string, number>; // YYYY-MM-DD -> Output-Tokens
}
export interface Tip { id: string; title: string; severity: "hoch" | "mittel" | "niedrig"; evidence: string[]; why: string; action: string; draft?: string; savingUsd?: number }
export interface CoachReport {
  generatedAt: string; windowDays: number;
  scanned: { files: number; bytes: number };
  totals: { sessions: number; prompts: number; outTokens: number; inTokens: number; cacheShare: number; costUsd: number | null };
  byModel: { model: string; out: number; share: number; costUsd: number | null }[];
  perDay: { day: string; out: number }[];
  tools: { name: string; count: number }[];
  skills: { used: { name: string; count: number }[]; unused: string[] };
  tips: Tip[];
  good: string[];
}

const WINDOW_DAYS = 30;
/** Zielanteil von Opus an den Output-Tokens für die Ersparnisschätzung. */
export const OPUS_TARGET_SHARE = 0.15;
const SYSTEM_START = ["<task-notification", "<system-reminder", "Stop hook feedback", "This session is being continued", "[SYSTEM", "Another Claude session", "<command-", "Caveat:", "Base directory for this skill", "Launching skill", "<local-command"];
const MACHINE_ORIGINS = new Set(["task_notification", "peer", "host_synthetic"]);

const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** Eine Transkript-Datei (JSONL-Zeilen) zu einer kompakten Zusammenfassung verdichten. Kaputte Zeilen werden übersprungen. */
export function summarizeLines(lines: Iterable<string>, project = ""): FileSummary {
  const s: FileSummary = { sessionId: "", project, firstTs: "", lastTs: "", prompts: [], models: {}, tools: {}, skills: {}, agents: {}, errors: {}, bashRaw: 0, assistantMsgs: 0, days: {} };
  const toolNames = new Map<string, string>(); // tool_use_id -> Werkzeugname (für Fehlerzuordnung)
  for (const line of lines) {
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"')) continue;
    let j: any;
    try { j = JSON.parse(line); } catch { continue; }
    if (j.isSidechain || (j.type !== "user" && j.type !== "assistant")) continue;
    if (j.sessionId && !s.sessionId) s.sessionId = j.sessionId;
    const ts: string = j.timestamp ?? "";
    if (ts) { if (!s.firstTs || ts < s.firstTs) s.firstTs = ts; if (ts > s.lastTs) s.lastTs = ts; }

    if (j.type === "user") {
      if (j.promptSource === "system" || MACHINE_ORIGINS.has(j.turnOrigin)) continue;
      const c = j.message?.content;
      if (Array.isArray(c)) for (const b of c) { // fehlgeschlagene Werkzeug-Aufrufe zählen (Ergebnisblöcke mit is_error)
        if (b?.type !== "tool_result" || !b.is_error) continue;
        bump(s.errors, toolNames.get(b.tool_use_id) ?? "unbekannt");
      }
      let text = "";
      if (typeof c === "string") text = c;
      else if (Array.isArray(c) && !c.some((b: any) => b?.type === "tool_result")) text = c.filter((b: any) => b?.type === "text").map((b: any) => b.text).join("\n");
      text = text.replace(/\[Image: [^\]]*\]/g, "").trim(); // eingefügte Bilder sind Anhänge, kein Prompt-Text
      if (!text || SYSTEM_START.some((p) => text.startsWith(p))) continue;
      s.prompts.push({ ts, text: text.slice(0, 300) });
    } else {
      s.assistantMsgs++;
      const m = j.message ?? {};
      const model: string = m.model ?? "unbekannt";
      const u = m.usage ?? {};
      const mu = (s.models[model] ??= { in: 0, out: 0, cacheRead: 0, cacheCreate: 0, msgs: 0 });
      mu.in += u.input_tokens ?? 0; mu.out += u.output_tokens ?? 0; mu.cacheRead += u.cache_read_input_tokens ?? 0; mu.cacheCreate += u.cache_creation_input_tokens ?? 0; mu.msgs++;
      if (ts) bump(s.days, ts.slice(0, 10), u.output_tokens ?? 0);
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b?.type !== "tool_use" || !b.name) continue;
        if (b.id) toolNames.set(b.id, b.name);
        if (b.name === "Bash" && typeof b.input?.command === "string" && /^(cat|head|tail|grep|rg|find|ls|wc)\b/.test(b.input.command.trim())) s.bashRaw++;
        bump(s.tools, b.name);
        if (b.name === "Skill" && b.input?.skill) bump(s.skills, String(b.input.skill));
        if ((b.name === "Agent" || b.name === "Task") && b.input?.subagent_type) bump(s.agents, String(b.input.subagent_type));
      }
    }
  }
  return s;
}

function totalCost(u: Record<string, Usage>, prices: Record<string, Price>): number | null {
  const c = Object.keys(u).map((k) => costOf(k, u[k], prices)).filter((x): x is number => x !== null);
  return c.length ? c.reduce((a, b) => a + b, 0) : null;
}
const norm = (t: string) => t.toLowerCase().replace(/[0-9]+/g, "#").replace(/\s+/g, " ").trim().slice(0, 40);
const pct = (x: number) => `${Math.round(x * 100)} %`;
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mio` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const family = (m: string) => (/opus/i.test(m) ? "Opus" : /sonnet/i.test(m) ? "Sonnet" : /haiku/i.test(m) ? "Haiku" : m);
/** Lesbarer Skill-Name aus Prompt-Text (max. 4 Wörter), für eindeutige Entwurfs-Namen je Prompt-Muster. */
const slugify = (t: string) => t.toLowerCase().replace(/[äöüß]/g, (c) => ({ "ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss" })[c] ?? c).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").split("-").filter(Boolean).slice(0, 4).join("-");

export function buildReport(all: FileSummary[], now: number, installedSkills: string[], scanned = { files: 0, bytes: 0 }, prices: Record<string, Price> = {}): CoachReport {
  const since = now - WINDOW_DAYS * 86400000;
  const fsum = all.filter((f) => f.lastTs && Date.parse(f.lastTs) >= since);
  const usageBy: Record<string, Usage> = {};
  const byModelRaw: Record<string, number> = {}, tools: Record<string, number> = {}, skills: Record<string, number> = {}, perDay: Record<string, number> = {};
  let inT = 0, outT = 0, cacheRead = 0, cacheCreate = 0, prompts = 0;
  for (const f of fsum) {
    prompts += f.prompts.length;
    for (const [m, u] of Object.entries(f.models)) { bump(byModelRaw, family(m), u.out); const ub = (usageBy[family(m)] ??= { in: 0, out: 0, cacheRead: 0, cacheCreate: 0 }); ub.in += u.in; ub.out += u.out; ub.cacheRead += u.cacheRead; ub.cacheCreate += u.cacheCreate; inT += u.in; outT += u.out; cacheRead += u.cacheRead; cacheCreate += u.cacheCreate; }
    for (const [k, v] of Object.entries(f.tools)) bump(tools, k, v);
    for (const [k, v] of Object.entries(f.skills)) bump(skills, k, v);
    for (const [d, v] of Object.entries(f.days)) if (Date.parse(d) >= since - 86400000) bump(perDay, d, v);
  }
  const cacheShare = cacheRead + inT + cacheCreate > 0 ? cacheRead / (cacheRead + inT + cacheCreate) : 0;
  const unused = installedSkills.filter((s) => !skills[s]).sort();

  const tips: Tip[] = [];
  const opus = byModelRaw["Opus"] ?? 0;
  if (outT >= 50000 && opus / outT >= 0.25) {
    // Ersparnis (30 Tage): Sinkt der Opus-Anteil s auf OPUS_TARGET_SHARE, wandert der Bruchteil f = 1 - Ziel/s der Opus-Nutzung
    // (alle Token-Arten anteilig) auf Sonnet. Ersparnis = f * (Kosten(Opus-usage) - Kosten(dieselbe usage zu Sonnet-Preisen)).
    // Ohne Preise für beide Familien oder bei Differenz <= 0 kein Wert. Weitere Tipps (z. B. Werkzeug-Fehler) haben keine
    // Kosten pro Runde in den Daten und bekommen bewusst keinen Wert.
    const ou = usageBy["Opus"];
    const cO = ou ? costOf("Opus", ou, prices) : null, cS = ou ? costOf("Sonnet", ou, prices) : null;
    const saving = cO != null && cS != null && cO > cS ? (1 - OPUS_TARGET_SHARE / (opus / outT)) * (cO - cS) : undefined;
    tips.push({
      ...(saving != null ? { savingUsd: saving } : {}),
      id: "opus-share", title: "Opus nur gezielt einsetzen", severity: opus / outT >= 0.5 ? "hoch" : "mittel",
      evidence: [`Opus-Anteil an den Antwort-Tokens: ${pct(opus / outT)} (${short(opus)} von ${short(outT)})`],
      why: "Opus ist das teuerste Modell. Für Suchen, Zusammenfassen, Boilerplate und Reviews reichen Haiku oder Sonnet.",
      action: "Standardmodell auf Sonnet lassen, Opus nur für Architektur und Design (Subagent mit explizitem Modell).",
    });
  }

  const groups = new Map<string, { n: number; sessions: Set<string>; sample: string }>();
  for (const f of fsum) for (const p of f.prompts) {
    if (p.text.length < 25) continue; // kurze Floskeln („Versuch es noch einmal“) sind kein Skill-Kandidat
    const k = norm(p.text);
    const g = groups.get(k) ?? { n: 0, sessions: new Set<string>(), sample: p.text };
    g.n++; g.sessions.add(f.sessionId || f.firstTs); groups.set(k, g);
  }
  const rep = [...groups.values()].filter((g) => g.n >= 3 && g.sessions.size >= 2).sort((a, b) => b.n - a.n).slice(0, 3);
  for (const [i, g] of rep.entries()) {
    const name = slugify(g.sample) || "wiederkehrende-aufgabe";
    tips.push({
      id: i === 0 ? "repeat-prompts" : `repeat-prompts-${i + 1}`,
      title: `Wiederkehrender Prompt als Skill: „${g.sample.slice(0, 50).replace(/\s+/g, " ")}…“`,
      severity: g.n >= 8 ? "hoch" : "mittel",
      evidence: [`${g.n}× in ${g.sessions.size} Sessions: „${g.sample.slice(0, 70).replace(/\s+/g, " ")}“`],
      why: "Was du immer wieder fast gleich schreibst, gehört in einen Skill oder Slash-Befehl: weniger Tippen, gleichbleibende Qualität.",
      action: "Entwurf prüfen, als SKILL.md unter ~/.claude/skills/<name>/ ablegen und anpassen.",
      draft: `---\nname: ${name}\ndescription: ${g.sample.slice(0, 80).replace(/\s+/g, " ")} (Entwurf vom NEXUS-Coach, bitte schärfen)\n---\n\n# SKILL: wiederkehrende Aufgabe\n\nTrigger: Du schreibst sinngemäß: „${g.sample.slice(0, 120).replace(/\s+/g, " ")}“\n\n## Vorgehen\n1. (Schritte hier festhalten, die du jedes Mal anweist)\n2. Ergebnis kurz berichten.\n`,
    });
  }

  const noDelegation = fsum.filter((f) => (f.tools.Read ?? 0) + (f.tools.Grep ?? 0) + (f.tools.Glob ?? 0) >= 25 && !f.tools.Agent && !f.tools.Task).length;
  if (noDelegation >= 3) {
    tips.push({
      id: "no-subagents", title: "Lese- und Suchaufgaben an günstige Subagents delegieren", severity: "mittel",
      evidence: [`${noDelegation} Sessions mit mindestens 25 Lese-/Suchaufrufen und ohne einen einzigen Subagent`],
      why: "Viel Lesen im Hauptkontext füllt ihn und kostet teure Tokens. Ein Haiku-Scout liefert nur die Kurzfassung zurück.",
      action: "Bei Suchen über mehr als 2 Dateien einen Scout-Subagent (Haiku) nutzen und nur den Bericht lesen.",
    });
  }

  if (installedSkills.length >= 5 && unused.length >= 3) {
    tips.push({
      id: "unused-skills", title: "Installierte Skills werden nicht genutzt", severity: "niedrig",
      evidence: [`${unused.length} von ${installedSkills.length} Skills in 30 Tagen nie aufgerufen`, unused.slice(0, 8).join(", ")],
      why: "Ungenutzte Skills kosten Beschreibungstext im Kontext und lenken ab.",
      action: "Aufräumen: Skills, die du nicht brauchst, entfernen. Die anderen im Prompt beim Namen nennen.",
    });
  }

  const allPrompts = fsum.flatMap((f) => f.prompts);
  const vague = allPrompts.filter((p) => p.text.length < 25 && !/^(ok|ja|nein|weiter|danke|jo|go|yes|no|stop)\b/i.test(p.text)).length;
  if (allPrompts.length >= 20 && vague / allPrompts.length >= 0.3) {
    tips.push({
      id: "vague-prompts", title: "Prompts mit Ziel, Kontext und Abnahme formulieren", severity: "mittel",
      evidence: [`${vague} von ${allPrompts.length} Prompts (${pct(vague / allPrompts.length)}) sind kürzer als 25 Zeichen`],
      why: "Sehr kurze Aufträge zwingen die KI zum Raten und kosten Nachfragen.",
      action: "Vorlage: Ziel in einem Satz, betroffene Dateien oder Notizen, woran du Fertig erkennst.",
      draft: `---\nname: auftrag-vorlage\ndescription: Sehr kurze, vage Aufträge erst klären: Ziel, Dateien, Fertig-Kriterium (Entwurf vom NEXUS-Coach, bitte schärfen)\n---\n\n# SKILL: Vagen Auftrag klären\n\nTrigger: Der Nutzer gibt einen sehr kurzen Auftrag ohne Ziel oder Kontext.\n\n## Vorgehen\n1. Ziel in einem Satz zurückspielen und um Bestätigung bitten.\n2. Betroffene Dateien oder Notizen vorschlagen.\n3. Fertig-Kriterium vereinbaren, dann erst arbeiten.\n`,
    });
  }

  const bashRawT = fsum.reduce((a, f) => a + f.bashRaw, 0);
  if (bashRawT >= 10) {
    tips.push({
      id: "bash-for-search", title: "cat, grep und find im Bash durch Read, Grep und Glob ersetzen", severity: "mittel",
      evidence: [`${bashRawT} Bash-Aufrufe, die nur cat/head/tail/grep/find/ls/wc ausführen`],
      why: "Die eigenen Werkzeuge lesen strukturiert, mit Zeilennummern und Trefferbegrenzung. Bash-Ausgaben fluten den Kontext und sind schwerer reproduzierbar.",
      action: "Dateien mit Read (limit/offset), Suche mit Grep/Glob — Bash nur für echte Shell-Aufgaben wie Builds oder Git.",
    });
  }

  const errors: Record<string, number> = {};
  for (const f of fsum) for (const [k, v] of Object.entries(f.errors)) bump(errors, k, v);
  const errTotal = Object.values(errors).reduce((a, b) => a + b, 0);
  if (errTotal >= 10) {
    const errTop = Object.entries(errors).sort((a, b) => b[1] - a[1]).slice(0, 3);
    tips.push({
      id: "tool-errors", title: "Häufige Werkzeug-Fehler kosten Runden", severity: errTotal >= 30 ? "hoch" : "mittel",
      evidence: [`${errTotal} fehlgeschlagene Werkzeug-Aufrufe in 30 Tagen`, ...errTop.map(([n, c]) => `${n}: ${c}×`)],
      why: "Jeder Fehler ist eine verlorene Runde mit vollem Kontext. Häufige Ursachen: Edit vor Read, falsche Pfade, Syntaxfehler im Bash.",
      action: "Vor Edit erst Read, Pfade prüfen, bei Bash-Fehlern die Meldung vollständig lesen statt blind neu versuchen.",
    });
  }

  const retry = allPrompts.filter((p) => /^(noch ?mal|erneut|immer noch|funktioniert (immer noch )?nicht|geht nicht|klappt (nicht|es)|kriege|bekomme|fehler|warum (geht|klappt|funktioniert))/i.test(p.text.trim()));
  if (allPrompts.length >= 20 && retry.length >= 5 && retry.length / allPrompts.length >= 0.08) {
    tips.push({
      id: "retry-prompts", title: "Fehlerbilder direkt mitliefern statt Nachfassen", severity: "mittel",
      evidence: [`${retry.length} von ${allPrompts.length} Prompts (${pct(retry.length / allPrompts.length)}) sind Nachfassen: „nochmal“, „funktioniert nicht“, „immer noch“`],
      why: "Jedes Nachfassen kostet eine volle Runde. Die Fehlermeldung und der genaue Erwartungsunterschied bringen die Lösung meist in einem Zug.",
      action: "Beim Melden: exakte Fehlermeldung, was du erwartet hast, was stattdessen kam, letzte Änderung davor.",
    });
  }

  const edits10 = fsum.filter((f) => (f.tools.Edit ?? 0) + (f.tools.Write ?? 0) >= 10);
  const noTodo = edits10.filter((f) => !f.tools.TodoWrite).length;
  if (edits10.length >= 2 && noTodo >= 2) {
    tips.push({
      id: "no-todos", title: "Mehrstufige Änderungen mit einer Aufgabenliste planen", severity: "niedrig",
      evidence: [`${noTodo} von ${edits10.length} Sessions mit mindestens 10 Änderungen und ohne TodoWrite`],
      why: "Ohne Liste verrutschen Teilschritte, und nach Unterbrechungen fehlt der Stand.",
      action: "Bei Aufgaben ab drei Schritten TodoWrite nutzen und die Liste mit jedem Schritt aktualisieren.",
    });
  }

  const edits20 = fsum.filter((f) => (f.tools.Edit ?? 0) + (f.tools.Write ?? 0) >= 20);
  const noPlan = edits20.filter((f) => !f.tools.ExitPlanMode && !f.agents["Plan"]).length;
  if (edits20.length >= 2 && noPlan >= 2) {
    tips.push({
      id: "no-plan", title: "Größere Umbauten zuerst im Plan-Modus schärfen", severity: "niedrig",
      evidence: [`${noPlan} von ${edits20.length} Sessions mit mindestens 20 Änderungen, ohne Plan-Modus oder Plan-Subagent`],
      why: "Bei großen Umbauten wird ohne Plan erst falsch gebaut und dann umgebaut — das kostet doppelt.",
      action: "Vor dem Schreiben Plan-Modus (Shift+Tab) oder einen Plan-Subagent nutzen und den Plan kurz absegnen lassen.",
    });
  }

  const longS = fsum.filter((f) => f.assistantMsgs >= 300).length;
  if (longS >= 2) {
    tips.push({
      id: "long-sessions", title: "Sehr lange Sessions aufteilen", severity: "niedrig",
      evidence: [`${longS} Sessions mit mindestens 300 Antworten`],
      why: "Lange Kontexte werden teuer und ungenau (Wiederholungen, vergessene Vorgaben).",
      action: "Nach einem abgeschlossenen Teilziel eine neue Session starten und den Stand in einer Notiz festhalten.",
    });
  }

  if (cacheRead + inT + cacheCreate > 200000 && cacheShare < 0.6) {
    tips.push({
      id: "cache", title: "Wenig Cache-Treffer", severity: "niedrig",
      evidence: [`Cache-Anteil an den Eingabe-Tokens: ${pct(cacheShare)}`],
      why: "Häufig neu gestartete Sessions oder wechselnde Systemtexte verhindern Cache-Treffer.",
      action: "Sessions länger beim gleichen Thema halten, Vorgaben stabil in CLAUDE.md statt im Prompt.",
    });
  }
  const good: string[] = [];
  if (cacheRead + inT + cacheCreate > 5000 && cacheShare >= 0.8) good.push(`Cache-Anteil ${pct(cacheShare)}: Sessions bleiben beim Thema, das spart Tokens.`);
  if (outT >= 50000 && opus / outT < 0.1) good.push(`Opus nur ${pct(opus / outT)} der Antwort-Tokens: teures Modell gezielt eingesetzt.`);
  const agentCalls = (tools.Agent ?? 0) + (tools.Task ?? 0);
  if (agentCalls >= 20) good.push(`${agentCalls} Subagent-Aufrufe: Arbeit wird delegiert statt im Hauptkontext erledigt.`);
  const rank = { hoch: 0, mittel: 1, niedrig: 2 };
  tips.sort((a, b) => rank[a.severity] - rank[b.severity]);

  return {
    generatedAt: new Date(now).toISOString(), windowDays: WINDOW_DAYS, scanned,
    totals: { sessions: fsum.length, prompts, outTokens: outT, inTokens: inT, cacheShare, costUsd: totalCost(usageBy, prices) },
    byModel: Object.entries(byModelRaw).filter(([, out]) => out > 0).map(([model, out]) => ({ model, out, share: outT ? out / outT : 0, costUsd: costOf(model, usageBy[model], prices) })).sort((a, b) => b.out - a.out),
    perDay: Object.entries(perDay).map(([day, out]) => ({ day, out })).sort((a, b) => a.day.localeCompare(b.day)),
    tools: Object.entries(tools).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 12),
    skills: { used: Object.entries(skills).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), unused },
    tips, good,
  };
}

// ── IO: Transkripte einlesen (gestreamt, mit Datei-Cache) ─────────────────────
function* walk(dir: string): Generator<string> {
  let ents: fs.Dirent[] = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name.endsWith(".jsonl")) yield p;
  }
}

async function summarizeFile(file: string, project: string): Promise<FileSummary> {
  const rl = readline.createInterface({ input: fs.createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
  const lines: string[] = [];
  for await (const l of rl) if (l.includes('"type":"user"') || l.includes('"type":"assistant"')) lines.push(l);
  return summarizeLines(lines, project);
}

export function installedSkills(dir: string): string[] {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => e.name).sort(); } catch { return []; }
}

// Bei Änderungen an der Auswertungslogik die Version erhöhen, sonst liefert der Cache alte Zusammenfassungen.
const CACHE_VERSION = 6;
type Cache = Record<string, { size: number; mtime: number; sum: FileSummary }>;

/** Alle Transkripte der letzten 30 Tage auswerten. Unveränderte Dateien kommen aus dem Cache. */
export async function scan(opts: { transcriptsDir: string; skillsDir: string; cacheFile: string; now?: number; prices?: Record<string, Price> }): Promise<CoachReport> {
  const now = opts.now ?? Date.now();
  const cutoff = now - WINDOW_DAYS * 86400000;
  let cache: Cache = {};
  try { const c = JSON.parse(fs.readFileSync(opts.cacheFile, "utf8")) as { v?: number; files?: Cache }; if (c.v === CACHE_VERSION && c.files) cache = c.files; } catch { /* kein Cache */ }
  const next: Cache = {};
  const sums: FileSummary[] = [];
  let files = 0, bytes = 0;
  for (const f of walk(opts.transcriptsDir)) {
    let st: fs.Stats;
    try { st = fs.statSync(f); } catch { continue; }
    if (st.mtimeMs < cutoff) continue;
    files++; bytes += st.size;
    const hit = cache[f];
    const sum = hit && hit.size === st.size && hit.mtime === st.mtimeMs ? hit.sum : await summarizeFile(f, path.basename(path.dirname(f)));
    next[f] = { size: st.size, mtime: st.mtimeMs, sum };
    sums.push(sum);
  }
  try { fs.mkdirSync(path.dirname(opts.cacheFile), { recursive: true }); fs.writeFileSync(opts.cacheFile, JSON.stringify({ v: CACHE_VERSION, files: next })); } catch { /* Cache ist optional */ }
  return buildReport(sums, now, installedSkills(opts.skillsDir), { files, bytes }, opts.prices);
}
