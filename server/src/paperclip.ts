import { config } from "./config-instance.ts";
/**
 * Paperclip-Konnektor. Einzige Stelle in NEXUS, die Paperclip-Details kennt.
 * - Nur Loopback, kein Secret im Frontend, keine Mutation ausser: Lauf abbrechen, Aufgabe anlegen+zuweisen.
 * - Liefert ausschliesslich echte Antworten der Paperclip-API. Ist Paperclip nicht erreichbar,
 *   ist das Ergebnis { connected: false } - nie erfundene Werte.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const BASE = config.paperclipUrl;
const LINK_FILE = path.join(config.dataDir, "paperclip-link.json");

type Json = Record<string, any>;
export interface PcLink { companyId: string; agentId?: string; projectId?: string }

async function pc<T = any>(method: string, p: string, body?: unknown, timeoutMs = 15000): Promise<{ ok: boolean; status: number; data: T }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(BASE + "/api" + p, {
      method, signal: ctl.signal,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const txt = await r.text();
    let data: any = null;
    try { data = txt ? JSON.parse(txt) : null; } catch { data = txt.slice(0, 300); }
    return { ok: r.ok, status: r.status, data };
  } finally { clearTimeout(t); }
}

const list = (x: any): any[] => (Array.isArray(x) ? x : x?.items ?? x?.runs ?? x?.agents ?? []);

/** Maskiert tokenartige Zeichenketten in Logauszuegen, bevor sie das Backend verlassen. */
export function mask(s: string): string {
  return s
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, "<jwt maskiert>")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1<maskiert>")
    .replace(/((?:token|secret|password|api[_-]?key|authorization)["'\s:=]+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1<maskiert>")
    .replace(/\b[A-Fa-f0-9]{40,}\b/g, "<hex maskiert>");
}

export function readLink(): PcLink | null {
  try { return JSON.parse(fs.readFileSync(LINK_FILE, "utf8")) as PcLink; } catch { return null; }
}

async function resolveCompany(): Promise<string | null> {
  const l = readLink();
  if (l?.companyId) return l.companyId;
  const r = await pc("GET", "/companies");
  return r.ok ? list(r.data)[0]?.id ?? null : null;
}

export async function status() {
  try {
    const h = await pc<Json>("GET", "/health", undefined, 4000);
    if (!h.ok) return { connected: false as const, url: BASE, error: `Health ${h.status}` };
    const companyId = await resolveCompany();
    return {
      connected: true as const, url: BASE, version: h.data.version, commit: h.data.serverInfo?.git?.shortSha,
      mode: h.data.deploymentMode, exposure: h.data.deploymentExposure, companyId,
      warnings: (h.data.warnings ?? []).map((w: Json) => w.message),
    };
  } catch (e) {
    return { connected: false as const, url: BASE, error: (e as Error).name === "AbortError" ? "Zeitüberschreitung" : String((e as Error).message) };
  }
}

const pick = (o: Json, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

/** Erlaubte Werkzeuge aus adapterConfig.extraArgs lesen. Der Seed schreibt kommagetrennt;
 * nur an Kommas trennen, denn Bash-Muster wie "Bash(bash /pfad:*)" enthalten selbst Leerzeichen. */
function allowedToolsOf(cfg: Json | null | undefined): string[] {
  const args = Array.isArray(cfg?.extraArgs) ? cfg.extraArgs : [];
  const i = args.indexOf("--allowedTools");
  if (i < 0 || typeof args[i + 1] !== "string") return [];
  return String(args[i + 1]).split(",").map((s) => s.trim()).filter(Boolean);
}

export async function overview() {
  const st = await status();
  if (!st.connected || !st.companyId) return { status: st };
  const cid = st.companyId;
  const [ag, runs, iss, dash, costs] = await Promise.all([
    pc("GET", `/companies/${cid}/agents`), pc("GET", `/companies/${cid}/heartbeat-runs`),
    pc("GET", `/companies/${cid}/issues`), pc("GET", `/companies/${cid}/dashboard`), pc("GET", `/companies/${cid}/costs/by-agent`),
  ]);
  const spend = new Map<string, Json>(list(costs.data).map((c: Json) => [c.agentId, c]));
  return {
    status: st,
    agents: list(ag.data).map((a: Json) => ({
      ...pick(a, ["id", "name", "role", "title", "adapterType", "status", "pauseReason", "budgetMonthlyCents", "spentMonthlyCents", "reportsTo", "lastHeartbeatAt"]),
      model: a.adapterConfig?.model ?? null, cwd: a.adapterConfig?.cwd ?? null,
      fullAccess: a.adapterConfig?.dangerouslySkipPermissions === true,
      allowedTools: allowedToolsOf(a.adapterConfig),
      usage: spend.get(a.id) ? pick(spend.get(a.id)!, ["inputTokens", "outputTokens", "cachedInputTokens", "subscriptionRunCount", "apiRunCount", "costCents"]) : null,
    })),
    runs: list(runs.data).map((r: Json) => ({
      ...pick(r, ["id", "agentId", "status", "invocationSource", "triggerDetail", "startedAt", "finishedAt", "errorCode", "error", "exitCode", "issueId"]),
      costUsd: r.usageJson?.costUsd ?? null, billingType: r.usageJson?.billingType ?? null, model: r.usageJson?.model ?? null,
    })).sort((a: Json, b: Json) => String(b.startedAt ?? "").localeCompare(String(a.startedAt ?? ""))),
    issues: list(iss.data).map((i: Json) => pick(i, ["id", "identifier", "title", "status", "priority", "assigneeAgentId", "parentId", "blockedByIssueIds", "projectId", "executionRunId", "startedAt", "completedAt", "createdAt", "updatedAt"])),
    dashboard: dash.ok ? pick(dash.data, ["agents", "tasks", "costs", "pendingApprovals", "budgets"]) : null,
  };
}

/** Leichter Auszug für den Board-Wächter: nur Issues und Läufe, ohne Agents/Dashboard/Kosten. */
export async function boardSnapshot(): Promise<{ issues: Json[]; runs: Json[] } | null> {
  const cid = (await resolveCompany());
  if (!cid) return null;
  const [iss, runs] = await Promise.all([pc("GET", `/companies/${cid}/issues`), pc("GET", `/companies/${cid}/heartbeat-runs`)]);
  if (!iss.ok || !runs.ok) return null;
  return {
    issues: list(iss.data).map((i: Json) => pick(i, ["id", "identifier", "status", "assigneeAgentId", "updatedAt"])),
    runs: list(runs.data).map((r: Json) => pick(r, ["issueId", "status"])),
  };
}

export async function issueDetail(idOrKey: string) {
  const i = await pc<Json>("GET", `/issues/${encodeURIComponent(idOrKey)}`);
  if (!i.ok) return null;
  const [c, d, w] = await Promise.all([pc("GET", `/issues/${i.data.id}/comments`), pc("GET", `/issues/${i.data.id}/documents`), pc("GET", `/issues/${i.data.id}/work-products`)]);
  return {
    issue: pick(i.data, ["id", "identifier", "title", "description", "status", "priority", "assigneeAgentId", "projectId", "executionRunId", "createdAt", "startedAt", "completedAt"]),
    comments: list(c.data).map((x: Json) => ({ id: x.id, at: x.createdAt, author: x.authorAgentId ? "agent" : x.authorUserId ?? "board", body: mask(String(x.body ?? "")).slice(0, 6000) })),
    documents: list(d.data).map((x: Json) => pick(x, ["key", "title", "updatedAt"])),
    workProducts: list(w.data).map((x: Json) => pick(x, ["id", "kind", "title", "status", "url"])),
  };
}

/** Laufende Läufe mit Aktivitätszeiger (live-runs, NEX-64 Zombie-Wächter). null = nicht verbunden. */
export async function liveRuns(): Promise<Json[] | null> {
  const l = readLink();
  const cid = l?.companyId ?? (await resolveCompany());
  if (!cid) return null;
  const r = await pc<Json>("GET", `/companies/${cid}/live-runs`, undefined, 8000);
  return r.ok ? list(r.data) : null;
}

export async function cancelRun(runId: string) {
  const before = await pc<Json>("GET", `/heartbeat-runs/${runId}`);
  if (!before.ok) return { ok: false, error: "Lauf nicht gefunden" };
  if (!["queued", "running"].includes(before.data.status)) return { ok: false, error: `Lauf ist bereits ${before.data.status}` };
  const r = await pc<Json>("POST", `/heartbeat-runs/${runId}/cancel`, {});
  return r.ok ? { ok: true, status: r.data?.status } : { ok: false, error: typeof r.data === "string" ? r.data : r.data?.error ?? `Fehler ${r.status}` };
}

/** Legt eine Aufgabe in Paperclip an und weist sie zu. Paperclip bleibt Eigentuemer; NEXUS speichert nur die Referenz. */
export async function createDelegatedIssue(input: { title: string; description: string; assigneeAgentId: string }) {
  const l = readLink(); const cid = l?.companyId ?? (await resolveCompany());
  if (!cid) return { ok: false, error: "Keine Paperclip-Firma" };
  const r = await pc<Json>("POST", `/companies/${cid}/issues`, {
    title: input.title.slice(0, 200), description: input.description.slice(0, 4000), status: "todo", priority: "medium",
    assigneeAgentId: input.assigneeAgentId, projectId: l?.projectId,
  });
  return r.ok ? { ok: true, issue: pick(r.data, ["id", "identifier", "title", "status"]) } : { ok: false, error: typeof r.data === "string" ? r.data : r.data?.error ?? `Fehler ${r.status}` };
}

/** Bediener-Aktion auf einem Issue: Kommentar und/oder Status (nur nach ausdrücklichem Klick im UI, Eingaben vorher validiert).
 * reopen: abgeschlossene Issues (done/cancelled) mit dem Kommentar wieder öffnen — Paperclip setzt sie auf todo und weckt den Agenten. */
export async function operateIssue(id: string, a: { status?: string; comment?: string; reopen?: boolean }): Promise<{ ok: boolean; error?: string }> {
  const err = (r: { status: number; data: any }) => (typeof r.data === "string" ? r.data : r.data?.error ?? `Fehler ${r.status}`);
  if (a.comment) { const r = await pc("POST", `/issues/${id}/comments`, { body: a.comment, ...(a.reopen ? { reopen: true } : {}) }); if (!r.ok) return { ok: false, error: err(r) }; }
  if (a.status) { const r = await pc("PATCH", `/issues/${id}`, { status: a.status }); if (!r.ok) return { ok: false, error: err(r) }; }
  return { ok: true };
}

/** Hängende Aufgabe per Retry-Endpunkt wieder anstoßen (Board-Wächter). Der Endpunkt vergleicht
 * optimistisch über observedRunId; bei „stale" liefert die Antwort die aktuelle Run-ID mit. */
export async function retryIssue(id: string): Promise<{ ok: boolean; state?: string; error?: string }> {
  const err = (r: { data: any }) => (typeof r.data === "string" ? r.data : r.data?.error ?? "unbekannter Fehler");
  let r = await pc<Json>("POST", `/issues/${encodeURIComponent(id)}/retry`, { idempotencyKey: randomUUID(), observedRunId: null });
  if (r.ok && r.data?.accepted !== true && r.data?.stale === true && typeof r.data?.observedRunId === "string") {
    r = await pc<Json>("POST", `/issues/${encodeURIComponent(id)}/retry`, { idempotencyKey: randomUUID(), observedRunId: r.data.observedRunId });
  }
  if (r.ok && r.data?.accepted === true) return { ok: true, state: r.data?.presentation?.state };
  return { ok: false, state: r.data?.presentation?.state ?? (typeof r.data?.state === "string" ? r.data.state : undefined), error: err(r) };
}
