import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, ConfigError } from "./config.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-cfg-"));
});
const write = (obj: unknown | string) => {
  const f = path.join(root, "nexus.config.json");
  fs.writeFileSync(f, typeof obj === "string" ? obj : JSON.stringify(obj));
  return f;
};

describe("loadConfig n8n", () => {
  it("Default ohne Key", () => {
    const c = loadConfig({ env: {}, root });
    expect(c.n8nUrl).toBe("http://127.0.0.1:5678");
    expect(c.n8nApiKey).toBeNull();
  });
  it("Env überschreibt Datei; Key aus N8N_API_KEY", () => {
    write({ n8nUrl: "http://localhost:6000/", n8nApiKey: "datei" });
    expect(loadConfig({ env: {}, root })).toMatchObject({ n8nUrl: "http://localhost:6000", n8nApiKey: "datei" });
    expect(loadConfig({ env: { NEXUS_N8N_URL: "http://127.0.0.1:7000", N8N_API_KEY: "env" }, root })).toMatchObject({ n8nUrl: "http://127.0.0.1:7000", n8nApiKey: "env" });
  });
  it("Nicht-lokale URL wird ignoriert", () => {
    expect(loadConfig({ env: { NEXUS_N8N_URL: "https://evil.example.com" }, root }).n8nUrl).toBe("http://127.0.0.1:5678");
    expect(loadConfig({ env: { NEXUS_N8N_URL: "http://127.0.0.1.evil.com" }, root }).n8nUrl).toBe("http://127.0.0.1:5678");
  });
});

describe("loadConfig", () => {
  it("defaults without file or env", () => {
    const c = loadConfig({ env: {}, root });
    expect(c.port).toBe(8800);
    expect(c.webPort).toBe(5180);
    expect(c.vault).toBe(path.join(root, "vault"));
    expect(c.vaultWrite).toBe(false);
    expect(c.paperclipUrl).toBe("http://127.0.0.1:3100");
    expect(c.dataDir).toBe(path.join(root, "server", "data"));
    expect(c.runsDir).toBe(c.dataDir);
  });
  it("file overrides defaults", () => {
    write({ port: 9000 });
    expect(loadConfig({ env: {}, root }).port).toBe(9000);
  });
  it("env overrides file", () => {
    write({ port: 9000 });
    expect(loadConfig({ env: { NEXUS_PORT: "9100" }, root }).port).toBe(9100);
  });
  it("relative vault resolves against root", () => {
    write({ vault: "my notes" });
    expect(loadConfig({ env: {}, root }).vault).toBe(path.join(root, "my notes"));
  });
  it("vault path with spaces and umlauts is kept", () => {
    const v = path.join(os.tmpdir(), "Müller Nutzer", "Vault");
    expect(loadConfig({ env: { NEXUS_VAULT: v }, root }).vault).toBe(v);
  });
  it("missing file is not an error", () => {
    expect(() => loadConfig({ env: {}, root, file: path.join(root, "nope.json") })).not.toThrow();
  });
  it("invalid json throws ConfigError naming the file", () => {
    write("{ not json");
    expect(() => loadConfig({ env: {}, root })).toThrow(/nexus\.config\.json/);
    expect(() => loadConfig({ env: {}, root })).toThrow(ConfigError);
  });
  it("non numeric port throws ConfigError", () => {
    expect(() => loadConfig({ env: { NEXUS_PORT: "abc" }, root })).toThrow(ConfigError);
  });
  it("trailing slash removed from paperclipUrl", () => {
    expect(loadConfig({ env: { PAPERCLIP_URL: "http://127.0.0.1:3100/" }, root }).paperclipUrl).toBe("http://127.0.0.1:3100");
  });
  it("NEXUS_VAULT_WRITE=1 enables vaultWrite", () => {
    expect(loadConfig({ env: { NEXUS_VAULT_WRITE: "1" }, root }).vaultWrite).toBe(true);
  });
  it("NEXUS_RUNS_DIR overrides runsDir only", () => {
    const c = loadConfig({ env: { NEXUS_RUNS_DIR: path.join(root, "runs") }, root });
    expect(c.runsDir).toBe(path.join(root, "runs"));
    expect(c.dataDir).toBe(path.join(root, "server", "data"));
  });
  it("bare claudeExe name resolves via PATH", () => {
    const bin = path.join(root, "bin"); fs.mkdirSync(bin);
    const name = process.platform === "win32" ? "myclaude.cmd" : "myclaude";
    fs.writeFileSync(path.join(bin, name), "x");
    write({ claudeExe: "myclaude" });
    const c = loadConfig({ env: { PATH: bin, PATHEXT: ".CMD" }, root });
    expect(c.claudeExe?.toLowerCase()).toBe(path.join(bin, name).toLowerCase());
  });
  it("absolute claudeExe path is kept", () => {
    const exe = path.join(root, "tools", "claude.cmd");
    write({ claudeExe: exe });
    expect(loadConfig({ env: { PATH: "" }, root }).claudeExe).toBe(exe);
  });
  it("github settings default to unset and can come from env", () => {
    const c = loadConfig({ env: {}, root });
    expect(c.githubToken).toBeNull();
    expect(c.githubApi).toBe("https://api.github.com");
    expect(loadConfig({ env: { NEXUS_GITHUB_USER: "user", NEXUS_GITHUB_API: "https://gh.example/api/v3/" }, root })).toMatchObject({ githubUser: "user", githubApi: "https://gh.example/api/v3" });
  });
  it("azure devops settings default to unset and come from env", () => {
    expect(loadConfig({ env: {}, root }).adoToken).toBeNull();
    expect(loadConfig({ env: { NEXUS_ADO_ORG: "firma", NEXUS_ADO_PROJECT: "P" }, root })).toMatchObject({ adoOrg: "firma", adoProject: "P" });
  });
  it("paperclipDir is unset by default and comes from file or env verbatim (WSL-Pfad wird nicht angetastet)", () => {
    expect(loadConfig({ env: {}, root }).paperclipDir).toBeNull();
    expect(loadConfig({ env: { NEXUS_PAPERCLIP_DIR: "/home/user/paperclip-nexus" }, root }).paperclipDir).toBe("/home/user/paperclip-nexus");
    write({ paperclipDir: "/home/user/paperclip-nexus" });
    expect(loadConfig({ env: {}, root }).paperclipDir).toBe("/home/user/paperclip-nexus");
  });
  it("caFile is unset by default and resolves relative paths against root", () => {
    expect(loadConfig({ env: {}, root }).caFile).toBeNull();
    expect(loadConfig({ env: { NEXUS_CA_FILE: "ca.pem" }, root }).caFile).toBe(path.join(root, "ca.pem"));
    write({ caFile: "pem/corp-ca.pem" });
    expect(loadConfig({ env: {}, root }).caFile).toBe(path.join(root, "pem", "corp-ca.pem"));
  });
  it("empty env value explicitly disables ado and github tokens even when the file has one", () => {
    write({ adoToken: "t", githubToken: "g" });
    expect(loadConfig({ env: { NEXUS_ADO_TOKEN: "", NEXUS_GITHUB_TOKEN: "" }, root })).toMatchObject({ adoToken: null, githubToken: null });
    expect(loadConfig({ env: {}, root })).toMatchObject({ adoToken: "t", githubToken: "g" });
  });
  it("ado pipeline filter defaults to empty and comes from file list or env comma list", () => {
    const c = loadConfig({ env: {}, root });
    expect(c.adoPipelines).toEqual([]);
    expect(c.adoUser).toBeNull();
    write({ adoPipelines: ["Golden Image", " CI "], adoUser: "ich@firma.de" });
    expect(loadConfig({ env: {}, root })).toMatchObject({ adoPipelines: ["Golden Image", "CI"], adoUser: "ich@firma.de" });
    expect(loadConfig({ env: { NEXUS_ADO_PIPELINES: "Golden Image,CI", NEXUS_ADO_USER: "ich@firma.de" }, root })).toMatchObject({ adoPipelines: ["Golden Image", "CI"], adoUser: "ich@firma.de" });
  });
  it("Arbeit-Defaults: maxParallel 2, Timeout 30, auto, kein defaultAgent; bypassPermissions wird abgelehnt", () => {
    expect(loadConfig({ env: {}, root })).toMatchObject({ maxParallel: 2, runTimeoutMin: 30, permissionMode: "auto", defaultAgent: null });
    write({ maxParallel: 0, runTimeoutMin: 5, permissionMode: "plan", defaultAgent: "kayy-scout" });
    expect(loadConfig({ env: {}, root })).toMatchObject({ maxParallel: 0, runTimeoutMin: 5, permissionMode: "plan", defaultAgent: "kayy-scout" });
    expect(loadConfig({ env: { NEXUS_MAX_PARALLEL: "1", NEXUS_PERMISSION_MODE: "acceptEdits" }, root })).toMatchObject({ maxParallel: 1, permissionMode: "acceptEdits" });
    expect(() => loadConfig({ env: { NEXUS_PERMISSION_MODE: "bypassPermissions" }, root })).toThrow(/nicht erlaubt/);
    write({ permissionMode: "bypassPermissions" });
    expect(() => loadConfig({ env: {}, root })).toThrow(/nicht erlaubt/);
    write({ maxParallel: 9 });
    expect(() => loadConfig({ env: {}, root })).toThrow(/maxParallel/);
  });
  it("claudeModel defaults to haiku and can be set", () => {
    expect(loadConfig({ env: {}, root }).claudeModel).toBe("haiku");
    expect(loadConfig({ env: { NEXUS_CLAUDE_MODEL: "sonnet" }, root }).claudeModel).toBe("sonnet");
  });
  it("wslDistro defaults to null and can be set by file or env", () => {
    expect(loadConfig({ env: {}, root }).wslDistro).toBeNull();
    write({ wslDistro: "Ubuntu" });
    expect(loadConfig({ env: {}, root }).wslDistro).toBe("Ubuntu");
    expect(loadConfig({ env: { NEXUS_WSL_DISTRO: "Debian" }, root }).wslDistro).toBe("Debian");
  });
  it("transcriptsDir and skillsDir default to the Claude folders in the home dir and can be overridden", () => {
    const c = loadConfig({ env: {}, root });
    expect(c.transcriptsDir).toBe(path.join(os.homedir(), ".claude", "projects"));
    expect(c.skillsDir).toBe(path.join(os.homedir(), ".claude", "skills"));
    expect(loadConfig({ env: { NEXUS_TRANSCRIPTS_DIR: path.join(root, "t") }, root }).transcriptsDir).toBe(path.join(root, "t"));
    expect(c.claudeAgentsDir).toBe(path.join(os.homedir(), ".claude", "agents"));
    expect(loadConfig({ env: { NEXUS_CLAUDE_AGENTS_DIR: path.join(root, "ag") }, root }).claudeAgentsDir).toBe(path.join(root, "ag"));
  });
});
