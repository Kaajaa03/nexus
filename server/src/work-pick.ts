/** Automatische Wahl für lokale Arbeit: Agent (Stichwort-Regeln) und Ordner (Transkript-cwd), plus Git-Dirty-Check. Rein lokal. */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { matchRule } from "./dispatch.ts";

const ROLE_KEY: Record<string, string> = {
  Coder: "coder", Tester: "tester", Reviewer: "reviewer", Researcher: "research", "Brain-Keeper": "brain",
  Architekt: "architect", Docs: "doc", Designer: "design", Security: "secur",
};

export function pickAgent(text: string, agents: string[], defaultAgent: string | null): { agent: string | null; why: string } {
  if (agents.length === 0) return { agent: null, why: "Keine Agents" };
  const byRole = (role: string) => agents.find((a) => a.toLowerCase().includes(ROLE_KEY[role] ?? "\0"));
  const roles = Object.keys(ROLE_KEY).filter((r) => byRole(r));
  const m = matchRule(text, roles);
  if (m) return { agent: byRole(m.agent)!, why: `Stichwort „${m.keyword}“` };
  if (defaultAgent && agents.includes(defaultAgent)) return { agent: defaultAgent, why: "Standard" };
  const coder = agents.find((a) => a.toLowerCase().includes("coder"));
  return coder ? { agent: coder, why: "Standard (Coder)" } : { agent: null, why: "Kein passender Agent" };
}

const DAY = 86400000;
const TTL = 10 * 60 * 1000;
let cache: { key: string; at: number; v: string[] } | null = null;
export const resetFolderCache = () => { cache = null; };

/** `cwd` der ersten Zeile mit einem solchen Feld; liest nur den Dateianfang. */
function firstCwd(file: string): string | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(1 << 16);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    for (const l of buf.toString("utf8", 0, n).split("\n")) {
      if (!l.includes('"cwd"')) continue;
      try { const j = JSON.parse(l); if (typeof j.cwd === "string" && j.cwd) return j.cwd; } catch { /* abgeschnittene Zeile */ }
    }
  } catch { /* unlesbar */ } finally { if (fd !== null) try { fs.closeSync(fd); } catch { /* ignore */ } }
  return null;
}

const isDir = (p: string) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

export function listFolders(o: { transcriptsDir: string; vault: string; now?: number }): string[] {
  const key = `${o.transcriptsDir}\0${o.vault}`;
  if (o.now === undefined && cache && cache.key === key && Date.now() - cache.at < TTL) return cache.v;
  const now = o.now ?? Date.now();
  const last = new Map<string, { p: string; t: number }>();
  let projects: fs.Dirent[] = [];
  try { projects = fs.readdirSync(o.transcriptsDir, { withFileTypes: true }); } catch { /* kein Verzeichnis */ }
  for (const pr of projects) {
    if (!pr.isDirectory()) continue;
    let files: fs.Dirent[] = [];
    try { files = fs.readdirSync(path.join(o.transcriptsDir, pr.name), { withFileTypes: true }); } catch { continue; }
    for (const f of files) {
      if (!f.isFile() || !f.name.endsWith(".jsonl")) continue;
      const file = path.join(o.transcriptsDir, pr.name, f.name);
      let t = 0;
      try { t = fs.statSync(file).mtimeMs; } catch { continue; }
      if (now - t > 30 * DAY) continue;
      const cwd = firstCwd(file);
      if (!cwd) continue;
      const k = cwd.toLowerCase();
      const prev = last.get(k);
      if (!prev || prev.t < t) last.set(k, { p: cwd, t });
    }
  }
  if (!last.has(o.vault.toLowerCase())) last.set(o.vault.toLowerCase(), { p: o.vault, t: 0 });
  const v = [...last.values()].filter((x) => isDir(x.p)).sort((a, b) => b.t - a.t).map((x) => x.p);
  if (o.now === undefined) cache = { key, at: Date.now(), v };
  return v;
}

const norm = (s: string) => s.toLowerCase().replace(/[\d\-_]/g, "");
const baseName = (p: string) => p.replace(/[/\x5c]+$/, "").split(/[/\x5c]/).pop() ?? p;

export function pickFolder(text: string, folders: string[], lastUsed: string | null): { cwd: string | null; why: string } {
  const words = [...new Set(text.toLowerCase().split(/[^a-z0-9äöüß]+/).filter((w) => w.length >= 4))];
  for (const f of folders) {
    const n = norm(baseName(f));
    if (n.length < 4) continue;
    const w = words.find((x) => n.startsWith(x) || x.startsWith(n));
    if (w) return { cwd: f, why: `Ordner „${n}“` };
  }
  if (lastUsed && folders.includes(lastUsed)) return { cwd: lastUsed, why: "Zuletzt benutzt" };
  return folders.length ? { cwd: folders[0], why: "Zuletzt aktiv" } : { cwd: null, why: "Kein Ordner bekannt" };
}

export function isDirty(cwd: string): boolean {
  try {
    const r = spawnSync("git", ["-C", cwd, "status", "--porcelain"], { encoding: "utf8", timeout: 5000, windowsHide: true });
    return r.status === 0 && r.stdout.trim().length > 0;
  } catch { return false; }
}
