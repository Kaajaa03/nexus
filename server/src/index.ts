import { config } from "./config-instance.ts";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { scan, type CoachReport } from "./coach.ts";
import { CoachDrafts } from "./coach-drafts.ts";
import { parseOperate } from "./operate.ts";
import { scanLive } from "./live.ts";
import { crewReport, type CrewReport } from "./crew.ts";
import { fetchPrs, type GhPr } from "./github.ts";
import { connectorDefs, fetchPrsViaMcp, mcpUser, probeConnector, McpStdioClient } from "./mcp.ts";
import { fetchAdo, type AdoItem } from "./ado.ts";
import { Automations, RunRefused, type Automation } from "./automations.ts";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { streamSSE } from "hono/streaming";
import { Vault } from "./vault.js";
import { Engine } from "./runs.js";
import * as pcx from "./paperclip.js";
import { ZombieWatch } from "./zombie-watch.js";
import { BoardWatch } from "./board-watch.js";
import { registerAgentsExt } from "./ext-agents.js";
import { registerDelegation, dispatchTask, forwardTaskComment } from "./ext-delegation.js";
import { registerWissen, WissenSettings } from "./wissen.ts";
import { Audit, type AuditKind } from "./audit.ts";
import { registerSkills, SkillCatalog } from "./skills.ts";
import { registerTaskCreate, registerWork, WorkSettings, workEndAudit } from "./work-routes.ts";
import { WorkRunner } from "./work-runner.ts";
import { WorkChat } from "./work-chat.ts";
import { registerSuggestions } from "./suggest-routes.ts";
import { askPlan } from "./task-plan.ts";
import { N8n } from "./n8n.ts";
import { registerN8n } from "./n8n-routes.ts";
import { registerProjects } from "./project-routes.ts";
import { buildFeed, registerVerlaufWeek, scanSessions } from "./verlauf-feed.ts";
import { readSessionDetail, SESSION_ID_RE } from "./session-detail.ts";
import { makeAsk } from "./ask.ts";
import { DailyLogSetting, registerDailyLog } from "./daily-log.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const VAULT = config.vault;
const PORT = config.port;
const WRITABLE = config.vaultWrite; // explicit opt-in
const BACKUPS = path.join(config.dataDir, "backups");

const vault = new Vault(VAULT);
const t0 = Date.now();
vault.scan();
console.log(`[nexus] vault ${VAULT}: ${vault.notes.size} notes, ${vault.files.length} files, ${Date.now() - t0}ms`);
vault.watch((changed) => console.log(`[nexus] rescan: ${vault.notes.size} notes, ${vault.files.length} files (geändert: ${changed.length})`));

const engine = new Engine(vault, config.runsDir);
// Audit-Log (append-only, NEX-56): jede schreibende/nach außen wirkende Aktion hängt eine Zeile an, nie überschreiben.
const audit = new Audit(path.join(config.dataDir, "audit", "audit.jsonl"));
const logAudit = (kind: AuditKind, what: string, target?: string, approved?: boolean, detail?: string) => {
  try { audit.append({ kind, what, target, approved, detail }); } catch (e) { console.error("[nexus] audit:", e); }
};
const workSettings = new WorkSettings(path.join(config.dataDir, "work-settings.json"), config.maxParallel);
const workChat = new WorkChat(path.join(config.dataDir, "work-chat"));
// Skill-Katalog: nur lesen; Nutzungszahlen aus dem Coach-Cache, falls schon gescannt (kein eigener Scan).
const skillCatalog = new SkillCatalog(() => [config.skillsDir, ...config.skillDirs], () => Object.fromEntries(coachCache?.report.skills.used.map((u) => [u.name, u.count]) ?? []));
const dailyLog = new DailyLogSetting(path.join(config.dataDir, "daily-log.json"), process.env.NEXUS_DAILY_LOG !== "0", WRITABLE);
const workRunner = new WorkRunner(engine, {
  chat: workChat,
  exe: config.claudeExe, permissionMode: config.permissionMode, timeoutMin: config.runTimeoutMin, maxParallel: () => workSettings.maxParallel,
  onEnd: (t, state) => {
    logAudit("aufgabe", workEndAudit(t, state), t.id);
    if (state === "fertig") dailyLog.log(VAULT, `Agent fertig: ${t.work?.agent ?? "ohne Agent"} – ${t.title}`);
    else if (state === "fehler") dailyLog.log(VAULT, `Agent-Fehler: ${t.title}`);
  },
});
workRunner.onBoot();
// Beim normalen Beenden keine Claude-Kindprozesse zurücklassen.
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { workRunner.stopAll(); process.exit(0); });
const app = new Hono();

// localhost-only guard (Host header) against DNS-rebinding
app.use("*", async (c, next) => {
  const host = (c.req.header("host") ?? "").split(":")[0];
  if (!["127.0.0.1", "localhost"].includes(host)) return c.text("forbidden", 403);
  await next();
});

// 500s waren bisher unsichtbar („Fehler 500“ ohne Ursache): Log + echte Nachricht statt nur Statuscode.
app.onError((err, c) => {
  console.error(`[nexus] ${c.req.method} ${c.req.path} → 500: ${err.message}\n${err.stack ?? ""}`);
  return c.json({ error: err.message }, 500);
});

app.get("/api/health", (c) =>
  c.json({ ok: true, vault: { notes: vault.notes.size, files: vault.files.length, writable: WRITABLE } }),
);
app.get("/api/tree", (c) => c.json(vault.tree()));
app.get("/api/graph", (c) => c.json(vault.graph()));
app.get("/api/search", (c) => c.json(vault.search(c.req.query("q") ?? "")));
app.get("/api/tags", (c) => {
  const m = new Map<string, number>();
  for (const n of vault.notes.values()) n.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1));
  return c.json([...m].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count));
});
app.get("/api/recent", (c) =>
  c.json(
    [...vault.notes.values()]
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, Number(c.req.query("n") ?? 12))
      .map((n) => ({ path: n.path, title: n.title, mtime: n.mtime })),
  ),
);
app.get("/api/overview", (c) =>
  c.json(
    [...vault.notes.values()].map((n) => {
      const s = (v: unknown) => (typeof v === "string" ? v.trim() || null : typeof v === "number" ? String(v) : null);
      return { path: n.path, title: n.title, mtime: n.mtime, type: s(n.props.type), status: s(n.props.status), prioritaet: s(n.props.prioritaet) };
    }),
  ),
);
app.get("/api/note", (c) => {
  const p = c.req.query("path") ?? "";
  try {
    return c.json(vault.read(p));
  } catch (e) {
    return c.json({ error: String((e as Error).message) }, 404);
  }
});
// NEX-46: Externe Vault-Änderungen in Echtzeit (Dateiwächter → Rescan → SSE-Bus).
// Der Callback muss so lange laufen, wie der Stream offen ist: streamSSE() wartet auf cb()
// und ruft danach close() auf (hono finally) — ein sofort auflösender cb würde den Stream
// sofort beenden. Daher: Abo anlegen + While-Loop bis Abort (wie /api/runs/:id/events).
app.get("/api/vault/events", (c) =>
  streamSSE(c, async (stream) => {
    const off = vault.onEvent((e) => void stream.writeSSE({ data: JSON.stringify(e) }));
    stream.onAbort(() => off());
    // Halte den Stream offen, bis der Client geht (abort) — kein Timeout:
    // Vault-Änderungen sind ereignisgetrieben, ein Timeout würde die Verbindung kappen.
    while (!stream.aborted) await stream.sleep(500);
    off();
  }),
);
app.get("/api/resolve", (c) => {
  const r = vault.resolve(c.req.query("target") ?? "", c.req.query("from"));
  return r ? c.json({ path: r }) : c.json({ path: null }, 404);
});
app.put("/api/note", async (c) => {
  if (!WRITABLE) return c.json({ error: "vault is read-only (set NEXUS_VAULT_WRITE=1)" }, 403);
  const b = await c.req.json<{ path: string; content: string; mtime: number }>();
  try {
    const r = vault.write(b.path, b.content, b.mtime, BACKUPS);
    if (!r.conflict) logAudit("vault", `Notiz geschrieben: ${b.path}`, b.path, true, "Bediener-Schreibvorgang mit mtime-Check und Backup");
    return r.conflict ? c.json(r, 409) : c.json(r);
  } catch (e) {
    return c.json({ error: String((e as Error).message) }, 400);
  }
});

// NEX-56: Nachweis — das append-only Audit-Log, nur lesend.
app.get("/api/audit", (c) => {
  const n = Number(c.req.query("n") ?? 100);
  return c.json({ items: audit.list(Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 1), 1000) : 100) });
});

// Verlauf: Audit + abgeleitete Einträge (Vault-mtime, Claude-Code-Sitzungen); schreibt nichts ins Audit.
app.get("/api/verlauf", (c) => {
  const d = Number(c.req.query("days") ?? 7);
  const days = Number.isFinite(d) ? Math.min(Math.max(Math.trunc(d), 1), 30) : 7;
  const now = Date.now();
  const sessions = scanSessions({ transcriptsDir: config.transcriptsDir, since: now - days * 86400000, now });
  return c.json({ items: buildFeed({ audit: audit.list(1000), notes: [...vault.notes.values()], sessions, now, days }) });
});

registerVerlaufWeek(app, { tasks: () => engine.tasks, notes: () => vault.notes.values() });

// Sitzungsdetail: nur Prompts, Werkzeug-Zähler, Tokens; ID strikt validiert (kein Pfad aus der URL).
app.get("/api/sessions/:id", (c) => {
  const id = c.req.param("id");
  if (!SESSION_ID_RE.test(id)) return c.json({ error: "ungültige Session-ID" }, 400);
  const d = readSessionDetail(config.transcriptsDir, id, config.prices);
  return d ? c.json(d) : c.json({ error: "Sitzung nicht gefunden" }, 404);
});

// ---- Aufträge (Runs) ----
// Coach: wertet lokale Claude-Code-Transkripte aus (30 Tage, gecacht). Ein Scan zur Zeit.
let coachCache: { at: number; report: CoachReport } | null = null;
let coachRun: Promise<CoachReport> | null = null;
const coachScan = (force: boolean) => {
  if (!force && coachCache && Date.now() - coachCache.at < 5 * 60000) return Promise.resolve(coachCache.report);
  coachRun ??= scan({ transcriptsDir: config.transcriptsDir, skillsDir: config.skillsDir, cacheFile: path.join(config.dataDir, "coach-cache.json"), prices: config.prices })
    .then((report) => { coachCache = { at: Date.now(), report }; return report; })
    .finally(() => { coachRun = null; });
  return coachRun;
};
app.get("/api/live", (c) => c.json(scanLive({ transcriptsDir: config.transcriptsDir, vault: config.vault })));
// Mannschaft: lokale Claude-Code-Agents + Nutzung (30 Tage, eigener Cache); ein Scan zur Zeit.
let crewRun: Promise<CrewReport> | null = null;
app.get("/api/crew", async (c) => {
  crewRun ??= crewReport({ agentsDir: config.claudeAgentsDir, transcriptsDir: config.transcriptsDir, cacheFile: path.join(config.dataDir, "crew-cache.json"), live: scanLive({ transcriptsDir: config.transcriptsDir, vault: config.vault }) }).finally(() => { crewRun = null; });
  return c.json(await crewRun);
});
// NEX-55 MCP-Konnektoren: Registry-Status und GitHub über MCP als zweiter Weg ins Meldetableau (der REST-Weg in /api/github/prs bleibt erster).
let mcpGhCache: { at: number; body: { configured: boolean; items: GhPr[]; error?: string; via: "mcp" } } | null = null;
const githubViaMcp = async (): Promise<{ configured: boolean; items: GhPr[]; error?: string; via: "mcp" }> => {
  const cfg = config.mcpServers.github;
  if (!cfg) return { configured: false, items: [], via: "mcp" };
  if (mcpGhCache && Date.now() - mcpGhCache.at < 60000) return mcpGhCache.body;
  let body: { configured: boolean; items: GhPr[]; error?: string; via: "mcp" };
  const client = new McpStdioClient(cfg);
  try {
    await client.connect();
    const user = await mcpUser(client, config.githubUser);
    body = { configured: true, items: await fetchPrsViaMcp(client, user), via: "mcp" };
  } catch (e) { body = { configured: true, items: [], error: (e as Error).message, via: "mcp" }; }
  finally { client.close(); }
  mcpGhCache = { at: Date.now(), body };
  return body;
};
app.get("/api/mcp/github/prs", async (c) => c.json(await githubViaMcp()));
app.get("/api/mcp", async (c) => c.json({ items: await Promise.all(connectorDefs().map((d) => probeConnector(d, config.mcpServers[d.id] ?? null))) }));

let ghCache: { at: number; body: { configured: boolean; items: GhPr[]; error?: string } } | null = null;
app.get("/api/github/prs", async (c) => {
  if (!config.githubToken || !config.githubUser) return c.json(await githubViaMcp());
  if (ghCache && Date.now() - ghCache.at < 60000) return c.json(ghCache.body);
  let body: { configured: boolean; items: GhPr[]; error?: string };
  try { body = { configured: true, items: await fetchPrs({ token: config.githubToken, api: config.githubApi, user: config.githubUser }) }; }
  catch (e) { body = { configured: true, items: [], error: (e as Error).message }; }
  ghCache = { at: Date.now(), body };
  return c.json(body);
});
let adoCache: { at: number; body: { configured: boolean; items: AdoItem[]; error?: string } } | null = null;
app.get("/api/ado/items", async (c) => {
  if (!config.adoToken || !config.adoOrg || !config.adoProject) return c.json({ configured: false, items: [] });
  if (adoCache && Date.now() - adoCache.at < 60000) return c.json(adoCache.body);
  let body: { configured: boolean; items: AdoItem[]; error?: string };
  try { body = { configured: true, items: await fetchAdo({ org: config.adoOrg, project: config.adoProject, token: config.adoToken, pipelines: config.adoPipelines, user: config.adoUser }) }; }
  catch (e) { body = { configured: true, items: [], error: (e as Error).message }; }
  adoCache = { at: Date.now(), body };
  return c.json(body);
});
app.get("/api/coach", async (c) => c.json(await coachScan(false)));
app.post("/api/coach/refresh", async (c) => c.json(await coachScan(true)));

// Coach Stufe 2/3: Entwürfe ablegen — Schreiben nur nach Freigabe; Stufe 3 (coachAutoDraft) nur risikolose Neuanlage.
const coachDrafts = new CoachDrafts({ dataFile: path.join(config.dataDir, "coach-drafts.json"), backupDir: path.join(config.dataDir, "backups", "coach") });
app.get("/api/coach/drafts", (c) => c.json({ items: coachDrafts.list(), auto: config.coachAutoDraft, skillsDir: config.skillsDir }));
app.post("/api/coach/drafts", async (c) => {
  const b = await c.req.json<{ tipId?: string }>().catch(() => null);
  if (!b || typeof b.tipId !== "string" || !b.tipId) return c.json({ error: "tipId fehlt." }, 400);
  const report = await coachScan(false);
  const tip = report.tips.find((t) => t.id === b.tipId);
  if (!tip) return c.json({ error: "Tipp nicht gefunden. Erst neu auswerten." }, 404);
  if (!tip.draft) return c.json({ error: "Dieser Tipp hat keinen Entwurf." }, 400);
  const r = coachDrafts.create(tip, config.skillsDir, config.coachAutoDraft);
  return "error" in r ? c.json(r, 400) : c.json(r);
});
app.post("/api/coach/drafts/:id/decide", async (c) => {
  const b = await c.req.json<{ approve?: boolean }>().catch(() => ({}) as { approve?: boolean });
  const r = coachDrafts.decide(c.req.param("id"), b.approve === true);
  if (r) logAudit("freigabe", b.approve === true ? "Freigabe erteilt: Coach-Entwurf abgelegt" : "Freigabe abgelehnt: Coach-Entwurf verworfen", c.req.param("id"), b.approve === true, r instanceof Object && "skill" in r ? String((r as { skill?: unknown }).skill ?? "") : undefined);
  return r ? c.json(r) : c.json({ error: "Entwurf nicht gefunden oder nicht offen." }, 409);
});
app.get("/api/executors", (c) => c.json(engine.executors()));
app.get("/api/runs", (c) => c.json(engine.list()));
app.get("/api/runs/:id", (c) => { const r = engine.get(c.req.param("id")); return r ? c.json(r) : c.json({ error: "nicht gefunden" }, 404); });
app.post("/api/runs", async (c) => {
  const b = await c.req.json<{ request?: string; executor?: string; contextPath?: string | null }>().catch(() => ({} as { request?: string }));
  const req = (b.request ?? "").trim();
  if (req.length < 3 || req.length > 600) return c.json({ error: "Anfrage muss 3–600 Zeichen lang sein." }, 400);
  const run = engine.start(req, (b as { executor?: string }).executor ?? "vault-research", (b as { contextPath?: string | null }).contextPath ?? null);
  if (run.status !== "failed") logAudit("lauf", `Auftrag gestartet: ${req}`, run.id, undefined, run.executor);
  return c.json(run, run.status === "failed" ? 409 : 201);
});
app.delete("/api/runs/:id", (c) => {
  const ok = engine.deleteRun(c.req.param("id"));
  if (ok) logAudit("lauf", "Auftrag verworfen (mit offenen Vorschlägen)", c.req.param("id"), false);
  return ok ? c.json({ ok: true }) : c.json({ error: "nicht gefunden oder läuft noch" }, 409);
});
app.post("/api/runs/:id/cancel", (c) => {
  const ok = engine.cancel(c.req.param("id"));
  if (ok) logAudit("lauf", "Auftrag abgebrochen", c.req.param("id"), false);
  return ok ? c.json({ ok: true }) : c.json({ error: "nicht laufend" }, 409);
});
app.post("/api/runs/:id/approve", async (c) => {
  const b = await c.req.json<{ indexes?: number[] }>().catch(() => ({} as { indexes?: number[] }));
  const idx = (b.indexes ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n < 20);
  if (!idx.length) return c.json({ error: "Keine Vorschläge ausgewählt." }, 400);
  const r = engine.approve(c.req.param("id"), idx);
  if (typeof r !== "string") logAudit("freigabe", `Freigabe erteilt: ${r.length === 1 ? "1 Vorschlag" : `${r.length} Vorschläge`} zu Aufgabe(n) angelegt`, c.req.param("id"), true, r.map((t) => t.title).join(" · "));
  return typeof r === "string" ? c.json({ error: r }, 404) : c.json(r, 201);
});
app.get("/api/runs/:id/events", (c) => {
  const id = c.req.param("id");
  const run = engine.get(id);
  if (!run) return c.json({ error: "nicht gefunden" }, 404);
  return streamSSE(c, async (stream) => {
    let done = run.status !== "running";
    const off = engine.subscribe(id, (e) => { void stream.writeSSE({ data: JSON.stringify(e) }); if ((e as { type: string }).type === "end") done = true; });
    await stream.writeSSE({ data: JSON.stringify({ type: "snapshot", run: engine.get(id) }) });
    const t0 = Date.now();
    while (!done && !stream.aborted && Date.now() - t0 < 120000) await stream.sleep(150);
    off();
    await stream.writeSSE({ data: JSON.stringify({ type: "snapshot", run: engine.get(id) }) });
  });
});
app.get("/api/tasks", (c) => c.json([...engine.tasks].sort((a, b) => b.created - a.created)));
registerSkills(app, skillCatalog);
registerDailyLog(app, dailyLog);
registerTaskCreate(app, { engine, audit: logAudit, skills: () => skillCatalog.list(), dispatch: (t) => dispatchTask(engine, t, audit) });
app.patch("/api/tasks/:id", async (c) => {
  type PatchBody = { status?: "offen" | "in Arbeit" | "erledigt"; evidence?: string; title?: string; comment?: string; skill?: string; prio?: unknown; due?: unknown; steps?: unknown; repeat?: unknown };
  const b = await c.req.json<PatchBody>().catch(() => ({}) as PatchBody);
  if (b.status === "erledigt") workRunner.cancel(c.req.param("id")); // von Hand erledigt: laufenden Agent stoppen, Platz freigeben
  const before = engine.tasks.find((x) => x.id === c.req.param("id"));
  const wasDone = before?.status === "erledigt";
  const hadNext = before?.repeatNext;
  const r = engine.patchTask(c.req.param("id"), b);
  if (typeof r === "string") return c.json({ error: r }, r.startsWith("Erledigt") ? 422 : r.startsWith("Ungültig") ? 400 : 404);
  if (r.repeatNext && r.repeatNext !== hadNext) {
    const nx = engine.tasks.find((x) => x.id === r.repeatNext);
    if (nx) logAudit("aufgabe", `Wiederholung angelegt: ${nx.title}${nx.due ? ` (fällig ${nx.due})` : ""}`, nx.id);
  }
  if (b.status === "erledigt" && !wasDone) dailyLog.log(VAULT, `Aufgabe erledigt: ${r.title}${r.evidence ? ` (Nachweis: ${r.evidence})` : ""}`);
  // Kommentar → automatisch wieder behandeln (NEX-21): an den Agent weiterleiten, erledigte Aufgabe neu öffnen.
  if (typeof r !== "string") {
    const fields = (Object.keys(b) as (keyof PatchBody)[]).filter((k) => b[k] !== undefined).join(", ");
    logAudit("aufgabe", `Aufgabe geändert (${fields || "leer"}): ${r.title}`, r.id);
  }
  const fwd = typeof b.comment === "string" && b.comment.trim() ? await forwardTaskComment(engine, r, b.comment, undefined, audit) : null;
  if (fwd?.error) console.error(`[nexus] Kommentar-Weiterleitung von ${r.title.slice(0, 60)}: ${fwd.error}`);
  return c.json({ ...r, ...(fwd ? { hinweis: fwd.hinweis } : {}) });
});
app.delete("/api/tasks/:id", (c) => {
  workRunner.cancel(c.req.param("id"));
  const t = engine.tasks.find((x) => x.id === c.req.param("id"));
  const ok = engine.deleteTask(c.req.param("id"));
  if (ok) workChat.remove(c.req.param("id"));
  if (ok) logAudit("aufgabe", `Aufgabe gelöscht: ${t?.title ?? c.req.param("id")}`, c.req.param("id"));
  return ok ? c.json({ ok: true }) : c.json({ error: "nicht gefunden" }, 404);
});

// ---- Paperclip-Konnektor (Agenten, Delegation, Läufe) ----
const ID = /^[A-Za-z0-9-]{3,64}$/;
app.get("/api/paperclip/overview", async (c) => c.json(await pcx.overview()));
app.get("/api/paperclip/issues/:id", async (c) => {
  const id = c.req.param("id");
  if (!ID.test(id)) return c.json({ error: "ungültige ID" }, 400);
  const d = await pcx.issueDetail(id);
  return d ? c.json(d) : c.json({ error: "Aufgabe nicht gefunden" }, 404);
});
app.post("/api/paperclip/issues", async (c) => {
  const b = await c.req.json<{ title?: string; description?: string; assigneeAgentId?: string }>().catch(() => ({} as { title?: string }));
  const x = b as { title?: string; description?: string; assigneeAgentId?: string };
  if (!x.title || x.title.trim().length < 3 || !x.assigneeAgentId || !ID.test(x.assigneeAgentId)) return c.json({ error: "Titel (≥3 Zeichen) und Agent nötig." }, 400);
  const r = await pcx.createDelegatedIssue({ title: x.title.trim(), description: (x.description ?? "").trim(), assigneeAgentId: x.assigneeAgentId });
  if (r.ok) logAudit("agent", `Agent-Aufgabe angelegt: ${x.title.trim()}`, r.issue?.identifier ?? undefined, true, `an ${x.assigneeAgentId}`);
  return r.ok ? c.json(r, 201) : c.json(r, 502);
});

app.post("/api/paperclip/issues/:id/operate", async (c) => {
  const id = c.req.param("id");
  if (!ID.test(id)) return c.json({ error: "ungültige ID" }, 400);
  const p = parseOperate(await c.req.json().catch(() => null));
  if (!p.ok) return c.json({ error: p.error }, 400);
  const r = await pcx.operateIssue(id, p);
  return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, 502);
});

// ---- Zombie-Wächter (NEX-64): stille Paperclip-Läufe erkennen, Stopp nur nach Freigabe ----
const zombieWatch = new ZombieWatch({
  fetchRuns: () => pcx.liveRuns(),
  cancel: (id) => pcx.cancelRun(id),
  dir: path.join(config.dataDir, "zombie-watch"),
  audit: (e) => logAudit(e.kind, e.what, e.target, e.approved, e.detail),
  opts: { silenceMs: config.zombieSilenceMin * 60_000, minAgeMs: config.zombieMinAgeMin * 60_000 },
});
// Auto-Stopp aus der Konfiguration gilt als dokumentierte Nutzer-Freigabe (zombieAutoCancel in nexus.config.json).
if (config.zombieAutoCancel) zombieWatch.approve("always", "config (zombieAutoCancel)");
if (config.zombieWatch) setInterval(() => { void zombieWatch.tick().catch((e) => console.error("[nexus] zombie-watch tick:", e)); }, 60_000);

app.get("/api/zombie-watch", (c) => c.json({ ...zombieWatch.status(), enabled: config.zombieWatch, silenceMin: config.zombieSilenceMin, minAgeMin: config.zombieMinAgeMin }));
app.post("/api/zombie-watch/approve", async (c) => {
  const b = await c.req.json<{ scope?: string }>().catch(() => ({} as { scope?: string }));
  if (b.scope !== "once" && b.scope !== "always") return c.json({ error: "scope muss 'once' oder 'always' sein." }, 400);
  return c.json({ ok: true, ...zombieWatch.approve(b.scope) });
});
app.post("/api/zombie-watch/revoke", (c) => c.json({ ok: true, ...zombieWatch.revoke() }));

// ---- Board-Wächter: festsitzende Aufgaben erkennen, Anstoß nur nach Freigabe ----
const boardWatch = new BoardWatch({
  fetchBoard: () => pcx.boardSnapshot(),
  retry: (id) => pcx.retryIssue(id),
  dir: path.join(config.dataDir, "board-watch"),
  audit: (e) => logAudit(e.kind, e.what, e.target, e.approved, e.detail),
  opts: { graceMs: 30 * 60_000, cooldownMs: 60 * 60_000 },
});
setInterval(() => { void boardWatch.tick().catch((e) => console.error("[nexus] board-watch tick:", e)); }, 60_000);

app.get("/api/board-watch", (c) => c.json({ ...boardWatch.status(), graceMin: 30, cooldownMin: 60 }));
app.post("/api/board-watch/approve", async (c) => {
  const b = await c.req.json<{ scope?: string }>().catch(() => ({} as { scope?: string }));
  if (b.scope !== "once" && b.scope !== "always") return c.json({ error: "scope muss 'once' oder 'always' sein." }, 400);
  return c.json({ ok: true, ...boardWatch.approve(b.scope) });
});
app.post("/api/board-watch/revoke", (c) => c.json({ ok: true, ...boardWatch.revoke() }));

// ---- Automationen ----
const askVault = makeAsk(engine);
// n8n (hybrid): vor der generischen Webhook-Route registrieren (/api/hooks/n8n/task würde sonst als :id/:secret matchen).
registerN8n(app, { engine, dataDir: config.dataDir, port: PORT, n8n: new N8n({ url: config.n8nUrl, apiKey: config.n8nApiKey }), ask: askVault, audit: logAudit });
const automations = new Automations({
  ask: askVault,
  addTask: (title, source) => { const r = engine.addTask(title, source); return typeof r === "string" ? r : "ok"; },
  writeNote: async (p, content) => {
    if (!WRITABLE) return "Vault ist schreibgeschützt (vaultWrite in nexus.config.json).";
    try { const r = vault.createNote(p, content); return r.ok ? null : r.error; } catch (e) { return (e as Error).message; }
  },
  noteExists: async (p) => {
    try { vault.read(p); return true; } catch { return false; }
  },
  createIssue: async (agent, title, description) => {
    const ov = (await pcx.overview()) as { status: { connected: boolean }; agents?: { id: string; name: string }[] };
    if (!ov.status.connected) return { ok: false, error: "Paperclip nicht erreichbar." };
    const a = ov.agents?.find((x) => x.name.toLowerCase() === agent.toLowerCase() || x.id === agent);
    if (!a) return { ok: false, error: `Agent unbekannt: ${agent}` };
    const r = await pcx.createDelegatedIssue({ title, description: `${description}\n\n(Automation aus NEXUS.)`.trim(), assigneeAgentId: a.id });
    return r.ok ? { ok: true, identifier: r.issue?.identifier } : { ok: false, error: r.error };
  },
  startWork: (...a) => workCtl.startNew(...a),
}, path.join(config.dataDir, "automations"));
setInterval(() => { void automations.tick().catch((e) => console.error("[nexus] automation tick:", e)); }, 30000);

app.get("/api/automations", (c) => c.json({ items: automations.list(), runs: automations.runs().slice(0, 40), writable: WRITABLE }));
app.put("/api/automations", async (c) => {
  const b = await c.req.json<Automation>().catch(() => null);
  if (!b || typeof b !== "object") return c.json({ error: "Ungültige Anfrage." }, 400);
  const r = automations.save({ ...b, id: typeof b.id === "string" && ID.test(b.id) ? b.id : "" } as Automation);
  return typeof r === "string" ? c.json({ error: r }, 400) : c.json(r);
});
app.delete("/api/automations/:id", (c) => (automations.remove(c.req.param("id")) ? c.json({ ok: true }) : c.json({ error: "nicht gefunden" }, 404)));
app.post("/api/automations/:id/run", async (c) => {
  const b = await c.req.json<{ ignoreOff?: boolean }>().catch(() => ({} as { ignoreOff?: boolean }));
  try { return c.json(await automations.run(c.req.param("id"), { ignoreOff: b.ignoreOff === true })); } catch (e) { return c.json({ error: (e as Error).message }, e instanceof RunRefused ? e.status : 500); }
});
app.post("/api/automations/runs/:id/decide", async (c) => {
  const b = await c.req.json<{ approve?: boolean }>().catch(() => ({} as { approve?: boolean }));
  const r = await automations.decide(c.req.param("id"), b.approve === true);
  return r ? c.json(r) : c.json({ error: "Lauf nicht gefunden oder wartet nicht." }, 409);
});
// NEX-51: Webhook-Auslöser — localhost-only (Host-Guard oben, Server lauscht ohnehin nur auf 127.0.0.1), Secret in der URL, 404 bei unbekanntem/falschem Secret, Rate-Limit 1/5 s in der Engine.
app.post("/api/hooks/:id/:secret", async (c) => {
  try {
    const run = await automations.webhook(c.req.param("id"), c.req.param("secret"));
    return c.json({ ok: true, runId: run.id, status: run.status }, 202);
  } catch (e) { return c.json({ error: (e as Error).message }, e instanceof RunRefused ? e.status : 500); }
});

// ---- Wissen-Einstellungen (NEX-49): Ordnerfarben, gespeicherte Graph-Ansichten ----
registerWissen(app, new WissenSettings(path.join(config.dataDir, "wissen-settings.json")));

const workCtl = registerWork(app, {
  engine, runner: workRunner, chat: workChat, settings: workSettings, agentsDir: config.claudeAgentsDir, transcriptsDir: config.transcriptsDir, vault: config.vault,
  skills: () => skillCatalog.list(),
  defaultAgent: config.defaultAgent, exe: !!config.claudeExe, permissionMode: config.permissionMode,
  planAsk: config.claudeExe ? (prompt) => askPlan(config.claudeExe!, config.claudeModel, prompt) : undefined,
  loggedIn: () => { const k = engine.executors().find((e) => e.id === "claude-cli"); return !k || k.status === "nicht verfügbar" ? null : k.status === "bereit"; },
  audit: (what, target) => logAudit("aufgabe", what, target),
});
registerSuggestions(app, {
  engine, dataDir: config.dataDir, vaultDir: config.vault, files: () => vault.files, skills: () => skillCatalog.list(),
  coach: () => coachCache?.report.tips.map((t) => ({ id: t.id, title: t.title, why: t.why, action: t.action, severity: t.severity })) ?? [],
  runs: () => [
    ...[...engine.runs.values()].map((r) => ({ id: r.id, kind: "Lauf", what: r.request, t: r.finished ?? r.created, status: r.status })),
    ...automations.runs().map((r) => ({ id: r.id, kind: "Automation", what: r.name, t: r.finished ?? r.started, status: r.status })),
  ],
  audit: (what, target) => logAudit("aufgabe", what, target),
});
registerAgentsExt(app);
registerDelegation(app, engine, audit);
registerProjects(app, { vaultDir: config.vault });

serve({ fetch: app.fetch, port: PORT, hostname: "127.0.0.1" }, () => console.log(`[nexus] http://127.0.0.1:${PORT}`));
