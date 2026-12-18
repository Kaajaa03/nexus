import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import type { VaultNoteInput } from "./suggest.ts";

const MAX_TOTAL = 2 * 1024 * 1024;

/** Reale Datei (Symlinks aufgelöst) muss im realen Vault liegen; Windows case-insensitiv. */
function insideVault(abs: string, rootReal: string): boolean {
  const real = fs.realpathSync(abs);
  const ci = process.platform === "win32";
  const rel = path.relative(ci ? rootReal.toLowerCase() : rootReal, ci ? real.toLowerCase() : real);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** Liest .md-Dateien (vault-relative Pfade) als Eingabe für suggestTasks; stoppt bei 2 MB gesamt. */
export function readVaultTodosInput(vaultDir: string, files: string[]): VaultNoteInput[] {
  let rootReal: string;
  try { rootReal = fs.realpathSync(vaultDir); } catch { return []; }
  const out: VaultNoteInput[] = [];
  let total = 0;
  for (const rel of files) {
    if (!rel.toLowerCase().endsWith(".md")) continue;
    const abs = path.resolve(vaultDir, rel);
    if (!abs.startsWith(path.resolve(vaultDir) + path.sep)) continue;
    try {
      if (!insideVault(abs, rootReal)) continue;
      const st = fs.statSync(abs);
      if (!st.isFile() || total + st.size > MAX_TOTAL) continue;
      total += st.size;
      const raw = fs.readFileSync(abs, "utf8");
      let fm: Record<string, unknown> = {};
      let body = raw;
      try { const m = matter(raw); fm = m.data; body = m.content; } catch { /* kaputtes Frontmatter: roh lesen */ }
      out.push({ path: rel.replace(/\\/g, "/"), title: path.basename(rel, ".md"), body, mtime: st.mtimeMs, frontmatter: fm });
    } catch { /* unlesbar: überspringen */ }
  }
  return out;
}
