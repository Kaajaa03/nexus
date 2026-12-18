/** Diff der Dateien, die ein lokaler Agent-Lauf geändert hat (Tab Arbeit, „Prüfen“). Nur lesend, nur Dateien im Lauf-Ordner. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { maskSecrets } from "./live.ts";

export interface FileDiff { path: string; kind: "geändert" | "neu" | "gelöscht" | "unverändert"; lines: string[]; truncated: boolean }
export interface WorkDiff { git: boolean; files: FileDiff[] }

const MAX_LINES = 400; // je Datei
const MAX_FILES = 20;

const git = (cwd: string, args: string[]) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 8000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

/** Relativer Pfad, der im Ordner bleibt; sonst null (kein Traversal, keine absoluten Pfade außerhalb). */
export function safeRel(cwd: string, p: string): string | null {
  const abs = path.resolve(cwd, p);
  const r = path.relative(cwd, abs);
  return !r || r.startsWith("..") || path.isAbsolute(r) ? null : r.split(path.sep).join("/");
}

const clip = (lines: string[]): { lines: string[]; truncated: boolean } =>
  lines.length > MAX_LINES ? { lines: lines.slice(0, MAX_LINES), truncated: true } : { lines, truncated: false };

export function workDiff(cwd: string, files: string[]): WorkDiff {
  const inside = [...new Set(files.map((f) => safeRel(cwd, f)).filter((f): f is string => !!f))].slice(0, MAX_FILES);
  const top = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (top.status !== 0) return { git: false, files: inside.map((p) => ({ path: p, kind: fs.existsSync(path.join(cwd, p)) ? "neu" : "gelöscht", lines: [], truncated: false })) };
  const out: FileDiff[] = [];
  for (const p of inside) {
    const tracked = git(cwd, ["ls-files", "--error-unmatch", "--", p]).status === 0;
    const abs = path.join(cwd, p);
    if (!tracked) {
      if (!fs.existsSync(abs)) { out.push({ path: p, kind: "gelöscht", lines: [], truncated: false }); continue; }
      let text = "";
      try { text = fs.readFileSync(abs, "utf8"); } catch { /* unlesbar */ }
      const c = clip(text.split(/\r?\n/).map((l) => `+${maskSecrets(l)}`));
      out.push({ path: p, kind: "neu", ...c });
      continue;
    }
    const d = git(cwd, ["diff", "--no-color", "--no-ext-diff", "HEAD", "--", p]);
    const raw = (d.stdout ?? "").split(/\r?\n/);
    const body = raw.filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l) && l !== "");
    if (!body.length) { out.push({ path: p, kind: "unverändert", lines: [], truncated: false }); continue; }
    out.push({ path: p, kind: fs.existsSync(abs) ? "geändert" : "gelöscht", ...clip(body.map((l) => maskSecrets(l))) });
  }
  return { git: true, files: out };
}
