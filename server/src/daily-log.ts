import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { maskSecrets } from "./live.ts";
import { readStore, writeStore } from "./store.ts";

export type DailyLogResult = { ok: true; path: string } | { ok: false; error: string };

const pad = (n: number) => String(n).padStart(2, "0");
const MAX = 200;

/** Einzeilig, geschwärzt (erst schwärzen, dann kürzen), max. 200 Zeichen. */
function clean(text: string): string {
  const t = maskSecrets(text.replace(/\s+/g, " ").trim()).replace(/\bkey\s*[=:]\s*\S+/gi, "key=***");
  return t.length > MAX ? t.slice(0, MAX - 1) + "…" : t;
}

/** Realer Zielordner muss im realen Vault liegen (Symlinks aufgelöst, Windows case-insensitiv). */
function inside(dir: string, rootReal: string): boolean {
  const ci = process.platform === "win32";
  const rel = path.relative(ci ? rootReal.toLowerCase() : rootReal, ci ? dir.toLowerCase() : dir);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function appendDailyLog(vault: string, line: string, now = new Date()): DailyLogResult {
  try {
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const rootReal = fs.realpathSync(vault);
    const dirAbs = path.join(vault, "Mensch", "Daily");
    fs.mkdirSync(dirAbs, { recursive: true });
    if (!inside(fs.realpathSync(dirAbs), rootReal)) return { ok: false, error: "Pfad außerhalb des Vaults" };
    const file = path.join(dirAbs, `${day}.md`);
    if (fs.existsSync(file) && !inside(fs.realpathSync(file), rootReal)) return { ok: false, error: "Pfad außerhalb des Vaults" };

    const entry = `- ${pad(now.getHours())}:${pad(now.getMinutes())} – NEXUS: ${clean(line)}`;
    let src = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    const nl = /\r\n/.test(src) ? "\r\n" : "\n";
    if (!src) src = ["---", "type: daily", `created: ${day}`, `updated: ${day}`, "tags: [daily]", "---", "", `# ${day}`, "", "## Agent-Log", ""].join(nl);
    const lines = src.split(/\r?\n/);
    let h = lines.findIndex((l) => /^##\s+Agent-Log\s*$/.test(l));
    if (h < 0) {
      while (lines.length && lines[lines.length - 1] === "") lines.pop();
      lines.push("", "## Agent-Log");
      h = lines.length - 1;
    }
    let end = lines.findIndex((l, i) => i > h && /^##\s/.test(l));
    if (end < 0) end = lines.length;
    let at = end;
    while (at > h + 1 && lines[at - 1].trim() === "") at--;
    lines.splice(at, 0, entry);
    if (at === lines.length - 1) lines.push(""); // Datei endet mit Zeilenumbruch
    const out = lines.join(nl);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, out);
    fs.renameSync(tmp, file);
    return { ok: true, path: file };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Schalter `dailyLog` (persistent in <dataDir>/daily-log.json; Standard an, NEXUS_DAILY_LOG=0 = Standard aus). */
export class DailyLogSetting {
  private v: boolean | undefined;
  constructor(private file: string, private fallback: boolean, private writable: boolean) {
    const j = readStore<{ on?: unknown }>(file);
    if (typeof j?.on === "boolean") this.v = j.on;
  }
  get on() { return this.v ?? this.fallback; }
  set(on: boolean) { this.v = on; writeStore(this.file, { on }); }
  state() { return { on: this.on, writable: this.writable }; }
  /** Schreibt nur wenn Schalter an und Vault beschreibbar; Fehler nur loggen. */
  log(vault: string, line: string) {
    if (!this.on || !this.writable) return;
    const r = appendDailyLog(vault, line);
    if (!r.ok) console.error("[nexus] daily-log:", r.error);
  }
}

export function registerDailyLog(app: Hono, s: DailyLogSetting) {
  app.get("/api/settings/daily-log", (c) => c.json(s.state()));
  app.post("/api/settings/daily-log", async (c) => {
    const b = await c.req.json<{ on?: unknown }>().catch(() => ({}) as { on?: unknown });
    if (typeof b.on !== "boolean") return c.json({ error: "on (boolean) fehlt" }, 400);
    s.set(b.on);
    return c.json(s.state());
  });
}
