/** Projekte aus dem Vault (Maschine/Projekte/*.md, sonst Projekte/*.md): Liste mit Stichwörtern und Zuordnung von Aufgabentext → Projekt. */
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

export interface ProjectInfo { name: string; path: string; status?: string; keywords: string[] }

/** Projektordner: Brain-Layout (Maschine/Projekte) und klassisches Obsidian-Layout (Projekte). */
const DIRS = ["Maschine/Projekte", "Projekte"];
const MAX_FILES = 300;
const MAX_BYTES = 64 * 1024;
/** Zu allgemeine Tags taugen nicht als Stichwort. */
const GENERIC = new Set(["projekt", "project", "projekte", "idee", "aktiv", "pausiert", "fertig", "todo", "notiz", "brain", "agent"]);

function insideVault(abs: string, rootReal: string): boolean {
  const real = fs.realpathSync(abs);
  const ci = process.platform === "win32";
  const rel = path.relative(ci ? rootReal.toLowerCase() : rootReal, ci ? real.toLowerCase() : real);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((x): x is string => typeof x === "string").map((x) => x.replace(/^#/, "").trim().toLowerCase()).filter(Boolean);

const cache = new Map<string, { sig: string; items: ProjectInfo[] }>();

export function listProjects(vault: string): ProjectInfo[] {
  let rootReal: string;
  try { rootReal = fs.realpathSync(vault); } catch { return []; }
  const files: { abs: string; name: string; rel: string; mtime: number; size: number }[] = [];
  const seen = new Set<string>();
  for (const d of DIRS) {
    let names: string[];
    try { names = fs.readdirSync(path.join(vault, d)).filter((n) => n.toLowerCase().endsWith(".md")).sort().slice(0, MAX_FILES); } catch { continue; }
    for (const n of names) {
      const name = n.slice(0, -3);
      if (seen.has(name.toLowerCase())) continue; // gleicher Name in beiden Ordnern: erster gewinnt
      const abs = path.join(vault, d, n);
      try {
        if (!insideVault(abs, rootReal)) continue;
        const st = fs.statSync(abs);
        if (st.isFile() && st.size <= MAX_BYTES) { files.push({ abs, name, rel: `${d}/${n}`, mtime: st.mtimeMs, size: st.size }); seen.add(name.toLowerCase()); }
      } catch { /* unlesbar */ }
    }
  }
  const sig = files.map((f) => `${f.rel}:${f.mtime}:${f.size}`).join("|");
  const hit = cache.get(vault);
  if (hit && hit.sig === sig) return hit.items;
  const items: ProjectInfo[] = [];
  for (const f of files) {
    let fm: Record<string, unknown> = {};
    try { fm = matter(fs.readFileSync(f.abs, "utf8")).data; } catch { /* kaputtes Frontmatter: nur Name */ }
    const lower = f.name.toLowerCase();
    const kw = new Set<string>([lower, lower.replace(/[-_]+/g, " ")]);
    for (const k of strs(fm.tags)) if (k.length >= 3 && !GENERIC.has(k)) kw.add(k);
    for (const k of strs(fm.aliases)) if (k.length >= 3) kw.add(k); // kurze Aliase („ai“) träfen zu viele Aufgaben
    items.push({ name: f.name, path: f.rel, ...(typeof fm.status === "string" ? { status: fm.status } : {}), keywords: [...kw] });
  }
  cache.set(vault, { sig, items });
  return items;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Wortgrenzen; längstes Stichwort gewinnt, Projekte mit Status ≠ fertig zuerst. */
export function matchProject(text: string, projects: ProjectInfo[]): { name: string; why: string } | null {
  const s = text.toLowerCase();
  let best: { name: string; kw: string; open: boolean } | null = null;
  for (const p of projects) {
    const open = p.status !== "fertig";
    for (const kw of p.keywords) {
      if (kw.length < 2 || !new RegExp(`(?<![\\p{L}\\p{N}])${esc(kw)}(?![\\p{L}\\p{N}])`, "u").test(s)) continue;
      if (!best || (open && !best.open) || (open === best.open && kw.length > best.kw.length)) best = { name: p.name, kw, open };
    }
  }
  return best ? { name: best.name, why: `Stichwort „${best.kw}“` } : null;
}

/** Quelle für die Auto-Zuordnung beim Anlegen (von registerProjectRoutes gesetzt). */
let active: (() => ProjectInfo[]) | null = null;
export const setProjectSource = (f: (() => ProjectInfo[]) | null) => { active = f; };
export const activeProjects = (): ProjectInfo[] => { try { return active?.() ?? []; } catch { return []; } };
