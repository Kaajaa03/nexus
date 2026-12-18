// Schmaler MCP-Client über Stdio (JSON-RPC 2.0, keine Zeilenumbrüche im Frame, kein SDK — npm install ist hier verboten).
// Nur lesend: Die Registry erlaubt pro Konnektor eine feste Liste von Lese-Werkzeugen, alles andere wird abgelehnt.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { McpServerConfig } from "./config.ts";
import type { GhPr } from "./github.ts";

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export class McpError extends Error {}

export interface McpTool { name: string; description?: string }
export interface McpContent { type: string; text?: string }
export interface McpToolResult { isError?: boolean; content?: McpContent[] }

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

export class McpStdioClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private buf = "";
  private nextId = 1;
  private pending = new Map<number, Pending>();
  serverInfo: { name: string; version: string } | null = null;

  constructor(private cfg: McpServerConfig, private timeoutMs = 15000, private callTimeoutMs = 30000) {}

  /** Startet den Prozess (falls nötig) und macht den Initialize-Handshake. */
  async connect(): Promise<{ name: string; version: string }> {
    const res = await this.request("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "nexus", version: "1.0.0" },
    }, this.timeoutMs);
    this.serverInfo = { name: String(res?.serverInfo?.name ?? "unbekannt"), version: String(res?.serverInfo?.version ?? "") };
    this.notify("notifications/initialized");
    return this.serverInfo;
  }

  async listTools(): Promise<McpTool[]> {
    const res = await this.request("tools/list", {}, this.callTimeoutMs);
    return Array.isArray(res?.tools) ? res.tools : [];
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<McpToolResult> {
    const res = await this.request("tools/call", { name, arguments: args }, this.callTimeoutMs);
    if (res?.isError) throw new McpError(toolResultText(res) || `Werkzeug "${name}" meldet einen Fehler.`);
    return res ?? { content: [] };
  }

  close(): void {
    this.failAll(new McpError("MCP-Verbindung geschlossen."));
    if (this.proc) { try { this.proc.kill(); } catch { /* schon tot */ } this.proc = null; }
  }

  private start(): ChildProcessWithoutNullStreams {
    if (this.proc) return this.proc;
    const p = spawn(this.cfg.command, this.cfg.args ?? [], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...this.cfg.env },
      windowsHide: true,
    });
    this.buf = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (chunk: string) => {
      this.buf += chunk;
      let i: number;
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.handleLine(line);
      }
    });
    p.stderr.setEncoding("utf8");
    p.stderr.on("data", (chunk: string) => console.error(`[mcp] ${this.cfg.command}: ${chunk.trim()}`));
    p.on("error", (e) => this.failAll(new McpError(`MCP-Server "${this.cfg.command}" nicht startbar: ${e.message}`)));
    p.on("exit", (code) => {
      this.proc = null;
      this.failAll(new McpError(`MCP-Server "${this.cfg.command}" wurde beendet (Code ${code ?? "?"}).`));
    });
    this.proc = p;
    return p;
  }

  private handleLine(line: string): void {
    let msg: { id?: number | string; error?: { message?: string }; result?: unknown };
    try { msg = JSON.parse(line); } catch { return; } // kein JSON → kein Frame (z. B. Bannertext auf stdout)
    if (msg.id === undefined || !this.pending.has(Number(msg.id))) return;
    const p = this.pending.get(Number(msg.id))!;
    clearTimeout(p.timer);
    this.pending.delete(Number(msg.id));
    if (msg.error) p.reject(new McpError(String(msg.error.message ?? JSON.stringify(msg.error))));
    else p.resolve(msg.result);
  }

  private notify(method: string, params: Record<string, unknown> = {}): void {
    const p = this.start();
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }

  private request(method: string, params: Record<string, unknown>, timeoutMs: number): Promise<any> {
    const p = this.start();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.close();
        reject(new McpError(`MCP-Server "${this.cfg.command}" antwortet nicht auf "${method}" (Timeout nach ${Math.round(timeoutMs / 1000)} s).`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      try { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); reject(new McpError(`MCP-Server nicht erreichbar: ${(e as Error).message}`)); }
    });
  }

  private failAll(err: Error): void {
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
  }
}

/** Text-Inhalt eines Tool-Ergebnisses (MCP liefert Inhalte als Content-Blöcke, GitHub als JSON-Text). */
export function toolResultText(res: McpToolResult): string {
  return (res.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
}

/** JSON aus einem Tool-Ergebnis; wenn der Text kein JSON ist, wird der Rohtext zurückgegeben. */
export function toolResultJson(res: McpToolResult): any {
  const t = toolResultText(res);
  try { return JSON.parse(t); } catch { return t; }
}

// ---- Registry: Konnektor = Name, Status, erlaubte Werkzeuge, Konfiguration (wie docs/architecture/INTEGRATIONS.md) ----

/** Lese-Werkzeuge des offiziellen GitHub-MCP-Servers, die dieser Konnektor benutzen darf. */
export const GITHUB_READ_TOOLS = ["search_issues", "get_pull_request_status", "list_pull_requests", "list_issues", "get_issue", "get_me"] as const;

export interface McpConnectorDef { id: string; name: string; allowedTools: readonly string[] }

/** Konnektor-Stufe: was gebaut ist (Statusvokabular wie in der Roadmap). */
export const CONNECTOR_STAGE = "implementiert+getestet";

export function connectorDefs(): McpConnectorDef[] {
  return [{ id: "github", name: "GitHub (MCP)", allowedTools: GITHUB_READ_TOOLS }];
}

export type ConnectorStatus = "nicht angebunden" | "verbunden" | "fehler";

export interface McpConnectorReport {
  id: string;
  name: string;
  stage: string;
  configured: boolean;
  status: ConnectorStatus;
  error?: string;
  allowedTools: readonly string[];
  /** Werkzeuge, die der Server tatsächlich anbietet (nur die erlaubten erscheinen hier). */
  tools: string[];
  serverInfo?: { name: string; version: string };
}

/** Prüft einen Konnektor: ohne Konfiguration ehrlich „nicht angebunden“, sonst Handshake + tools/list. */
export async function probeConnector(def: McpConnectorDef, cfg: McpServerConfig | null): Promise<McpConnectorReport> {
  const base = { id: def.id, name: def.name, stage: CONNECTOR_STAGE, allowedTools: def.allowedTools, tools: [] as string[] };
  if (!cfg) return { ...base, configured: false, status: "nicht angebunden" };
  const client = new McpStdioClient(cfg);
  try {
    await client.connect();
    const offered = new Set((await client.listTools()).map((t) => t.name));
    return {
      ...base,
      configured: true,
      status: "verbunden",
      tools: def.allowedTools.filter((t) => offered.has(t)),
      serverInfo: client.serverInfo ?? undefined,
    };
  } catch (e) {
    return { ...base, configured: true, status: "fehler", error: (e as Error).message };
  } finally {
    client.close();
  }
}

/** Ruft ein Werkzeug nur, wenn es auf der Erlaubt-Liste des Konnektors steht (strikt lesend). */
export async function callAllowedTool(client: McpStdioClient, allowedTools: readonly string[], name: string, args: Record<string, unknown> = {}): Promise<McpToolResult> {
  if (!allowedTools.includes(name)) throw new McpError(`Werkzeug "${name}" ist für diesen Konnektor nicht erlaubt (nur lesend: ${allowedTools.join(", ")}).`);
  return client.callTool(name, args);
}

// ---- GitHub-Konnektor: PRs, die auf dich warten, und eigene PRs mit Check-Status — gleiche Form wie der REST-Weg ----

/** GitHub-Benutzer für die Suche: Konfiguration hat Vorrang, sonst fragt der Konnektor den Server (get_me). */
export async function mcpUser(client: McpStdioClient, fallback: string | null, allowedTools: readonly string[] = GITHUB_READ_TOOLS): Promise<string> {
  if (fallback) return fallback;
  const d = toolResultJson(await callAllowedTool(client, allowedTools, "get_me"));
  const login = d?.login ?? d?.user?.login;
  if (!login) throw new McpError("Kein GitHub-Benutzer bekannt (githubUser setzen oder get_me am MCP-Server erlauben).");
  return String(login);
}

const searchItems = (res: McpToolResult): any[] => {
  const d = toolResultJson(res);
  return Array.isArray(d) ? d : Array.isArray(d?.items) ? d.items : [];
};

const repoOf = (it: any): string => {
  const m = /github\.com\/([^/]+)\/([^/]+)\/pull\/\d+/.exec(String(it.html_url ?? ""));
  if (m) return `${m[1]}/${m[2]}`;
  return String(it.repository_url ?? "").split("/repos/")[1] ?? "";
};

const prNumber = (it: any): number => Number(it.number);

function toGhPr(it: any, reason: GhPr["reason"], checks: GhPr["checks"]): GhPr {
  return {
    repo: repoOf(it),
    number: prNumber(it),
    title: String(it.title ?? ""),
    url: String(it.html_url ?? ""),
    author: String(it.user?.login ?? it.author?.login ?? ""),
    updated: String(it.updated_at ?? ""),
    draft: !!it.draft,
    checks,
    reason,
  };
}

const checkState = (st: any): GhPr["checks"] =>
  st?.state === "success" ? "ok" : st?.state === "failure" || st?.state === "error" ? "fehler" : st?.state === "pending" ? "läuft" : "unbekannt";

/** Holt PRs über den MCP-Server (search_issues + optional get_pull_request_status); Ergebnisform wie fetchPrs aus github.ts. */
export async function fetchPrsViaMcp(client: McpStdioClient, user: string, allowedTools: readonly string[] = GITHUB_READ_TOOLS): Promise<GhPr[]> {
  const tools = new Set((await client.listTools()).map((t) => t.name));
  if (!tools.has("search_issues")) throw new McpError(`MCP-Server bietet "search_issues" nicht (vorhanden: ${[...tools].join(", ") || "keine"}).`);
  const search = async (extra: string) =>
    searchItems(await callAllowedTool(client, allowedTools, "search_issues", { query: `is:pr is:open ${extra}:${user}`, per_page: 20 }));
  const [review, own] = await Promise.all([search("review-requested"), search("author")]);
  const rows: { it: any; reason: GhPr["reason"] }[] = [
    ...review.map((it: any) => ({ it, reason: "Review angefragt" as const })),
    ...own.map((it: any) => ({ it, reason: "Eigener PR" as const })),
  ].slice(0, 10);
  const withStatus = tools.has("get_pull_request_status");
  return Promise.all(rows.map(async ({ it, reason }) => {
    let checks: GhPr["checks"] = "unbekannt";
    if (withStatus) {
      const m = /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(String(it.html_url ?? ""));
      if (m) {
        try {
          checks = checkState(toolResultJson(await callAllowedTool(client, allowedTools, "get_pull_request_status", { owner: m[1], repo: m[2], pullNumber: Number(m[3]) })));
        } catch { /* Check-Status ist optional */ }
      }
    }
    return toGhPr(it, reason, checks);
  }));
}
