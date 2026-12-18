// Tab Arbeit: Vorschläge für neue Aufgaben (Vault-To-dos, Coach-Tipps, fehlgeschlagene Läufe). Übernehmen legt nur an, startet nie.
import { useCallback, useEffect, useState } from "react";
import type { Task } from "./types";

export interface Suggestion { key: string; title: string; description: string; source: "vault" | "coach" | "verlauf"; ref: string; why: string }
const LABEL = { vault: "Vault", coach: "Coach", verlauf: "Verlauf" } as const;
const OPEN_KEY = "nexus.suggest.open2";
const SHOW = 5;

const api = {
  async list(): Promise<Suggestion[] | null> {
    try { const r = await fetch("/api/tasks/suggestions"); return r.ok ? ((await r.json()) as { items: Suggestion[] }).items : null; } catch { return null; }
  },
  async act(key: string, what: "accept" | "dismiss"): Promise<{ ok: true; task?: Task } | { ok: false; error: string }> {
    try {
      const r = await fetch(`/api/tasks/suggestions/${key}/${what}`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as Task & { error?: string };
      return r.ok ? { ok: true, task: what === "accept" ? j : undefined } : { ok: false, error: j.error ?? `Fehler ${r.status}` };
    } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
  },
};

export default function Suggestions({ onOpenNote, onAccepted, reloadKey }: { onOpenNote: (p: string) => void; onAccepted: (t: Task) => void; reloadKey: number }) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === "1");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => { const l = await api.list(); if (l) setItems(l); }, []);
  useEffect(() => {
    void load();
    const iv = setInterval(() => void load(), 60000);
    return () => clearInterval(iv);
  }, [load, reloadKey]);

  const act = async (s: Suggestion, what: "accept" | "dismiss") => {
    if (busy) return;
    setBusy(s.key); setErr(null);
    const r = await api.act(s.key, what);
    setBusy(null);
    if (!r.ok) { setErr(r.error); void load(); return; }
    setItems((l) => l.filter((x) => x.key !== s.key));
    if (r.task) onAccepted(r.task);
  };

  if (!items.length && !err) return null;
  const vis = all ? items : items.slice(0, SHOW);
  return (
    <details className="np-sg" open={open} aria-label="Vorschläge" onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpen(o); localStorage.setItem(OPEN_KEY, o ? "1" : "0"); }}>
      <summary>Vorschläge <b>{items.length}</b></summary>
      {err && <p className="np-cerr np-sg-more" role="alert">{err}</p>}
      <ul>
        {vis.map((s) => (
          <li key={s.key} data-source={s.source}>
            <div className="np-sg-t">
              <b>{s.title}</b>
              <span className="np-sg-m">
                {s.source === "vault" ? <button type="button" className="np-sg-src" title={`Notiz öffnen: ${s.ref}`} onClick={() => onOpenNote(s.ref)}>{LABEL.vault} · {s.ref}</button> : <>{LABEL[s.source]}</>}
                {" · "}{s.why}
              </span>
            </div>
            <div className="np-sg-acts">
              <button type="button" className="btn" disabled={busy === s.key} aria-label={`Übernehmen: ${s.title}`} onClick={() => void act(s, "accept")}>Übernehmen</button>
              <button type="button" className="btn ghost" disabled={busy === s.key} aria-label={`Verwerfen: ${s.title}`} onClick={() => void act(s, "dismiss")}>Verwerfen</button>
            </div>
          </li>
        ))}
      </ul>
      {items.length > SHOW && <p className="np-sg-more"><button type="button" onClick={() => setAll((v) => !v)}>{all ? "weniger" : `mehr (${items.length - SHOW})`}</button></p>}
    </details>
  );
}
