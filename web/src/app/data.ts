import { useCallback, useEffect, useRef, useState } from "react";
import type { Approval, AttentionItem, ExecutorInfo, Run, RunSummary, Task } from "./types";
import type { AdoRaw, GhRaw } from "./aussen";
import { dueAttention } from "./halle-model";
import { notifyDue } from "./due-notify";
import { newlyFinished, notifyFinished, toReview, workAttention } from "./work";
import { approvalAttention, collectApprovals, splitApprovals, topAttention, type RawAutoRun, type RawDraft, type RawPcApproval } from "./approvals";

async function getJson<T>(url: string): Promise<T | null> {
  try { const r = await fetch(url); return r.ok ? ((await r.json()) as T) : null; } catch { return null; }
}

/** Ein Lauf: starten, per SSE verfolgen, Vorschläge freigeben. Alles gegen die echte API. */
export function useRun(onChange: () => void) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const es = useRef<EventSource | null>(null);

  const stop = () => { es.current?.close(); es.current = null; };
  useEffect(() => stop, []);

  const refresh = useCallback(async (id: string) => {
    const r = await getJson<Run>(`/api/runs/${id}`);
    if (r) setRun(r);
    return r;
  }, []);

  const attach = useCallback((id: string) => {
    stop();
    const src = new EventSource(`/api/runs/${id}/events`);
    es.current = src;
    src.onmessage = (e) => {
      const m = JSON.parse(e.data) as { type: string; run?: Run };
      if (m.type === "snapshot" && m.run) {
        setRun(m.run);
        if (m.run.status !== "running") { src.close(); onChange(); }
      } else if (m.type === "step") void refresh(id);
    };
    src.onerror = () => { src.close(); void refresh(id).then(onChange); };
  }, [onChange, refresh]);

  const load = useCallback(async (id: string) => {
    setError(null);
    const r = await refresh(id);
    if (r?.status === "running") attach(id);
  }, [attach, refresh]);

  const start = useCallback(async (request: string, contextPath?: string, executor?: string) => {
    setError(null);
    const r = await fetch("/api/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ request, contextPath: contextPath ?? null, executor: executor ?? "vault-research" }) });
    const j = (await r.json().catch(() => ({}))) as Run & { error?: string };
    if (!r.ok && !j.id) { setError(j.error ?? `Fehler ${r.status}`); return; }
    setRun(j);
    attach(j.id);
  }, [attach]);

  const approve = useCallback(async (id: string, indexes: number[]) => {
    const r = await fetch(`/api/runs/${id}/approve`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ indexes }) });
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    if (!r.ok) { setError(j.error ?? `Fehler ${r.status}`); return; }
    await refresh(id);
    onChange();
  }, [onChange, refresh]);

  /** Lauf verwerfen (nur nicht laufende): löscht ihn samt offener Vorschläge. */
  const discard = useCallback(async (id: string) => {
    const r = await fetch(`/api/runs/${id}`, { method: "DELETE" });
    if (!r.ok) { const j = (await r.json().catch(() => ({}))) as { error?: string }; setError(j.error ?? `Fehler ${r.status}`); return; }
    stop(); setRun(null); setError(null); onChange();
  }, [onChange]);
  return { run, error, start, load, approve, discard };
}

const DAY = 86400000;
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export interface Today { notes: number; notesToday: number; tasksOpen: number; toReview: number; executor: string }

/**
 * Aufmerksamkeit (max. 5) und „Heute“ aus echten Daten; Neuladen per tick.
 * Freigaben kommen aus einem Eingang (approvals.ts): `approvals` = frische (Fokus, Tür, Attention, Fußzeile), `stale` = älter als 24 h.
 */
export function useOverview(tick: number) {
  const [attention, setAttention] = useState<AttentionItem[]>([]);
  const [attentionAll, setAttentionAll] = useState<AttentionItem[]>([]);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [stale, setStale] = useState<Approval[]>([]);
  const [today, setToday] = useState<Today | null>(null);
  const [tasksAll, setTasksAll] = useState<Task[]>([]);
  const [nSuggest, setNSuggest] = useState(0);
  const [offline, setOffline] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const seenWork = useRef<Set<string> | null>(null); // bereits gesehene Agent-Läufe (keine Meldung beim ersten Laden)
  // Rohantworten für den Außenraum der Halle: undefined = lädt noch, null = Server antwortet nicht
  const [ext, setExt] = useState<{ ado: AdoRaw | null | undefined; gh: GhRaw | null | undefined }>({ ado: undefined, gh: undefined });

  useEffect(() => {
    let live = true;
    const load = async () => {
      const [runs, tasks, recent, execs, pcAppr, health, autos, ado, gh, drafts, sugg] = await Promise.all([
        getJson<RunSummary[]>("/api/runs"), getJson<Task[]>("/api/tasks"),
        getJson<{ path: string; mtime: number }[]>("/api/recent?n=200"), getJson<ExecutorInfo[]>("/api/executors"),
        getJson<{ items?: RawPcApproval[] }>("/api/paperclip/approvals"),
        getJson<{ vault: { notes: number } }>("/api/health"),
        getJson<{ runs: RawAutoRun[] }>("/api/automations"),
        getJson<AdoRaw>("/api/ado/items"),
        getJson<GhRaw>("/api/github/prs"),
        getJson<{ items?: RawDraft[] }>("/api/coach/drafts"),
        getJson<{ items?: unknown[] }>("/api/tasks/suggestions"),
      ]);
      if (!live) return;
      if (!runs && !tasks) { setOffline(true); return; }
      setOffline(false);
      setExt((p) => (JSON.stringify(p) === JSON.stringify({ ado, gh }) ? p : { ado, gh }));
      setAiReady(!!execs?.some((e) => e.id === "claude-cli" && e.status === "bereit"));

      // Ein Freigabe-Eingang: frische zählen für Attention/Fokus/Tür/Fußzeile, veraltete (> 24 h) nur gruppiert
      const split = splitApprovals(collectApprovals({ runs, pc: pcAppr?.items, autos: autos?.runs, drafts: drafts?.items }), Date.now());
      const items: AttentionItem[] = approvalAttention(split.fresh);
      for (const t of (tasks ?? []).filter((x) => x.issueStatus === "blocked" && x.status !== "erledigt"))
        items.push({ id: `b-${t.id}`, kind: "Fehler", title: `Blockiert: ${t.title}`, meta: `Aufgabe${t.delegation ? ` · ${t.delegation.identifier}` : ""} · Agent kommt nicht weiter`, at: t.updated, action: { type: "view", view: "aufgaben" } });
      const wItems = workAttention(tasks ?? []);
      notifyFinished(newlyFinished(seenWork.current, wItems));
      seenWork.current = new Set(wItems.map((i) => i.id));
      notifyDue(tasks ?? []);
      setTasksAll((p) => (JSON.stringify(p) === JSON.stringify(tasks ?? []) ? p : tasks ?? []));
      setNSuggest(sugg?.items?.length ?? 0);
      items.push(...wItems, ...dueAttention(tasks ?? [], Date.now()));
      for (const p of gh?.items ?? []) {
        if (p.reason === "Review angefragt") items.push({ id: `gh-${p.repo}-${p.number}`, kind: "Aufgabe", title: `PR prüfen: ${p.title}`, meta: `GitHub · ${p.repo}#${p.number} · Checks ${p.checks}`, action: { type: "url", url: p.url } });
        else if (p.checks === "fehler") items.push({ id: `gh-${p.repo}-${p.number}`, kind: "Fehler", title: `Eigener PR mit fehlgeschlagenen Checks: ${p.title}`, meta: `GitHub · ${p.repo}#${p.number}`, action: { type: "url", url: p.url } });
      }
      for (const x of (ado?.items ?? [])) items.push({ id: `ado-${x.url}`, kind: x.kind === "Pipeline" ? "Fehler" : "Aufgabe", title: x.kind === "Pipeline" ? `Pipeline fehlgeschlagen: ${x.title}` : `Work Item: ${x.title}`, meta: `Azure DevOps · ${x.meta}`, action: { type: "url", url: x.url } });
      for (const r of (runs ?? []).filter((x) => x.status === "failed" && Date.now() - x.created < DAY))
        items.push({ id: `f-${r.id}`, kind: "Fehler", title: `Anfrage fehlgeschlagen: ${r.request}`, meta: "Fehler · letzte 24 h", at: r.created, action: { type: "run", id: r.id } });
      for (const t of (tasks ?? []).filter((x) => x.status !== "erledigt" && x.assignee === "Nutzer"))
        items.push({ id: `t-${t.id}`, kind: "Aufgabe", title: t.title, meta: `Aufgabe · ${t.status}`, action: { type: "note", path: t.origin.source, quote: t.origin.quote } });
      setApprovals((p) => (JSON.stringify(p) === JSON.stringify(split.fresh) ? p : split.fresh));
      setStale((p) => (JSON.stringify(p) === JSON.stringify(split.stale) ? p : split.stale));
      setAttentionAll(items); // ungekürzt: die Halle zählt Freigaben, Fehler und das Tagesbriefing aus allem
      setAttention(topAttention(items));

      const t0 = startOfToday();
      const ex = (execs ?? []).map((e) => `${e.name.split(" (")[0]} ${e.status}`).join(" · ");
      setToday({
        notes: health?.vault.notes ?? 0,
        notesToday: (recent ?? []).filter((n) => n.mtime >= t0).length,
        tasksOpen: (tasks ?? []).filter((x) => x.status !== "erledigt").length,
        toReview: toReview(tasks ?? []),
        executor: ex || "kein Executor",
      });
    };
    void load();
    const iv = setInterval(() => void load(), 10000);
    return () => { live = false; clearInterval(iv); };
  }, [tick]);

  return { attention, attentionAll, approvals, stale, today, offline, aiReady, ext, tasksAll, nSuggest };
}
