// Ereignisströme der Halle: Session-Strom, Subagent-Spur, Ausgangs-Filter (BASH/READ/WRITE, 15 min), Pfad-Kürzung,
// Notiz-Vorschau-Zeilen und die Zuordnung von Werkzeug-Zielen zu Vault-Notizen. Rein und ohne DOM (getestet in server/src/streams.test.ts).
import { EXITS, exitOf, isInternalTool, mcpName, sessionLabel, type Ev, type ExitId, type Session, type Sub } from "./halle-model";

export const WINDOW_MS = 15 * 60_000;

const looksLikePath = (t: string) => /^([A-Za-z]:[\\/]|\\\\|\/|~[\\/])/.test(t) || /^[^\s]+[\\/][^\s]+$/.test(t);

/** Lange Pfade (Windows und POSIX) auf die letzten Segmente kürzen, mit „…/“ davor; Befehle, Muster usw. bleiben unverändert. */
export function shortTarget(t: string, keep = 2): string {
  const s = t.trim();
  if (!looksLikePath(s)) return t;
  const segs = s.split(/[\\/]+/).filter(Boolean);
  return segs.length <= keep ? segs.join("/") : `…/${segs.slice(-keep).join("/")}`;
}

/** Text einer Werkzeugzeile: MCP-Werkzeuge als „server:tool“, sonst das (gekürzte) Ziel, notfalls der Werkzeugname. */
export const toolText = (tool: string, target: string): string => (/^mcp__/.test(tool) ? mcpName(tool) : shortTarget(target) || tool);

/** Nur Aufrufe des Ausgangs (BASH/READ/WRITE) in den letzten 15 min; ohne Ausgang bleibt alles unverändert. */
export function filterEvents<T extends Ev>(ev: T[], exit: ExitId | null, nowMs: number): T[] {
  if (!exit) return ev;
  return ev.filter((e) => exitOf(e.tool) === exit && nowMs - e.ts < WINDOW_MS && nowMs - e.ts >= -5000);
}

export interface StreamRow { ts: number; tool: string; target: string; n: number; who?: string }
export interface StreamSpec {
  key: string;
  /** Kurzer Titel der Tafel (z. B. „EREIGNISSTROM · A“). */
  head: string;
  /** Untertitel: Session-Titel, Filter und Zählung. */
  sub: string;
  rows: StreamRow[];
  /** Text, wenn es keine Zeilen gibt (ehrlich statt leer). */
  empty: string;
  filter: ExitId | null;
}

/** Gleiche aufeinanderfolgende Aufrufe (gleiches Werkzeug, Ziel und Herkunft) bündeln; Eingabe: neueste zuerst. */
export function groupRows(ev: (Ev & { who?: string })[]): StreamRow[] {
  const out: StreamRow[] = [];
  for (const e of ev) { if (isInternalTool(e.tool)) continue; const l = out[out.length - 1]; if (l && l.tool === e.tool && l.target === e.target && l.who === e.who) l.n++; else out.push({ ts: e.ts, tool: e.tool, target: e.target, who: e.who, n: 1 }); }
  return out;
}

const exitLabel = (x: ExitId) => EXITS.find((e) => e.id === x)!.label;
const calls = (n: number) => (n === 1 ? "1 Aufruf" : `${n} Aufrufe`);

export interface StreamInput { sessions: Session[]; top: Session[]; selSession: string | null; selSub: string | null; exit: ExitId | null; nowMs: number }

/** Was das Detailpanel als Strom zeigt: Subagent > Session > nur Ausgangs-Filter über alle Sessions; sonst nichts. */
export function buildStream({ sessions, top, selSession, selSub, exit, nowMs }: StreamInput): StreamSpec | null {
  const flt = exit ? `nur ${exitLabel(exit)} · letzte 15 min` : "";
  if (selSub) {
    let owner: Session | undefined, sub: Sub | undefined;
    for (const s of sessions) { const u = s.subs.find((x) => x.id === selSub); if (u) { owner = s; sub = u; break; } }
    if (!sub || !owner) return null;
    const rows = groupRows(filterEvents(sub.events, exit, nowMs));
    return { key: `sub:${sub.id}:${exit ?? ""}`, head: `SPUR · ${sub.type.toUpperCase()}`, sub: [sub.description || owner.title, flt, calls(rows.reduce((a, r) => a + r.n, 0))].filter(Boolean).join(" · "), rows, empty: exit ? `Kein ${exitLabel(exit)}-Aufruf des Subagents in den letzten 15 min.` : "Keine Werkzeugaufrufe im gelesenen Ausschnitt.", filter: exit };
  }
  if (selSession) {
    const s = sessions.find((x) => x.id === selSession);
    if (!s) return null;
    const i = top.findIndex((x) => x.id === s.id);
    const rows = groupRows(filterEvents(s.events, exit, nowMs));
    return { key: `ses:${s.id}:${exit ?? ""}`, head: `EREIGNISSTROM · ${i >= 0 ? "ABC"[i] : sessionLabel(s)}`, sub: [`${sessionLabel(s)}: ${s.title}`, flt, calls(rows.reduce((a, r) => a + r.n, 0))].filter(Boolean).join(" · "), rows, empty: exit ? `Kein ${exitLabel(exit)}-Aufruf in den letzten 15 min.` : "Noch keine Werkzeugaufrufe im gelesenen Ausschnitt.", filter: exit };
  }
  if (exit) {
    const all: (Ev & { who: string })[] = [];
    sessions.forEach((s) => {
      const i = top.findIndex((x) => x.id === s.id), who = i >= 0 ? "ABC"[i] : sessionLabel(s);
      for (const e of filterEvents(s.events, exit, nowMs)) all.push({ ...e, who });
      for (const u of s.subs) for (const e of filterEvents(u.events, exit, nowMs)) all.push({ ...e, who: u.type });
    });
    all.sort((a, b) => b.ts - a.ts);
    const rows = groupRows(all);
    return { key: `exit:${exit}`, head: `AUSGANG · ${exitLabel(exit)}`, sub: `${flt} · ${calls(rows.reduce((a, r) => a + r.n, 0))} aller Sessions`, rows, empty: `Kein ${exitLabel(exit)}-Aufruf in den letzten 15 min.`, filter: exit };
  }
  return null;
}

/** Erste n Zeilen einer Notiz für die Vorschau: Frontmatter und führende Leerzeilen weg, lange Zeilen gekürzt. */
export function firstLines(content: string, n = 6, width = 96): string[] {
  let t = content.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (/^---\n/.test(t)) { const end = t.indexOf("\n---", 4); if (end > 0) t = t.slice(t.indexOf("\n", end + 1) + 1 || t.length); }
  const lines = t.split("\n");
  while (lines.length && !lines[0].trim()) lines.shift();
  return lines.slice(0, n).map((l) => (l.length > width ? `${l.slice(0, width - 1)}…` : l));
}

const norm = (p: string) => p.replace(/\\/g, "/").toLowerCase();

/** Werkzeug-Ziele (meist absolute Pfade) den Notizpfaden des Vaults zuordnen; Reihenfolge der Ziele bleibt, Duplikate fallen weg. */
export function matchNotes(targets: string[], files: string[]): string[] {
  const idx = files.map((f) => ({ f, n: "/" + norm(f) }));
  const out: string[] = [];
  for (const t of targets) {
    const nt = norm(t);
    const hit = idx.find((x) => nt.endsWith(x.n) || nt === x.n.slice(1));
    if (hit && !out.includes(hit.f)) out.push(hit.f);
  }
  return out;
}
