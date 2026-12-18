import { parseQuickAdd, todayIso } from "./quick-add";
// Befehlszeile der Halle (Kommando-Zentrum): reiner Parser, Vorschau, Ghost-Completion, Vorschlagslisten, Verlauf.
// Ohne DOM und ohne Netz (getestet in server/src/cmdline.test.ts). Es gibt bewusst KEINEN Shell-Modus: „!“ führt nie etwas aus.

export type NavView = "halle" | "home" | "wissen" | "aufgaben" | "automationen" | "agents" | "coach" | "verlauf";

/** Navigationsbefehle (`/halle` …). „Fragen ans Vault“ heißt in der App View „home“; `/console` und `/protokoll` bleiben als Alias. */
export const NAV: { word: string; view: NavView; label: string; hint: string }[] = [
  { word: "halle", view: "halle", label: "Halle", hint: "Plan, Fokus, Fluchtwege" },
  { word: "wissen", view: "wissen", label: "Wissen", hint: "Dateien, Graph, Backlinks" },
  { word: "fragen", view: "home", label: "Wissen · Fragen", hint: "Frage ans Vault, Antworten mit Quellen" },
  { word: "aufgaben", view: "aufgaben", label: "Arbeit", hint: "Board, Starten, Nachweis" },
  { word: "automationen", view: "automationen", label: "Automationen", hint: "Abläufe, Zeitplan, Freigaben" },
  { word: "agents", view: "agents", label: "Arbeit · Mannschaft", hint: "Wer arbeitet woran, Statistik" },
  { word: "verlauf", view: "verlauf", label: "Verlauf", hint: "Alles, was passiert ist, mit Sprung" },
  { word: "coach", view: "coach", label: "Coach", hint: "KI-Nutzung verbessern" },
];
const COMMANDS = [...NAV.map((n) => n.word), "neu"];
/** Alte Wörter, die exakt weiter gelten, aber weder vorgeschlagen noch per Präfix gefunden werden. */
const ALIAS: Record<string, string> = { console: "fragen", protokoll: "verlauf" };

export const ASK_MIN = 3;
/** Höchstlänge der Befehlszeile (Zeichen) */
export const CMD_MAX = 2000;
export const SHELL_NOTE = "Shell bewusst nicht unterstützt";

export type Mode = "empty" | "ask" | "nav" | "neu" | "agent" | "note" | "auto" | "shell";
export type Cmd =
  | { kind: "empty" }
  | { kind: "ask"; text: string }
  /** view = null: unbekannt oder mehrdeutig (word = Eingabe, matches = Kandidaten) */
  | { kind: "nav"; view: NavView | null; word: string; matches: string[] }
  | { kind: "neu"; title: string }
  | { kind: "agent"; name: string; order: string }
  /** question = null: kein „?“; "" = „?“ ohne Frage */
  | { kind: "note"; query: string; question: string | null }
  | { kind: "auto"; query: string }
  | { kind: "shell" };

/** Präfix bestimmt den Modus: Freitext / `/` (auch `:`) / `@` / `#` / `>` / `!` (nie ausgeführt). */
export function parseCommand(raw: string): Cmd {
  let s = raw.trim();
  if (!s) return { kind: "empty" };
  if (s[0] === ":") s = `/${s.slice(1)}`;
  if (s[0] === "!") return { kind: "shell" };
  if (s[0] === "/") {
    const m = /^\/(\S*)\s*([\s\S]*)$/.exec(s)!;
    const word = m[1].toLowerCase();
    if (ALIAS[word]) return { kind: "nav", view: NAV.find((n) => n.word === ALIAS[word])!.view, word, matches: [word] };
    const exact = COMMANDS.filter((w) => w === word);
    const matches = word ? (exact.length ? exact : COMMANDS.filter((w) => w.startsWith(word))) : [];
    if (matches.length === 1) {
      if (matches[0] === "neu") return { kind: "neu", title: m[2].trim() };
      return { kind: "nav", view: NAV.find((n) => n.word === matches[0])!.view, word, matches };
    }
    return { kind: "nav", view: null, word, matches };
  }
  if (s[0] === "@") {
    const m = /^@(\S*)\s*([\s\S]*)$/.exec(s)!;
    return { kind: "agent", name: m[1], order: m[2].trim() };
  }
  if (s[0] === "#") {
    const body = s.slice(1);
    const m = /^([\s\S]*?)(?:^|\s)\?([\s\S]*)$/.exec(body);
    return m ? { kind: "note", query: m[1].trim(), question: m[2].trim() } : { kind: "note", query: body.trim(), question: null };
  }
  if (s[0] === ">") return { kind: "auto", query: s.slice(1).trim() };
  return { kind: "ask", text: s };
}

export const modeOf = (c: Cmd): Mode => (c.kind === "nav" ? "nav" : c.kind);
/** Marke vor der Eingabe je Modus (Form und Farbe wechseln in CommandLine.css). */
export const MARK: Record<Mode, string> = { empty: "›", ask: "›", nav: "/", neu: "+", agent: "@", note: "#", auto: ">", shell: "!" };
/** Schreibende oder nach außen wirkende Modi brauchen eine ausdrückliche Bestätigung. */
export const needsConfirm = (c: Cmd) => c.kind === "neu" || c.kind === "agent";

export interface AgentLite { id: string; name: string; role?: string; status?: string }
/** Schritt einer Automation, soweit die Befehlszeile ihn braucht (Vorschau und Bestätigung). */
export interface AutoStepLite { type: string; title?: string; path?: string; agent?: string }
/** `steps` fehlt = unbekannt (dann gilt die Automation als schreibend). */
export interface AutoLite { id: string; name: string; manual?: boolean; enabled?: boolean; steps?: AutoStepLite[] }
export interface NoteLite { path: string; title: string }
export interface TaskLite { id: string; title: string; status: string; prio?: string; due?: string }
export interface Ctx {
  /** null = noch nicht geladen */
  agents: AgentLite[] | null;
  /** „offline“: Paperclip nicht erreichbar (ehrlich anzeigen, nichts versuchen) */
  paperclip: "ok" | "offline" | "unknown";
  automations: AutoLite[] | null;
  notes: NoteLite[];
  /** Aufgaben für die Strg+K-Suche (fehlt = keine Aufgabentreffer) */
  tasks?: TaskLite[];
  /** Fragen laufen mit KI (Schalter des Protokolls): sendet Auszüge an Claude */
  ai?: boolean;
  /** in der Liste markierte Notiz (für die Vorschau) */
  selNote?: NoteLite | null;
}

export const agentToken = (name: string) => name.trim().replace(/\s+/g, "-");
const norm = (s: string) => agentToken(s).toLowerCase();
export const noteStem = (p: string) => p.replace(/\.md$/i, "");

/** Notiz zu `#name`: exakter Pfad/Titel vor dem ersten Suchtreffer (Vorschau und Ausführung nehmen dieselbe). */
export function pickNote(query: string, notes: NoteLite[]): NoteLite | null {
  const q = query.trim().toLowerCase().replace(/\.md$/, "");
  return notes.find((n) => noteStem(n.path).toLowerCase() === q || n.title.toLowerCase() === q) ?? notes[0] ?? null;
}

export function resolveAgent(name: string, agents: AgentLite[]): { agent: AgentLite | null; candidates: AgentLite[] } {
  const n = norm(name);
  if (!n) return { agent: null, candidates: [] };
  const exact = agents.filter((a) => norm(a.name) === n);
  if (exact.length === 1) return { agent: exact[0], candidates: exact };
  const pre = agents.filter((a) => norm(a.name).startsWith(n));
  if (pre.length === 1) return { agent: pre[0], candidates: pre };
  return { agent: null, candidates: pre };
}

const clip = (t: string | undefined, n = 40) => { const x = (t ?? "").trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };
/** Was die Automation schreibt oder auslöst (Aufgabe, Notiz, Agent-Auftrag); leer = rein lesend. `steps` unbekannt: null. */
export function autoWrites(a: AutoLite): string[] | null {
  if (!a.steps) return null;
  const out: string[] = [];
  for (const s of a.steps) {
    if (s.type === "task") out.push(`schreibt Aufgabe „${clip(s.title)}“`);
    else if (s.type === "note") out.push(`schreibt Notiz „${clip(s.path)}“`);
    else if (s.type === "issue") out.push(`beauftragt Agent ${clip(s.agent, 24) || "?"}: „${clip(s.title)}“`);
    else if (s.type === "work") out.push(`startet lokalen Agent ${clip(s.agent, 24) || "automatisch"}: „${clip(s.title)}“`);
  }
  return out;
}
/** Bestätigung nötig, sobald irgendein Schritt schreibt oder nach außen wirkt (oder die Schritte unbekannt sind). */
export const autoNeedsConfirm = (a: AutoLite) => { const w = autoWrites(a); return w === null || w.length > 0; };

export function resolveAuto(query: string, autos: AutoLite[]): { auto: AutoLite | null; candidates: AutoLite[] } {
  const q = query.trim().toLowerCase();
  if (!q) return { auto: null, candidates: [] };
  const exact = autos.filter((a) => a.name.toLowerCase() === q);
  if (exact.length === 1) return { auto: exact[0], candidates: exact };
  const pre = autos.filter((a) => a.name.toLowerCase().startsWith(q));
  if (pre.length === 1) return { auto: pre[0], candidates: pre };
  const inc = autos.filter((a) => a.name.toLowerCase().includes(q));
  if (!pre.length && inc.length === 1) return { auto: inc[0], candidates: inc };
  return { auto: null, candidates: pre.length ? pre : inc };
}

/** Grauer Rest für Tab (Befehle, Agentennamen, Automationen, Notizpfade); "" = keiner. */
export function ghost(raw: string, ctx: Ctx): string {
  if (!raw || /^\s/.test(raw)) return "";
  const lead = raw[0];
  if (lead === "/" || lead === ":") {
    const m = /^[:/](\S*)$/.exec(raw); if (!m) return "";
    const q = m[1].toLowerCase(); if (!q) return "";
    const w = COMMANDS.find((c) => c.startsWith(q) && c !== q);
    return w ? w.slice(q.length) + (w === "neu" ? " " : "") : q === "neu" ? " " : "";
  }
  if (lead === "@") {
    const m = /^@(\S*)$/.exec(raw); if (!m) return "";
    const q = m[1].toLowerCase(); const list = ctx.agents ?? [];
    if (!q) return "";
    if (list.some((a) => norm(a.name) === q)) return " ";
    const a = list.find((x) => norm(x.name).startsWith(q));
    return a ? agentToken(a.name).slice(q.length) + " " : "";
  }
  if (lead === ">") {
    const q = raw.slice(1).replace(/^\s+/, ""); if (!q) return "";
    const a = (ctx.automations ?? []).find((x) => x.name.toLowerCase().startsWith(q.toLowerCase()) && x.name.length > q.length);
    return a ? a.name.slice(q.length) : "";
  }
  if (lead === "#") {
    const q = raw.slice(1); if (!q || /(^|\s)\?/.test(q)) return "";
    const n = ctx.notes.find((x) => noteStem(x.path).toLowerCase().startsWith(q.toLowerCase()) && noteStem(x.path).length > q.length);
    return n ? noteStem(n.path).slice(q.length) : "";
  }
  return "";
}

export interface Preview { text: string; tone: "info" | "write" | "warn" | "error" }
const shortList = (xs: string[], n = 5) => (xs.length > n ? `${xs.slice(0, n).join(", ")} …` : xs.join(", "));
const COMMAND_HELP = "bekannt: /halle /protokoll /wissen /aufgaben /automationen /agents /coach /neu";

/** Die Zeile unter der Eingabe: sagt, was Enter tut. Schreibende/nach außen wirkende Aktionen nennen die Freigabe. */
export function preview(raw: string, ctx: Ctx): Preview {
  const c = parseCommand(raw);
  switch (c.kind) {
    case "empty":
      return { text: "Frage an dein Vault · /befehl · @agent · #notiz · >automation · Strg+K Liste", tone: "info" };
    case "shell":
      return { text: `${SHELL_NOTE}: die Zeile führt keine Befehle aus`, tone: "error" };
    case "ask":
      return c.text.length < ASK_MIN ? { text: `Frage zu kurz: mindestens ${ASK_MIN} Zeichen`, tone: "warn" } : { text: ctx.ai ? "→ stellt Vault-Frage mit KI · sendet Auszüge an Claude (Schalter der Console) · Antwort nur mit Quellen" : "→ stellt Vault-Frage · lokale Suche, Antwort nur mit Quellen", tone: ctx.ai ? "warn" : "info" };
    case "nav":
      if (c.view) return { text: `→ öffnet ${NAV.find((n) => n.view === c.view)!.label}`, tone: "info" };
      if (c.matches.length > 1) return { text: `Mehrdeutig: ${c.matches.map((m) => `/${m}`).join(" ")}`, tone: "warn" };
      return { text: c.word ? `Unbekannter Befehl „/${c.word}“ · ${COMMAND_HELP}` : `Befehle: ${COMMAND_HELP.replace("bekannt: ", "")}`, tone: c.word ? "warn" : "info" };
    case "neu":
      if (!c.title) return { text: "/neu <Titel> → legt eine Aufgabe an · schreibend, wirkt erst nach Bestätigung", tone: "write" };
      if (c.title.length < ASK_MIN) return { text: `Titel zu kurz: mindestens ${ASK_MIN} Zeichen`, tone: "warn" };
      { const q = parseQuickAdd(c.title, todayIso()); if (q.title.length < ASK_MIN) return { text: `Titel zu kurz: mindestens ${ASK_MIN} Zeichen (ohne Prio/Datum)`, tone: "warn" }; return { text: `→ legt Aufgabe an „${q.title}“${q.tokens.length ? ` (${q.tokens.join(" · ")})` : ""} · schreibend: Bestätigung nötig, danach automatische Verteilung an einen Agent`, tone: "write" }; }
    case "agent": {
      if (ctx.paperclip === "offline") return { text: "Paperclip nicht erreichbar: Delegation nicht möglich", tone: "error" };
      if (!c.name) return { text: `@<agent> <Auftrag> → delegiert an Paperclip${ctx.agents?.length ? ` · Agents: ${shortList(ctx.agents.map((a) => agentToken(a.name)))}` : ""}`, tone: "write" };
      if (ctx.agents) {
        const r = resolveAgent(c.name, ctx.agents);
        if (!r.agent) return { text: r.candidates.length > 1 ? `Mehrdeutig: ${shortList(r.candidates.map((a) => `@${agentToken(a.name)}`))}` : `Kein Agent „${c.name}“ in Paperclip · Agents: ${shortList(ctx.agents.map((a) => agentToken(a.name)))}`, tone: "warn" };
        if (!c.order) return { text: `→ @${agentToken(r.agent.name)}: Auftrag fehlt`, tone: "warn" };
        return { text: `→ delegiert an ${r.agent.name} · wirkt nach außen: Freigabe nötig${r.agent.status === "paused" ? " · Agent ist pausiert" : ""}`, tone: "write" };
      }
      return { text: c.order ? `→ delegiert an Paperclip-Agent „${c.name}“ · wirkt nach außen: Freigabe nötig` : `→ @${c.name}: Auftrag fehlt`, tone: c.order ? "write" : "warn" };
    }
    case "note": {
      if (c.question !== null) {
        const n = ctx.selNote ?? pickNote(c.query, ctx.notes);
        if (!c.query) return { text: "# Notiz ?Frage → erst die Notiz wählen, dann „?“ und die Frage", tone: "warn" };
        if (!c.question) return { text: `→ nach dem „?“ die Frage eingeben · Kontext: ${n ? n.path : `„${c.query}“`}`, tone: "info" };
        return { text: `→ stellt Vault-Frage mit Kontext ${n ? n.path : `„${c.query}“`}`, tone: "info" };
      }
      if (!c.query) return { text: ctx.notes.length ? "→ Zuletzt geändert: Pfeile wählen, Enter öffnet die Notiz" : "# → Notiz suchen: Pfeile wählen, Enter öffnet", tone: "info" };
      const n = ctx.selNote ?? ctx.notes[0];
      return n ? { text: `→ öffnet ${n.path} · Pfeile wählen · „ ?Frage“ stellt eine Frage dazu`, tone: "info" } : { text: `Keine Notiz zu „${c.query}“ gefunden`, tone: "warn" };
    }
    case "auto": {
      if (!c.query) return { text: "> <Automation> → startet sie · schreibende Schritte erst nach Bestätigung", tone: "info" };
      if (!ctx.automations) return { text: `→ startet Automation „${c.query}“ · schreibende Schritte erst nach Bestätigung`, tone: "info" };
      const r = resolveAuto(c.query, ctx.automations);
      if (r.auto) {
        if (r.auto.enabled === false && !r.auto.manual) return { text: `Automation „${r.auto.name}“ ist ausgeschaltet (Zeitplan aus): der Server startet sie nicht, erst aktivieren`, tone: "warn" };
        const w = autoWrites(r.auto);
        if (w === null) return { text: `→ startet Automation „${r.auto.name}“ · Schritte unbekannt: Bestätigung nötig`, tone: "write" };
        if (w.length) return { text: `→ startet Automation „${r.auto.name}“ · ${shortList(w, 3)} · wirkt erst nach Bestätigung${r.auto.steps?.some((x) => x.type === "approve") ? " (danach deren Freigabe-Schritt)" : ""}`, tone: "write" };
        return { text: `→ startet Automation „${r.auto.name}“ · liest nur, schreibt nichts`, tone: "info" };
      }
      return { text: r.candidates.length > 1 ? `Mehrdeutig: ${shortList(r.candidates.map((a) => a.name), 4)}` : `Keine Automation „${c.query}“`, tone: "warn" };
    }
  }
}

/** Eintrag der Vorschlagsliste. Genau eine Wirkung: fill (Text einsetzen), nav, note (Drawer), auto (starten) oder ask. */
export interface Sug { key: string; label: string; hint: string; fill?: string; nav?: NavView; note?: string; task?: string; auto?: string; ask?: boolean }

/** Aufgabentreffer: Titel enthält q (ab 2 Zeichen), offen/in Arbeit vor erledigt, Präfix zuerst, höchstens limit. */
export function taskHits(tasks: readonly TaskLite[], q: string, limit = 5): TaskLite[] {
  const n = q.trim().toLowerCase();
  if (n.length < 2) return [];
  const rank = (t: TaskLite) => Number(t.status === "erledigt") * 2 + Number(!t.title.toLowerCase().startsWith(n));
  return tasks.filter((t) => t.title.toLowerCase().includes(n)).map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).slice(0, limit).map((x) => x.t);
}
const dueShort = (d: string) => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(d); return m ? `${m[2]}.${m[1]}.` : d; };

const ACTIONS: Sug[] = [
  { key: "act-neu", label: "Neue Aufgabe", hint: "/neu · mit Bestätigung", fill: "/neu " },
  { key: "act-agent", label: "An Agent delegieren", hint: "@agent · wirkt nach außen: Freigabe", fill: "@" },
  { key: "act-note", label: "Notiz suchen", hint: "# · Enter öffnet, ?frage stellt Frage", fill: "#" },
  { key: "act-auto", label: "Automation starten", hint: "> · Freigabe-Schritt bleibt", fill: ">" },
];

/** Vorschlagsliste. Präfix-Modi zeigen ihre Kandidaten; Freitext nur im erzwungenen Modus (Strg+K): Frage, Notizen, Bereiche, Aktionen. */
export function listFor(raw: string, ctx: Ctx, forced: boolean): Sug[] {
  const s = raw.replace(/^\s+/, "");
  const lead = s[0];
  if (lead === "/" || lead === ":") {
    const m = /^[:/](\S*)$/.exec(s); if (!m) return [];
    const q = m[1].toLowerCase();
    const pick = (w: string) => !q || w.includes(q);
    const nav: Sug[] = NAV.filter((n) => pick(n.word)).sort((x, y) => Number(y.word.startsWith(q)) - Number(x.word.startsWith(q))).map((n) => ({ key: `nav-${n.word}`, label: `/${n.word}`, hint: n.hint, nav: n.view, fill: `/${n.word}` }));
    return [...nav, ...(pick("neu") ? [{ key: "cmd-neu", label: "/neu", hint: "Aufgabe anlegen (mit Bestätigung)", fill: "/neu " }] : [])];
  }
  if (lead === "@") {
    const m = /^@(\S*)$/.exec(s); if (!m) return [];
    const q = m[1].toLowerCase();
    const list = (ctx.agents ?? []).filter((a) => !q || norm(a.name).includes(q));
    list.sort((a, b) => Number(norm(b.name).startsWith(q)) - Number(norm(a.name).startsWith(q)));
    return list.map((a) => ({ key: `ag-${a.id}`, label: `@${agentToken(a.name)}`, hint: [a.role, a.status].filter(Boolean).join(" · ") || "Agent", fill: `@${agentToken(a.name)} ` }));
  }
  if (lead === ">") {
    const q = s.slice(1).trim().toLowerCase();
    return (ctx.automations ?? []).filter((a) => !q || a.name.toLowerCase().includes(q)).map((a) => ({ key: `au-${a.id}`, label: a.name, hint: `starten · ${a.manual ? "manuell" : "Zeitplan"}${a.enabled === false && !a.manual ? " · aus" : ""}${autoNeedsConfirm(a) ? " · mit Bestätigung" : ""}`, auto: a.id, fill: `>${a.name}` }));
  }
  if (lead === "#") {
    if (/(^|\s)\?/.test(s.slice(1))) return [];
    return ctx.notes.map((n) => ({ key: `no-${n.path}`, label: n.title, hint: n.path, note: n.path, fill: `#${noteStem(n.path)} ?` }));
  }
  if (lead === "!" || !forced) return [];
  const q = s.trim().toLowerCase();
  const out: Sug[] = [];
  if (q.length >= ASK_MIN) out.push({ key: "ask", label: `Frage stellen: ${s.trim()}`, hint: "Vault-Frage mit Quellen", ask: true });
  for (const n of ctx.notes) out.push({ key: `no-${n.path}`, label: n.title, hint: n.path, note: n.path, fill: `#${noteStem(n.path)} ?` });
  for (const t of taskHits(ctx.tasks ?? [], q, 5)) out.push({ key: `ta-${t.id}`, label: `Aufgabe: ${t.title}`, hint: [t.status, t.prio ?? "mittel", t.due ? `fällig ${dueShort(t.due)}` : "ohne Frist"].join(" · "), task: t.id });
  for (const n of NAV) if (!q || n.word.includes(q) || n.label.toLowerCase().includes(q)) out.push({ key: `nav-${n.word}`, label: n.label, hint: n.hint, nav: n.view, fill: `/${n.word}` });
  if (!q) out.push(...ACTIONS);
  return out;
}

export const HIST_MAX = 50;
/** Verlauf: Eintrag ans Ende, ohne Duplikate (ein früherer gleicher Eintrag wandert nach hinten), höchstens 50. */
export function pushHistory(h: readonly string[], entry: string, max = HIST_MAX): string[] {
  const e = entry.trim();
  if (!e) return [...h];
  return [...h.filter((x) => x !== e), e].slice(-max);
}
/** Position im Verlauf (len = leere Entwurfsposition): ↑ = älter (-1), ↓ = neuer (+1). */
export function stepHistory(len: number, pos: number, dir: -1 | 1): number {
  if (len === 0) return 0;
  return Math.max(0, Math.min(len, pos + dir));
}
export const readHistory = (raw: string | null): string[] => {
  try { const a = JSON.parse(raw ?? "[]") as unknown; return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string").slice(-HIST_MAX) : []; } catch { return []; }
};

/**
 * [n]-Verweise im Antworttext → Verweislinks (#src:n) auf die nummerierten Quellen; nur für n ≤ Quellenzahl, nie in Links,
 * nie in Code (Inline-Code-Spans und eingezäunte Blöcke bleiben unverändert).
 */
export function linkCitations(md: string, sourceCount: number): string {
  if (sourceCount < 1) return md;
  // Ein Treffer ist entweder ein Code-Span (bleibt, nicht über Absatzgrenzen) oder ein Verweis außerhalb von Code.
  const re = /(`+)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)|(?<![\\![])\[(\d{1,2})\](?![(:])/g;
  const inline = (t: string) => t.replace(re, (all, ticks: string | undefined, n: string | undefined) => (ticks || !(Number(n) >= 1 && Number(n) <= sourceCount) ? all : `[\\[${n}\\]](#src:${n})`));
  const out: string[] = [];
  let chunk: string[] = [];
  let fence: { ch: string; len: number } | null = null;
  const flush = () => { if (chunk.length) out.push(inline(chunk.join("\n"))); chunk = []; };
  for (const line of md.split("\n")) {
    if (fence) {
      out.push(line);
      const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (m && m[1][0] === fence.ch && m[1].length >= fence.len) fence = null;
      continue;
    }
    const o = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (o) { flush(); fence = { ch: o[1][0], len: o[1].length }; out.push(line); continue; }
    chunk.push(line);
  }
  flush();
  return out.join("\n");
}
