import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

export interface NoteMeta {
  path: string; // vault-relative, forward slashes
  title: string;
  mtime: number;
  size: number;
  tags: string[];
  props: Record<string, unknown>;
  links: string[]; // raw wikilink targets
}

const EXCLUDE_DIRS = new Set(["Archiv", "_testvault", "node_modules"]);
const WIKI = /(?<!!)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const EMBED = /!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const TAG = /(?:^|\s)#([\p{L}][\p{L}\p{N}_/-]*)/gu;

export class Vault {
  root: string;
  notes = new Map<string, NoteMeta>();
  byName = new Map<string, string[]>(); // lowercase basename -> paths
  files: string[] = [];

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  /** Resolve a vault-relative path; throws on traversal or hidden folders. */
  safe(rel: string): string {
    const abs = path.resolve(this.root, rel);
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) throw new Error("path outside vault");
    if (rel.split(/[\\/]/).some((s) => s.startsWith("."))) throw new Error("hidden path");
    return abs;
  }

  scan() {
    this.notes.clear();
    this.byName.clear();
    this.files = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith(".") || EXCLUDE_DIRS.has(e.name)) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else {
          const rel = path.relative(this.root, abs).split(path.sep).join("/");
          this.files.push(rel);
          if (e.name.endsWith(".md")) this.indexNote(rel, abs);
        }
      }
    };
    walk(this.root);
  }

  /**
   * Watcher: debounced full rescan on .md changes from outside.
   * Windows: recursive fs.watch. Linux (u. a. WSL): je Verzeichnis ein fs.watch,
   * zusätzlich ein Rescan-Ticker (NEX-46) — auf 9p/OneDrive-Mounts liefert
   * fs.watch keine Events, der Ticker fängt externe Änderungen trotzdem auf.
   */
  private rescanTimer: ReturnType<typeof setTimeout> | null = null;
  private watchers: fs.FSWatcher[] = [];
  private ticker: ReturnType<typeof setInterval> | null = null;
  private lastScan = 0;
  private onChanged?: (changed: string[]) => void;
  watch(onChanged?: (changed: string[]) => void) {
    if (this.ticker) return; // idempotent: zweiter watch() ruft nur den Callback um
    this.onChanged = onChanged;
    const dirs = process.platform === "win32" ? [this.root] : this.watchDirs();
    for (const d of dirs) {
      try {
        const w = fs.watch(d, { recursive: process.platform === "win32" }, (_e, name) => {
          const segs = String(name ?? "").split(/[\\/]/).filter(Boolean);
          if (!segs.length) return;
          if (segs.some((s) => s.startsWith(".") || EXCLUDE_DIRS.has(s))) return;
          if (!segs[segs.length - 1].endsWith(".md")) return; // auch skips *.nexus-tmp
          this.scheduleRescan();
        });
        w.on("error", () => { /* einzelne Mount-Probleme brechen den Watch nicht */ });
        this.watchers.push(w);
      } catch { /* Verzeichnis kurz weg — Ticker fängt's auf */ }
    }
    this.ticker = setInterval(() => {
      if (Date.now() - this.lastScan < 3000) return; // nach einem Rescan kurz ruhen lassen
      this.scheduleRescan();
    }, 1000);
    this.ticker.unref?.();
  }
  /** Beendet alle Watcher und den Ticker. */
  unwatch() {
    for (const w of this.watchers) { try { w.close(); } catch { /* schon zu */ } }
    this.watchers = [];
    if (this.ticker) { clearInterval(this.ticker); this.ticker = null; }
    if (this.rescanTimer) { clearTimeout(this.rescanTimer); this.rescanTimer = null; }
  }
  /** Alle Vault-Verzeichnisse für den Linux-Watch-Fallback (EXCLUDE_DIRS und hidden werden nicht rekurviert). */
  private watchDirs(): string[] {
    const out: string[] = [this.root];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name.startsWith(".") || EXCLUDE_DIRS.has(e.name)) continue;
        const abs = path.join(dir, e.name);
        out.push(abs);
        walk(abs);
      }
    };
    walk(this.root);
    return out;
  }
  /** Debounce → Rescan → Diff → Callback + SSE-Bus. */
  private scheduleRescan() {
    if (this.rescanTimer) clearTimeout(this.rescanTimer);
    this.rescanTimer = setTimeout(() => {
      this.rescanTimer = null;
      this.lastScan = Date.now();
      const before = new Map([...this.notes].map(([k, v]) => [k, v.mtime]));
      const beforeFiles = new Set(this.files);
      this.scan();
      const changed = new Set<string>();
      const at = Date.now();
      for (const [p, n] of this.notes) if (before.get(p) !== n.mtime) changed.add(p);
      for (const p of beforeFiles) if (!this.files.includes(p)) changed.add(p); // gelöscht (auch Nicht-MD)
      if (!changed.size) return;
      const paths = [...changed];
      this.onChanged?.(paths);
      for (const e of this.listeners) { try { e({ type: "vault-changed", paths, at }); } catch { /* einzelner Abonnement-Fehler bricht den Bus nicht */ } }
    }, 400);
  }
  /** SSE-Bus: Abo auf Vault-Änderungen, liefert Abmeldefunktion zurück. */
  private listeners: ((e: { type: string; paths: string[]; at: number }) => void)[] = [];
  onEvent(fn: (e: { type: string; paths: string[]; at: number }) => void): () => void {
    this.listeners.push(fn);
    return () => { this.listeners = this.listeners.filter((x) => x !== fn); };
  }

  private indexNote(rel: string, abs: string) {
    const st = fs.statSync(abs);
    let props: Record<string, unknown> = {};
    let body = "";
    try {
      const raw = fs.readFileSync(abs, "utf8");
      const fm = matter(raw);
      props = fm.data;
      body = fm.content;
    } catch {
      /* unreadable frontmatter: index without props */
    }
    const tags = new Set<string>();
    const pt = props.tags;
    if (Array.isArray(pt)) pt.forEach((t) => tags.add(String(t).replace(/^#/, "")));
    else if (typeof pt === "string") pt.split(/[,\s]+/).filter(Boolean).forEach((t) => tags.add(t.replace(/^#/, "")));
    const noCode = body.replace(/```[\s\S]*?```/g, "").replace(/`[^`]*`/g, "");
    for (const m of noCode.matchAll(TAG)) tags.add(m[1]);
    const links = new Set<string>();
    for (const m of noCode.matchAll(WIKI)) links.add(m[1].trim());
    for (const m of noCode.matchAll(EMBED)) links.add(m[1].trim());
    const base = path.posix.basename(rel, ".md");
    const meta: NoteMeta = { path: rel, title: base, mtime: st.mtimeMs, size: st.size, tags: [...tags], props, links: [...links] };
    this.notes.set(rel, meta);
    const k = base.toLowerCase();
    const cur = this.byName.get(k) ?? [];
    if (!cur.includes(rel)) this.byName.set(k, [...cur, rel]);
  }

  /** Resolve a wikilink target to a note path (path-qualified or basename). */
  resolve(target: string, from?: string): string | null {
    const t = target.replace(/\.md$/i, "");
    const exact = this.notes.get(t + ".md");
    if (exact) return exact.path;
    const cands = this.byName.get(path.posix.basename(t).toLowerCase()) ?? [];
    if (cands.length === 0) return null;
    const qualified = cands.filter((c) => c.toLowerCase().endsWith(t.toLowerCase() + ".md"));
    const pool = qualified.length ? qualified : cands;
    if (from) {
      const dir = path.posix.dirname(from);
      const near = pool.find((c) => path.posix.dirname(c) === dir);
      if (near) return near;
    }
    return pool[0];
  }

  tree() {
    type Node = { name: string; path: string; type: "dir" | "file"; children?: Node[] };
    const root: Node = { name: "", path: "", type: "dir", children: [] };
    for (const f of [...this.files].sort((a, b) => a.localeCompare(b, "de"))) {
      const parts = f.split("/");
      let cur = root;
      parts.forEach((p, i) => {
        const isFile = i === parts.length - 1;
        const pth = parts.slice(0, i + 1).join("/");
        let next = cur.children!.find((c) => c.name === p);
        if (!next) {
          next = isFile ? { name: p, path: pth, type: "file" } : { name: p, path: pth, type: "dir", children: [] };
          cur.children!.push(next);
        }
        cur = next;
      });
    }
    const sortRec = (n: Node) => {
      n.children?.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "de") : a.type === "dir" ? -1 : 1));
      n.children?.forEach(sortRec);
    };
    sortRec(root);
    return root.children;
  }

  graph() {
    const nodes = [...this.notes.values()].map((n) => ({
      id: n.path,
      label: n.title,
      folder: n.path.includes("/") ? n.path.split("/")[0] : "(root)",
      tags: n.tags,
      mtime: n.mtime,
    }));
    const edges: { source: string; target: string }[] = [];
    const seen = new Set<string>();
    let unresolved = 0;
    const unres = new Map<string, number>();
    for (const n of this.notes.values()) {
      for (const l of n.links) {
        const t = this.resolve(l, n.path);
        if (!t) {
          unresolved++;
          unres.set(n.path, (unres.get(n.path) ?? 0) + 1);
          continue;
        }
        if (t === n.path) continue;
        const key = n.path + "\u0000" + t;
        if (!seen.has(key)) {
          seen.add(key);
          edges.push({ source: n.path, target: t });
        }
      }
    }
    return { nodes: nodes.map((n) => ({ ...n, unres: unres.get(n.id) ?? 0 })), edges, unresolved };
  }

  backlinks(rel: string) {
    const out: string[] = [];
    for (const n of this.notes.values()) {
      if (n.path === rel) continue;
      if (n.links.some((l) => this.resolve(l, n.path) === rel)) out.push(n.path);
    }
    return out;
  }

  read(rel: string) {
    const abs = this.safe(rel);
    const st = fs.statSync(abs);
    const content = fs.readFileSync(abs, "utf8");
    const meta = this.notes.get(rel);
    return {
      path: rel,
      content,
      mtime: st.mtimeMs,
      props: meta?.props ?? {},
      tags: meta?.tags ?? [],
      outgoing: (meta?.links ?? []).map((l) => ({ target: l, resolved: this.resolve(l, rel) })),
      backlinks: this.backlinks(rel),
    };
  }

  /** Rohinhalt einer Notiz (für Executor/Verifikation). */
  readRaw(rel: string): string {
    return fs.readFileSync(this.safe(rel), "utf8");
  }

  search(q: string, limit = 40) {
    const needle = q.toLowerCase();
    const hits: { path: string; title: string; snippet: string; score: number }[] = [];
    for (const n of this.notes.values()) {
      let score = 0;
      if (n.title.toLowerCase().includes(needle)) score += 10;
      let snippet = "";
      try {
        const txt = fs.readFileSync(path.join(this.root, n.path), "utf8");
        const i = txt.toLowerCase().indexOf(needle);
        if (i >= 0) {
          score += 1;
          snippet = txt.slice(Math.max(0, i - 50), i + 90).replace(/\s+/g, " ");
        }
      } catch {
        /* skip */
      }
      if (score) hits.push({ path: n.path, title: n.title, snippet, score });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  /** Safe write: conflict check on mtime, backup of previous version, atomic replace. */
  /** Legt eine NEUE Notiz an. Überschreibt nie, nur .md, nur innerhalb des Vaults. */
  createNote(rel: string, content: string): { ok: true } | { ok: false; error: string } {
    if (!rel.endsWith(".md")) return { ok: false, error: "Nur .md-Notizen." };
    let abs: string;
    try { abs = this.safe(rel); } catch (e) { return { ok: false, error: (e as Error).message }; }
    if (fs.existsSync(abs)) return { ok: false, error: `Notiz existiert schon: ${rel}` };
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = abs + ".nexus-tmp";
    fs.writeFileSync(tmp, content, "utf8");
    fs.renameSync(tmp, abs);
    this.indexNote(rel, abs);
    return { ok: true };
  }

  write(rel: string, content: string, expectedMtime: number, backupDir: string) {
    if (!rel.endsWith(".md")) throw new Error("only .md writable");
    const abs = this.safe(rel);
    const st = fs.statSync(abs);
    if (Math.abs(st.mtimeMs - expectedMtime) > 1) return { conflict: true as const, mtime: st.mtimeMs };
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(abs, path.join(backupDir, `${stamp}__${rel.replace(/[\\/]/g, "__")}`));
    const tmp = abs + ".nexus-tmp";
    fs.writeFileSync(tmp, content, "utf8");
    fs.renameSync(tmp, abs);
    const mtime = fs.statSync(abs).mtimeMs;
    this.indexNote(rel, abs);
    return { conflict: false as const, mtime };
  }
}
