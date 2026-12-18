import { describe, it, expect, afterAll } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { McpStdioClient, McpError, connectorDefs, probeConnector, fetchPrsViaMcp, callAllowedTool, GITHUB_READ_TOOLS } from "./mcp.ts";

// Fake-MCP-Server als eigener Node-Prozess (kein Shell-Aufruf, Argumente werden direkt übergeben).
const tmpDirs: string[] = [];
function fakeServer(script: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-mcp-"));
  tmpDirs.push(dir);
  const file = path.join(dir, "fake-mcp.mjs");
  fs.writeFileSync(file, script);
  return file;
}

const FAKE_GH = `
const pr = (n, extra = {}) => ({
  number: n, title: "PR " + n,
  html_url: "https://github.com/koje/nexus/pull/" + n,
  user: { login: "anna" }, updated_at: "2026-11-28T10:00:00Z", draft: false,
  repository_url: "https://api.github.com/repos/koje/nexus", ...extra,
});
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: "2024-11-05", serverInfo: { name: "fake-gh", version: "0.1.0" }, capabilities: {} } });
    else if (m.id !== undefined && m.method === "tools/list") send({ id: m.id, result: { tools: [{ name: "search_issues" }, { name: "get_pull_request_status" }] } });
    else if (m.id !== undefined && m.method === "tools/call") {
      if (m.params.name === "search_issues") {
        const q = String(m.params.arguments.query);
        const items = q.includes("review-requested") ? [pr(5)] : q.includes("author:") ? [pr(7, { user: { login: "user" }, draft: true })] : [];
        send({ id: m.id, result: { isError: false, content: [{ type: "text", text: JSON.stringify({ total_count: items.length, items }) }] } });
      } else if (m.params.name === "get_pull_request_status") {
        if (m.params.arguments.pullNumber === 999) { send({ id: m.id, error: { message: "PR nicht gefunden" } }); continue; }
        const s = m.params.arguments.pullNumber === 5 ? "success" : "failure";
        send({ id: m.id, result: { isError: false, content: [{ type: "text", text: JSON.stringify({ state: s, statuses: [] }) }] } });
      } else send({ id: m.id, error: { message: "unbekanntes Werkzeug" } });
    }
  }
});
function send(o) { process.stdout.write(JSON.stringify(o) + "\\n"); }
`;

describe("McpStdioClient", () => {
  it("handshake, tools/list und tools/call über Stdio", async () => {
    const c = new McpStdioClient({ command: process.execPath, args: [fakeServer(FAKE_GH)] }, 10000);
    try {
      expect(await c.connect()).toEqual({ name: "fake-gh", version: "0.1.0" });
      expect((await c.listTools()).map((t) => t.name)).toEqual(["search_issues", "get_pull_request_status"]);
      const r = await c.callTool("search_issues", { query: "is:pr is:open review-requested:octocat" });
      expect(JSON.parse(r.content![0].text!)).toMatchObject({ total_count: 1 });
    } finally { c.close(); }
  });

  it("meldet Tool-Fehler mit lesbarer Nachricht", async () => {
    const c = new McpStdioClient({ command: process.execPath, args: [fakeServer(FAKE_GH)] }, 10000);
    try {
      await c.connect();
      await expect(c.callTool("get_pull_request_status", { owner: "o", repo: "r", pullNumber: 999 })).rejects.toThrow(/PR nicht gefunden/);
    } finally { c.close(); }
  });

  it("nicht startbarer Prozess wird ehrlich als Fehler gemeldet", async () => {
    const c = new McpStdioClient({ command: `nexus-gibt-es-nicht-${Date.now()}`, args: [] }, 5000);
    await expect(c.connect()).rejects.toThrow(/nicht startbar|nicht antwortet|beendet/);
    c.close();
  });
});

describe("Registry", () => {
  it("ohne Konfiguration ehrlich „nicht angebunden“ (ohne Prozessstart)", async () => {
    const r = await probeConnector(connectorDefs()[0], null);
    expect(r).toMatchObject({ id: "github", configured: false, status: "nicht angebunden", stage: "implementiert+getestet" });
    expect(r.allowedTools).toContain("search_issues");
  });

  it("verbundener Server meldet Status und gefilterte Werkzeuge", async () => {
    const r = await probeConnector(connectorDefs()[0], { command: process.execPath, args: [fakeServer(FAKE_GH)] });
    expect(r.status).toBe("verbunden");
    expect(r.tools).toEqual(["search_issues", "get_pull_request_status"]);
    expect(r.serverInfo).toEqual({ name: "fake-gh", version: "0.1.0" });
  });

  it("Fehlerfall nennt die Ursache, aber keine Zugangsdaten", async () => {
    const r = await probeConnector(connectorDefs()[0], { command: `nexus-gibt-es-nicht-${Date.now()}`, env: { GITHUB_TOKEN: "ghp_geheim123" } });
    expect(r.status).toBe("fehler");
    expect(r.error).toMatch(/nicht startbar|nicht antwortet|beendet/);
    expect(r.error).not.toContain("geheim123");
  });
});

describe("fetchPrsViaMcp", () => {
  it("bildet PRs mit Grund und Check-Status auf die Meldetableau-Form ab", async () => {
    const c = new McpStdioClient({ command: process.execPath, args: [fakeServer(FAKE_GH)] }, 10000);
    try {
      await c.connect();
      const r = await fetchPrsViaMcp(c, "user");
      expect(r.map((p) => `${p.reason}:${p.number}:${p.checks}`)).toEqual(["Review angefragt:5:ok", "Eigener PR:7:fehler"]);
      expect(r[0]).toMatchObject({ repo: "koje/nexus", title: "PR 5", url: "https://github.com/koje/nexus/pull/5", author: "anna" });
      expect(r[1]).toMatchObject({ author: "user", draft: true });
    } finally { c.close(); }
  });

  it("leht Werkzeuge ab, die nicht auf der Erlaubt-Liste stehen", async () => {
    const c = new McpStdioClient({ command: process.execPath, args: [fakeServer(FAKE_GH)] }, 10000);
    try {
      await c.connect();
      await expect(callAllowedTool(c, ["search_issues"], "create_issue", {})).rejects.toThrow(McpError);
      await expect(callAllowedTool(c, ["search_issues"], "create_issue", {})).rejects.toThrow(/nicht erlaubt.*nur lesend/);
      // Erlaubtes Werkzeug geht durch.
      expect((await callAllowedTool(c, GITHUB_READ_TOOLS, "search_issues", { query: "is:pr" })).isError).toBe(false);
    } finally { c.close(); }
  });

  it("Server ohne search_issues wird mit klarem Hinweis abgelehnt", async () => {
    const file = fakeServer(`
      let buf = ""; process.stdin.setEncoding("utf8");
      process.stdin.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\\n")) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l) continue; let m; try { m = JSON.parse(l); } catch { continue; }
        if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: "2024-11-05", serverInfo: { name: "leer", version: "0" }, capabilities: {} } });
        else if (m.id !== undefined) send({ id: m.id, result: { tools: [] } });
      } });
      function send(o) { process.stdout.write(JSON.stringify(o) + "\\n"); }
    `);
    const c = new McpStdioClient({ command: process.execPath, args: [file] }, 10000);
    try {
      await c.connect();
      await expect(fetchPrsViaMcp(c, "user")).rejects.toThrow(/bietet "search_issues" nicht/);
    } finally { c.close(); }
  });
});

// Aufräumen: nur die eigenen Temp-Verzeichnisse (best effort, Windows-Datei-Locks dürfen nicht stören).
afterAll(() => {
  for (const d of tmpDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* beim nächsten Lauf wieder da */ }
  }
});
