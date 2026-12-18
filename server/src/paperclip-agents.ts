import { config } from "./config-instance.ts";
/** Freigaben und Agent-Steuerung (pausieren/fortsetzen). Nur Loopback; ehrliche Fehler; kein Start/Wecken von Agenten. */
import { mask, readLink } from "./paperclip.js";

const BASE = config.paperclipUrl;
type Json = Record<string, any>;
export const ID_RE = /^[A-Za-z0-9-]{3,64}$/;

async function pc(method: string, p: string, body?: unknown): Promise<{ ok: boolean; status: number; data: any }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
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
  } catch (e) {
    return { ok: false, status: 0, data: { error: (e as Error).name === "AbortError" ? "Zeitüberschreitung" : "Paperclip nicht erreichbar" } };
  } finally { clearTimeout(t); }
}

const errOf = (r: { status: number; data: any }) => mask(typeof r.data === "string" ? r.data : String(r.data?.error ?? `Fehler ${r.status}`)).slice(0, 300);

function clean(v: unknown, depth = 0): unknown {
  if (typeof v === "string") return mask(v).slice(0, 2000);
  if (depth > 4 || v == null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.slice(0, 30).map((x) => clean(x, depth + 1));
  return Object.fromEntries(Object.entries(v as Json).slice(0, 40).map(([k, x]) =>
    [k, /token|secret|password|api[_-]?key|authorization/i.test(k) ? "<maskiert>" : clean(x, depth + 1)]));
}

function summarize(a: Json): string {
  const p = (a.payload ?? {}) as Json;
  const s = p.title ?? p.summary ?? p.name ?? p.reason ?? p.description ?? p.plan ?? p.text ?? "";
  return mask(typeof s === "string" ? s : JSON.stringify(s)).slice(0, 300);
}

function shape(a: Json, names: Map<string, string>) {
  return {
    id: a.id, type: a.type, status: a.status, summary: summarize(a),
    requestedBy: a.requestedByAgentId ? names.get(a.requestedByAgentId) ?? "Agent" : a.requestedByUserId ? "Board" : "–",
    createdAt: a.createdAt, decidedAt: a.decidedAt ?? null, decisionNote: a.decisionNote ? mask(String(a.decisionNote)).slice(0, 500) : null,
    payload: clean(a.payload ?? {}),
  };
}

async function companyId(): Promise<string | null> {
  const l = readLink();
  if (l?.companyId) return l.companyId;
  const r = await pc("GET", "/companies");
  const arr = Array.isArray(r.data) ? r.data : r.data?.items ?? [];
  return r.ok ? arr[0]?.id ?? null : null;
}

export async function listApprovals() {
  const cid = await companyId();
  if (!cid) return { ok: false as const, status: 503, error: "Keine Paperclip-Firma / nicht erreichbar" };
  const [r, ag] = await Promise.all([pc("GET", `/companies/${cid}/approvals`), pc("GET", `/companies/${cid}/agents`)]);
  if (!r.ok) return { ok: false as const, status: r.status || 502, error: errOf(r) };
  const agArr: Json[] = Array.isArray(ag.data) ? ag.data : ag.data?.agents ?? ag.data?.items ?? [];
  const names = new Map<string, string>(agArr.map((a) => [a.id, a.name]));
  const arr: Json[] = Array.isArray(r.data) ? r.data : r.data?.items ?? r.data?.approvals ?? [];
  const items = arr.map((a) => shape(a, names)).sort((x, y) => String(y.createdAt ?? "").localeCompare(String(x.createdAt ?? "")));
  return { ok: true as const, items };
}

export async function decide(id: string, action: "approve" | "reject", note?: string) {
  if (!ID_RE.test(id)) return { ok: false as const, status: 400, error: "Ungültige ID" };
  const r = await pc("POST", `/approvals/${id}/${action}`, { decisionNote: note ? mask(note).slice(0, 500) : null });
  if (!r.ok) return { ok: false as const, status: r.status || 502, error: errOf(r) };
  return { ok: true as const, status: String(r.data?.status ?? "") };
}

export async function agentAction(id: string, action: "pause" | "resume") {
  if (!ID_RE.test(id)) return { ok: false as const, status: 400, error: "Ungültige ID" };
  const r = await pc("POST", `/agents/${id}/${action}`, {});
  if (!r.ok) return { ok: false as const, status: r.status || 502, error: errOf(r) };
  return { ok: true as const, status: String(r.data?.status ?? "") };
}
