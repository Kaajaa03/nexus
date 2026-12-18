// Freigabe-Eingang: ein Aggregator über alle Quellen (NEXUS-Runs, Paperclip, Automationen, Coach-Entwürfe).
// Rein und ohne DOM (getestet in server/src/approvals.test.ts); Entscheidungen laufen nur über die vorhandenen Endpoints.
import type { Approval, ApprovalAction, ApprovalSource, AttentionItem, AttentionKind } from "./types";

/** Älter als 24 h = veraltet: kein Fokus, keine rote Tür, gruppiert mit „Alle veralteten verwerfen“. */
export const STALE_MS = 24 * 3600 * 1000;

export const SOURCE_LABEL: Record<ApprovalSource, string> = { run: "NEXUS-Anfrage (Run)", paperclip: "Paperclip", automation: "Automation", coach: "Coach-Entwurf" };

export interface RawRun { id: string; request: string; status: string; created: number }
export interface RawPcApproval { id: string; title?: string; summary?: string; type?: string; status?: string; requestedBy?: string; createdAt?: string; decidedAt?: string | null }
export interface RawAutoRun { id: string; name: string; status: string; started: number; logs?: { status: string; detail: string }[] }
export interface RawDraft { id: string; createdAt: number; tipTitle?: string; name?: string; relPath?: string; status: string }
export interface ApprovalSources { runs?: RawRun[] | null; pc?: RawPcApproval[] | null; autos?: RawAutoRun[] | null; drafts?: RawDraft[] | null }

/** Nur wirklich wartende Paperclip-Freigaben: nicht entschieden und nicht bei dem Anfragenden (Überarbeitung) oder abgeschlossen. */
export const pcOpen = (items: RawPcApproval[] | null | undefined) => (items ?? []).filter((a) => !a.decidedAt && !/^(approved|rejected|cancell?ed|revision)/i.test(a.status ?? ""));
export const pcTitle = (a: RawPcApproval) => a.title ?? (a.summary ? `${a.type ? `${a.type}: ` : ""}${a.summary}` : `Paperclip-Freigabe ${a.id}`);
const ts = (iso?: string) => { const n = iso ? Date.parse(iso) : NaN; return Number.isFinite(n) ? n : null; };
const pair = (approve: Omit<ApprovalAction, "kind">, reject: Omit<ApprovalAction, "kind">): ApprovalAction[] => [{ kind: "approve", ...approve }, { kind: "reject", ...reject }];

/** Alle wartenden Freigaben in einem Typ, neueste zuerst (unbekanntes Alter zuerst, es könnte frisch sein). IDs wie bisher: w-/p-/au-/cd-. */
export function collectApprovals(src: ApprovalSources): Approval[] {
  const out: Approval[] = [];
  for (const r of (src.runs ?? []).filter((x) => x.status === "waiting"))
    out.push({ id: `w-${r.id}`, source: "run", ref: r.id, title: `Vorschläge prüfen: ${r.request}`, detail: r.request, createdAt: r.created,
      actions: pair({ label: "Genehmigen", method: "POST", url: `/api/runs/${r.id}/approve`, pick: true, done: "Aufgaben angelegt, Freigabe erledigt." },
        { label: "Ablehnen", method: "DELETE", url: `/api/runs/${r.id}`, done: "Anfrage samt Vorschlägen verworfen." }) });
  for (const a of pcOpen(src.pc))
    out.push({ id: `p-${a.id}`, source: "paperclip", ref: a.id, title: pcTitle(a), detail: a.summary ?? "", createdAt: ts(a.createdAt), type: a.type, by: a.requestedBy,
      actions: pair({ label: "Genehmigen", method: "POST", url: `/api/paperclip/approvals/${a.id}/approve`, body: {}, done: "Paperclip-Freigabe erteilt." },
        { label: "Ablehnen", method: "POST", url: `/api/paperclip/approvals/${a.id}/reject`, body: {}, done: "Paperclip-Freigabe abgelehnt." }) });
  for (const r of (src.autos ?? []).filter((x) => x.status === "waiting"))
    out.push({ id: `au-${r.id}`, source: "automation", ref: r.id, name: r.name, title: `Automation „${r.name}“ wartet auf Freigabe`, createdAt: r.started,
      detail: [...(r.logs ?? [])].reverse().find((l) => l.status === "waiting")?.detail ?? "",
      actions: pair({ label: "Genehmigen", method: "POST", url: `/api/automations/runs/${r.id}/decide`, body: { approve: true }, done: "Automation freigegeben." },
        { label: "Ablehnen", method: "POST", url: `/api/automations/runs/${r.id}/decide`, body: { approve: false }, done: "Automation abgelehnt." }) });
  for (const d of (src.drafts ?? []).filter((x) => x.status === "wartet"))
    out.push({ id: `cd-${d.id}`, source: "coach", ref: d.id, name: d.name, title: `Coach-Entwurf „${d.name ?? d.tipTitle ?? d.id}“ ablegen`, createdAt: d.createdAt,
      detail: [d.tipTitle, d.relPath ? `→ ${d.relPath}` : ""].filter(Boolean).join(" "),
      actions: pair({ label: "Genehmigen", method: "POST", url: `/api/coach/drafts/${d.id}/decide`, body: { approve: true }, done: "Coach-Entwurf abgelegt." },
        { label: "Ablehnen", method: "POST", url: `/api/coach/drafts/${d.id}/decide`, body: { approve: false }, done: "Coach-Entwurf abgelehnt." }) });
  const k = (a: Approval) => a.createdAt ?? Number.MAX_SAFE_INTEGER;
  return out.sort((a, b) => k(b) - k(a));
}

export const isStale = (a: Pick<Approval, "createdAt">, now: number) => a.createdAt !== null && now - a.createdAt > STALE_MS;

/** Frische (zählen für Fokus, Tür, Fußzeile, Attention) und veraltete (nur gruppiert angeboten). */
export function splitApprovals(items: Approval[], now: number): { fresh: Approval[]; stale: Approval[] } {
  const fresh: Approval[] = [], stale: Approval[] = [];
  for (const a of items) (isStale(a, now) ? stale : fresh).push(a);
  return { fresh, stale };
}

const VIEW: Record<Exclude<ApprovalSource, "run">, "agents" | "automationen" | "coach"> = { paperclip: "agents", automation: "automationen", coach: "coach" };

/** Attention-Meldungen: genau eine je frischer Freigabe (gleiche ID wie die Freigabe, damit Quittierung und Zählung übereinstimmen). */
export function approvalAttention(fresh: Approval[]): AttentionItem[] {
  return fresh.map((a) => ({
    id: a.id, kind: "Freigabe", title: a.title, meta: `Freigabe · ${SOURCE_LABEL[a.source]}`,
    ...(a.createdAt !== null ? { since: a.createdAt, at: a.createdAt } : {}),
    action: a.source === "run" ? { type: "run", id: a.ref } : { type: "view", view: VIEW[a.source] },
  }));
}

/**
 * Kurzliste für das Meldetableau (max. n): Freigaben je Quelle zu einer Meldung mit Anzahl gruppiert, damit viele wartende
 * Freigaben Fehler und Blockiertes nicht verdrängen; danach Fehler vor Aufgaben (stabile Reihenfolge). Die ungekürzte Liste bleibt in der Halle.
 */
export function topAttention(items: AttentionItem[], n = 5): AttentionItem[] {
  const groups = new Map<string, AttentionItem[]>();
  for (const a of items) if (a.kind === "Freigabe") (groups.get(a.meta) ?? groups.set(a.meta, []).get(a.meta)!).push(a);
  const out: AttentionItem[] = [];
  const seen = new Set<string>();
  for (const a of items) {
    if (a.kind !== "Freigabe") { out.push(a); continue; }
    if (seen.has(a.meta)) continue;
    seen.add(a.meta);
    const g = groups.get(a.meta)!;
    if (g.length === 1) { out.push(a); continue; }
    const since = Math.min(...g.map((x) => x.since ?? Infinity));
    out.push({ id: `grp-${a.meta}`, kind: "Freigabe", title: `${g.length} Freigaben warten`, meta: a.meta, ...(Number.isFinite(since) ? { since, at: since } : {}), action: { type: "view", view: "halle" } });
  }
  const rank: Record<AttentionKind, number> = { Freigabe: 0, Fehler: 1, Aufgabe: 2 };
  return out.map((x, i) => ({ x, i })).sort((p, q) => rank[p.x.kind] - rank[q.x.kind] || p.i - q.i).map((p) => p.x).slice(0, n);
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export type Done = { ok: true; data: Record<string, unknown> } | { ok: false; error: string };

/** Führt eine Entscheidung über ihren Endpoint aus; `indexes` nur für Run-Vorschläge (pick). Fehler kommen als Text zurück. */
export async function perform(action: ApprovalAction, indexes: number[] = [], f: Fetcher = fetch): Promise<Done> {
  if (action.pick && !indexes.length) return { ok: false, error: "Vorschlag wählen." };
  const body = action.pick ? { ...(action.body ?? {}), indexes } : action.body;
  try {
    const r = await f(action.url, { method: action.method, ...(body !== undefined ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return r.ok ? { ok: true, data: j } : { ok: false, error: typeof j.error === "string" ? j.error : `Fehler ${r.status}` };
  } catch (e) { return { ok: false, error: `Server nicht erreichbar (${(e as Error).message})` }; }
}

/** Verwirft mehrere Freigaben nacheinander über ihre Ablehnen-Aktion; meldet, was nicht ging. */
export async function discardAll(items: Approval[], f: Fetcher = fetch): Promise<{ done: string[]; failed: { id: string; title: string; error: string }[] }> {
  const done: string[] = [], failed: { id: string; title: string; error: string }[] = [];
  for (const a of items) {
    const rej = a.actions.find((x) => x.kind === "reject");
    if (!rej) { failed.push({ id: a.id, title: a.title, error: "keine Ablehnen-Aktion" }); continue; }
    const r = await perform(rej, [], f);
    if (r.ok) done.push(a.id); else failed.push({ id: a.id, title: a.title, error: r.error });
  }
  return { done, failed };
}
