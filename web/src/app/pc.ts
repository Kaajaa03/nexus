import { useCallback, useEffect, useState } from "react";

export interface PcAgent {
  id: string; name: string; role: string; title: string | null; status: string; pauseReason: string | null;
  reportsTo: string | null; model: string | null; lastHeartbeatAt: string | null;
  fullAccess?: boolean;
  allowedTools?: string[];
  budgetMonthlyCents: number; spentMonthlyCents: number;
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number; subscriptionRunCount: number; apiRunCount: number; costCents: number } | null;
}
export interface PcRun { id: string; agentId: string; status: string; startedAt: string | null; finishedAt: string | null; error: string | null; exitCode: number | null; issueId: string | null; costUsd: number | null; billingType: string | null; model: string | null }
export interface PcIssue {
  id: string; createdAt?: string; identifier: string; title: string; status: string; priority: string; assigneeAgentId: string | null;
  /** Eltern-Issue (Teil-Ticket) und blockierende Issues — Datenbasis für die Abhängigkeitsansicht (NEX-75). */
  parentId?: string | null; blockedByIssueIds?: string[];
}
export interface PcDash { agents: { active: number; running: number; paused: number; error: number }; tasks: { open: number; inProgress: number; blocked: number; done: number }; costs: { monthSpendCents: number }; pendingApprovals: number }
export interface PcOverview { status: { connected: boolean; version?: string; companyId?: string | null; warnings?: string[] }; agents?: PcAgent[]; runs?: PcRun[]; issues?: PcIssue[]; dashboard?: PcDash | null }
export interface PcApproval { id: string; title?: string; type?: string; status?: string; createdAt?: string }
export interface PcComment { id: string; at: string; author: string; body: string }

export async function pcPost(url: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } catch (e) { return { ok: false, data: { error: String(e) } }; }
}
async function pcGet<T>(url: string): Promise<T | null> {
  try { const r = await fetch(url); return r.ok ? ((await r.json()) as T) : null; } catch { return null; }
}
export const getIssue = (id: string) => pcGet<{ issue: PcIssue; comments: PcComment[] }>(`/api/paperclip/issues/${id}`);

/** Paperclip-Zustand (Agents, Läufe, Aufgaben, Freigaben); lädt periodisch, solange die Ansicht offen ist. */
export function usePaperclip(active: boolean) {
  const [ov, setOv] = useState<PcOverview | null>(null);
  const [approvals, setApprovals] = useState<PcApproval[]>([]);
  const reload = useCallback(async () => {
    const [o, a] = await Promise.all([pcGet<PcOverview>("/api/paperclip/overview"), pcGet<{ items: PcApproval[] }>("/api/paperclip/approvals")]);
    setOv(o ?? { status: { connected: false } });
    setApprovals(a?.items ?? []);
  }, []);
  useEffect(() => {
    if (!active) return;
    const first = setTimeout(() => void reload(), 0);
    const iv = setInterval(() => void reload(), 6000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [active, reload]);
  return { ov, approvals, reload };
}
