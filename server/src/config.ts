// Zentrale Konfiguration. Priorität: Umgebungsvariablen > nexus.config.json > Defaults.
// Importiert nur node:-Module, damit auch scripts/*.mjs (Node-Type-Stripping) sie laden können.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_PRICES, parsePrices, type Price } from "./pricing.ts";
import { fileURLToPath } from "node:url";

/** Ein MCP-Server (Stdio-Transport): Befehl plus optionale Argumente/Umgebung, Zugangsdaten nur lokal. */
export interface McpServerConfig { command: string; args?: string[]; env?: Record<string, string> }

export interface NexusConfig {
  root: string;
  vault: string;
  vaultWrite: boolean;
  port: number;
  webPort: number;
  dataDir: string;
  runsDir: string;
  paperclipUrl: string;
  paperclipStart: string | null;
  paperclipCwd: string | null;
  /** Paperclip-Basisverzeichnis (Pfad in WSL-Form, z. B. /home/user/paperclip-nexus); paperclip.sh nutzt es als BASE. */
  paperclipDir: string | null;
  paperclipFeedbackScript: string | null;
  wslDistro: string | null;
  transcriptsDir: string;
  skillsDir: string;
  /** Weitere Skill-Ordner (z. B. Plugin-Ordner), nur lesend für den Skill-Katalog. */
  skillDirs: string[];
  /** Lokale Claude-Code-Agents (Markdown mit Frontmatter) für die Mannschaft. */
  claudeAgentsDir: string;
  /** Coach Stufe 3: Coach-Entwürfe ohne bestehende Zieldatei automatisch anlegen (opt-in). */
  coachAutoDraft: boolean;
  claudeExe: string | null;
  claudeModel: string;
  /** Lokale Arbeit (Tab Arbeit): Standard-Agent ohne Treffer, Parallelität (0 = unbegrenzt), Timeout je Lauf, Rechte-Modus (nie bypassPermissions). */
  defaultAgent: string | null;
  maxParallel: number;
  runTimeoutMin: number;
  permissionMode: string;
  githubToken: string | null;
  githubApi: string;
  githubUser: string | null;
  adoOrg: string | null;
  adoProject: string | null;
  adoToken: string | null;
  adoPipelines: string[];
  adoUser: string | null;
  /** MCP-Server nach Konnektor-ID (z. B. "github"); ohne Eintrag ist der Konnektor ehrlich „nicht angebunden“. */
  mcpServers: Record<string, McpServerConfig>;
  /** Zombie-Wächter (NEX-64): stille Paperclip-Läufe erkennen; Auto-Stopp nur nach Freigabe. */
  zombieWatch: boolean;
  zombieSilenceMin: number;
  zombieMinAgeMin: number;
  zombieAutoCancel: boolean;
  /** Optionale PEM-CA-Datei (z. B. Zscaler hinter Corporate-Proxy); dev.mjs setzt sie als NODE_EXTRA_CA_CERTS. */
  caFile: string | null;
  /** Globaler Hotkey der Electron-Hülle (Electron-Format, z. B. "Super+Space"); nur desktop/main.mjs liest ihn. */
  desktopHotkey: string | null;
  /** n8n (hybrid): nur lokale Adresse; API-Key nur aus Env/Datei, nie im Log oder in Antworten. */
  n8nUrl: string;
  n8nApiKey: string | null;
  prices: Record<string, Price>;
}

export const PERMISSION_MODES = ["auto", "acceptEdits", "plan", "dontAsk"];

export class ConfigError extends Error {}

type FileCfg = Partial<Record<keyof Omit<NexusConfig, "root">, unknown>>;

export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";") : [""];
  for (const d of dirs) {
    for (const e of exts) {
      const p = path.join(d, name + e.toLowerCase());
      if (fs.existsSync(p)) return p;
      const q = path.join(d, name + e);
      if (fs.existsSync(q)) return q;
    }
  }
  return null;
}

function toPort(v: unknown, label: string, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new ConfigError(`${label}: ungültiger Port "${String(v)}"`);
  return n;
}

function toMinutes(v: unknown, label: string, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 10080) throw new ConfigError(`${label}: ungültige Minutenzahl "${String(v)}"`);
  return n;
}

function toParallel(v: unknown, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 8) throw new ConfigError(`maxParallel: ungültiger Wert "${String(v)}" (0–8, 0 = unbegrenzt)`);
  return n;
}

const N8N_DEFAULT = "http://127.0.0.1:5678";
function toN8nUrl(v: string | undefined): string {
  if (!v) return N8N_DEFAULT;
  const u = v.replace(/[/]+$/, "");
  if (/^https?:[/][/](127[.]0[.]0[.]1|localhost)(:[0-9]{1,5})?$/i.test(u)) return u;
  console.warn("[nexus] n8nUrl ignoriert: nur http(s)://127.0.0.1 oder localhost erlaubt.");
  return N8N_DEFAULT;
}

export function loadConfig(opts: { env?: NodeJS.ProcessEnv; file?: string; root?: string } = {}): NexusConfig {
  const env = opts.env ?? process.env;
  const root = opts.root ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const file = opts.file ?? path.join(root, "nexus.config.json");

  let f: FileCfg = {};
  if (fs.existsSync(file)) {
    try {
      f = JSON.parse(fs.readFileSync(file, "utf8")) as FileCfg;
    } catch (e) {
      throw new ConfigError(`${file} ist kein gültiges JSON: ${(e as Error).message}`);
    }
  }

  const abs = (p: string) => path.resolve(root, p);
  const str = (envVal: string | undefined, fileVal: unknown): string | undefined =>
    envVal !== undefined && envVal !== "" ? envVal : typeof fileVal === "string" && fileVal !== "" ? fileVal : undefined;

  const dataDir = abs(str(env.NEXUS_DATA, f.dataDir) ?? path.join("server", "data"));
  const claude = str(env.NEXUS_CLAUDE_EXE, f.claudeExe);

  return {
    root,
    vault: abs(str(env.NEXUS_VAULT, f.vault) ?? "vault"),
    vaultWrite: env.NEXUS_VAULT_WRITE !== undefined ? env.NEXUS_VAULT_WRITE === "1" : f.vaultWrite === true,
    port: toPort(env.NEXUS_PORT ?? f.port, "port", 8800),
    webPort: toPort(env.NEXUS_WEB_PORT ?? f.webPort, "webPort", 5180),
    dataDir,
    runsDir: abs(str(env.NEXUS_RUNS_DIR, f.runsDir) ?? dataDir),
    paperclipUrl: (str(env.PAPERCLIP_URL, f.paperclipUrl) ?? "http://127.0.0.1:3100").replace(/\/+$/, ""),
    // Leerer Wert im Env ausdrücklich = deaktiviert (sonst fällt "" auf die Datei zurück und startet Paperclip doch, z. B. im E2E).
    paperclipStart: env.NEXUS_PAPERCLIP_START === "" ? null : str(env.NEXUS_PAPERCLIP_START, f.paperclipStart) ?? null,
    paperclipCwd: str(env.NEXUS_PAPERCLIP_CWD, f.paperclipCwd) ?? null,
    paperclipDir: str(env.NEXUS_PAPERCLIP_DIR, f.paperclipDir) ?? null,
    paperclipFeedbackScript: str(env.NEXUS_PAPERCLIP_FEEDBACK_SCRIPT, f.paperclipFeedbackScript) ?? null,
    wslDistro: str(env.NEXUS_WSL_DISTRO, f.wslDistro) ?? null,
    // Zombie-Wächter: Erkennen ist Standard an (read-only); der Auto-Stopp bleibt bis zur Freigabe aus (NEX-63/64).
    zombieWatch: env.NEXUS_ZOMBIE_WATCH === "" ? false : env.NEXUS_ZOMBIE_WATCH !== undefined ? env.NEXUS_ZOMBIE_WATCH === "1" : f.zombieWatch !== false,
    zombieSilenceMin: toMinutes(env.NEXUS_ZOMBIE_SILENCE_MIN ?? f.zombieSilenceMin, "zombieSilenceMin", 30),
    zombieMinAgeMin: toMinutes(env.NEXUS_ZOMBIE_MIN_AGE_MIN ?? f.zombieMinAgeMin, "zombieMinAgeMin", 5),
    zombieAutoCancel: env.NEXUS_ZOMBIE_AUTO_CANCEL === "" ? false : env.NEXUS_ZOMBIE_AUTO_CANCEL !== undefined ? env.NEXUS_ZOMBIE_AUTO_CANCEL === "1" : f.zombieAutoCancel === true,
    caFile: (() => {
      const v = str(env.NEXUS_CA_FILE, (f as Record<string, unknown>).caFile);
      return v ? abs(v) : null;
    })(),
    transcriptsDir: abs(str(env.NEXUS_TRANSCRIPTS_DIR, f.transcriptsDir) ?? path.join(os.homedir(), ".claude", "projects")),
    skillsDir: abs(str(env.NEXUS_SKILLS_DIR, f.skillsDir) ?? path.join(os.homedir(), ".claude", "skills")),
    skillDirs: (env.NEXUS_SKILL_DIRS !== undefined ? env.NEXUS_SKILL_DIRS.split(path.delimiter) : Array.isArray(f.skillDirs) ? (f.skillDirs as unknown[]).map(String) : []).map((x) => x.trim()).filter(Boolean).map(abs),
    claudeAgentsDir: abs(str(env.NEXUS_CLAUDE_AGENTS_DIR, f.claudeAgentsDir) ?? path.join(os.homedir(), ".claude", "agents")),
    coachAutoDraft: env.NEXUS_COACH_AUTO_DRAFT !== undefined ? env.NEXUS_COACH_AUTO_DRAFT === "1" : f.coachAutoDraft === true,
    // Leerer Wert im Env ausdrücklich = deaktiviert (wie paperclipStart), damit z. B. das E2E echte Tokens neutralisieren kann.
    githubToken: env.NEXUS_GITHUB_TOKEN === "" ? null : str(env.NEXUS_GITHUB_TOKEN, f.githubToken) ?? null,
    githubApi: (str(env.NEXUS_GITHUB_API, f.githubApi) ?? "https://api.github.com").replace(/[/]+$/, ""),
    githubUser: str(env.NEXUS_GITHUB_USER, f.githubUser) ?? null,
    adoOrg: str(env.NEXUS_ADO_ORG, f.adoOrg) ?? null,
    adoProject: str(env.NEXUS_ADO_PROJECT, f.adoProject) ?? null,
    adoToken: env.NEXUS_ADO_TOKEN === "" ? null : str(env.NEXUS_ADO_TOKEN, f.adoToken) ?? null,
    adoPipelines: (() => {
      const raw = env.NEXUS_ADO_PIPELINES !== undefined && env.NEXUS_ADO_PIPELINES !== ""
        ? env.NEXUS_ADO_PIPELINES.split(",")
        : Array.isArray(f.adoPipelines) ? (f.adoPipelines as unknown[]).map(String) : [];
      return raw.map((s) => s.trim()).filter(Boolean);
    })(),
    adoUser: str(env.NEXUS_ADO_USER, f.adoUser) ?? null,
    mcpServers: (() => {
      const out: Record<string, McpServerConfig> = {};
      const fileVal = (f as Record<string, unknown>).mcpServers;
      // IDs aus der Datei plus alle, die über die Umgebung gesetzt werden (NEXUS_MCP_<ID>_CMD, leere = ausdrücklich aus).
      const ids = new Set<string>(fileVal && typeof fileVal === "object" && !Array.isArray(fileVal) ? Object.keys(fileVal) : []);
      for (const key of Object.keys(env)) {
        const m = /^NEXUS_MCP_([A-Z0-9_]+)_CMD$/.exec(key);
        if (m) ids.add(m[1].toLowerCase());
      }
      for (const id of ids) {
        const suffix = id.toUpperCase();
        const cmd = env[`NEXUS_MCP_${suffix}_CMD`];
        if (cmd === "") continue; // leerer Env-Wert = Konnektor ausdrücklich deaktiviert (wie NEXUS_GITHUB_TOKEN)
        const entry = fileVal && typeof fileVal === "object" ? (fileVal as Record<string, unknown>)[id] : null;
        const command = cmd && cmd !== "" ? cmd : typeof (entry as { command?: unknown })?.command === "string" ? (entry as { command: string }).command : null;
        if (!command) continue;
        const parseJson = <T,>(raw: string | undefined, fallback: T): T => {
          if (raw === undefined || raw === "") return fallback;
          try { return JSON.parse(raw) as T; } catch { throw new ConfigError(`mcpServers.${id}: NEXUS_MCP_${suffix}_ARGS/_ENV muss gültiges JSON sein.`); }
        };
        const fileEntry = (entry ?? {}) as { args?: unknown; env?: unknown };
        out[id] = {
          command,
          args: parseJson<string[]>(env[`NEXUS_MCP_${suffix}_ARGS`], Array.isArray(fileEntry.args) ? (fileEntry.args as unknown[]).map(String) : []),
          env: parseJson<Record<string, string>>(env[`NEXUS_MCP_${suffix}_ENV`], fileEntry.env && typeof fileEntry.env === "object" ? Object.fromEntries(Object.entries(fileEntry.env).map(([k, v]) => [k, String(v)])) : {}),
        };
      }
      return out;
    })(),
    n8nUrl: toN8nUrl(str(env.NEXUS_N8N_URL, (f as Record<string, unknown>).n8nUrl)),
    n8nApiKey: str(env.N8N_API_KEY, (f as Record<string, unknown>).n8nApiKey) ?? null,
    prices: { ...DEFAULT_PRICES, ...parsePrices((f as Record<string, unknown>).prices) },
    defaultAgent: str(env.NEXUS_DEFAULT_AGENT, f.defaultAgent) ?? null,
    maxParallel: toParallel(env.NEXUS_MAX_PARALLEL ?? f.maxParallel, 2),
    runTimeoutMin: toMinutes(env.NEXUS_RUN_TIMEOUT_MIN ?? f.runTimeoutMin, "runTimeoutMin", 30),
    permissionMode: (() => {
      const m = str(env.NEXUS_PERMISSION_MODE, f.permissionMode) ?? "auto";
      if (!PERMISSION_MODES.includes(m)) throw new ConfigError(`permissionMode: "${m}" nicht erlaubt (auto, acceptEdits, plan, dontAsk)`);
      return m;
    })(),
    claudeModel: str(env.NEXUS_CLAUDE_MODEL, f.claudeModel) ?? "haiku",
    claudeExe: claude ? (path.isAbsolute(claude) || claude.includes("/") || claude.includes(path.sep) ? abs(claude) : findOnPath(claude, env)) : findOnPath("claude", env),
    desktopHotkey: str(env.NEXUS_DESKTOP_HOTKEY, f.desktopHotkey) ?? null,
  };
}
