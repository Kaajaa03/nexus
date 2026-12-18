// Tab Arbeit, Ergebnis-Review eines fertigen lokalen Laufs: Kopf (Zusammenfassung, Laufdaten, Dateien), Prüf-Checkliste, Nachbessern.
import { useEffect, useMemo, useState } from "react";
import { workApi, statsLine, workBlock, type WorkOptions } from "./work";
import { changedCount, loadChecks, SHOW_DIFF_EVENT, QUICK_FIXES, reviewChecklist, reviewProgress, reviewSummary, saveChecks } from "./review";
import type { Task } from "./types";

export default function Review({ task, opts, onSent }: { task: Task; opts: WorkOptions | null; onSent: () => void }) {
  const w = task.work;
  const items = useMemo(() => reviewChecklist(task), [task]);
  const [checked, setChecked] = useState<Set<string>>(() => loadChecks(task.id));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setChecked(loadChecks(task.id)); setText(""); setErr(null); setSure(false); }, [task.id]);
  if (!w || w.state !== "fertig" || task.status === "erledigt") return null;

  const toggle = (id: string) => setChecked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); saveChecks(task.id, n); return n; });
  const prog = reviewProgress(items, checked);
  const summary = reviewSummary(w.result);
  const files = changedCount(task);
  const blocked = workBlock(opts);
  const send = async (msg: string) => {
    const t = msg.trim();
    if (!t || busy || blocked) return;
    setBusy(true); setErr(null);
    try {
      const r = await workApi.message(task.id, t, sure);
      if (r.ok) { setText(""); setSure(false); onSent(); }
      else if (r.dirty) { setSure(true); setErr("Der Ordner hat offene Änderungen. Nochmal „Nachbessern“ klicken startet trotzdem."); }
      else setErr(r.error);
    } finally { setBusy(false); }
  };

  return (
    <section className="np-rv" aria-label="Review">
      <header className="np-rv-head">
        <span className="np-ab-cap">Review</span>
        <p className="np-rv-sum">{summary || "(kein Ergebnistext)"}</p>
        <p className="np-rv-meta">
          {[w.agent ?? "Claude", w.stats ? statsLine(w.stats) : "", files ? `${files} ${files === 1 ? "Datei" : "Dateien"} geändert` : "keine Dateien geändert"].filter(Boolean).join(" · ")}
          {files > 0 && <button type="button" className="np-rv-link" onClick={() => window.dispatchEvent(new CustomEvent(SHOW_DIFF_EVENT, { detail: task.id }))}>Änderungen ansehen</button>}
        </p>
      </header>

      <div className="np-rv-chk" role="group" aria-label="Prüf-Checkliste">
        <div className="np-rv-prog"><b>{prog.label}</b><span className="np-rv-bar" role="img" aria-label={`Fortschritt ${prog.label}`}><i style={{ width: `${prog.total ? Math.round((prog.done / prog.total) * 100) : 0}%` }} /></span></div>
        <ul>{items.map((i) => <li key={i.id}><label><input type="checkbox" checked={checked.has(i.id)} onChange={() => toggle(i.id)} /> <span>{i.label}</span></label></li>)}</ul>
        {prog.hint && <p className="np-rv-hint">{prog.hint}</p>}
      </div>

      <div className="np-rv-fix">
        <span className="np-ab-cap">Nachbessern</span>
        <div className="np-rv-quick" role="group" aria-label="Schnellknöpfe zum Nachbessern">
          {QUICK_FIXES.map((q) => <button key={q.id} type="button" className="btn ghost" disabled={busy || !!blocked} onClick={() => void send(q.text)}>{q.label}</button>)}
        </div>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} disabled={!!blocked} aria-label="Nachbesserung für den Agent" placeholder="Was soll der Agent noch ändern? Geht an dieselbe Session." />
        <div className="np-ab-acts">
          <button type="button" className={`btn${sure ? " sure" : ""}`} disabled={busy || !!blocked || !text.trim()} onClick={() => void send(text)}>{busy ? "sendet …" : sure ? "Trotzdem nachbessern" : "Nachbessern"}</button>
          {blocked && <span className="np-ab-dim">{blocked}</span>}
        </div>
        {err && <p className="np-cerr" role="alert">{err}</p>}
      </div>
    </section>
  );
}
