import { useEffect, useState } from "react";
import { fmtAge } from "./halle-model";
import { discardAll, perform, SOURCE_LABEL, splitApprovals } from "./approvals";
import type { Approval, ApprovalAction, Run } from "./types";

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/**
 * Eine Freigabe mit ihren Entscheidungen (vorhandene Endpoints aus approvals.ts). Run-Vorschläge mit Checkboxen;
 * Ablehnen ist zweistufig. Erst nach Erfolg gilt die Freigabe als entschieden (onDone), Fehler bleiben sichtbar.
 * Liefert Inhalt (`.np-cb`) und Fußzeile, damit die Entscheidungskarte der Halle und Listen denselben Baustein nutzen.
 */
export function ApprovalEntry({ item, nowMs, notice, onNotice, onDone, onChanged }: {
  item: Approval; nowMs: number; notice?: string | null; onNotice: (msg: string) => void; onDone: (id: string) => void; onChanged: () => void;
}) {
  const [run, setRun] = useState<Run | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const isRun = item.source === "run";
  const approve = item.actions.find((a) => a.kind === "approve");
  const reject = item.actions.find((a) => a.kind === "reject");

  useEffect(() => { setErr(null); setSure(false); setPicked([]); }, [item.id]);
  useEffect(() => {
    setRun(null);
    if (!isRun) return;
    let live = true;
    void fetch(`/api/runs/${item.ref}`).then(async (r) => {
      const j = (await r.json().catch(() => ({}))) as Run & { error?: string };
      if (!live) return;
      if (r.ok) setRun(j);
      else if (r.status === 404) { setErr("Dieser Lauf wurde inzwischen entfernt."); onChanged(); } // anderswo gelöscht: Liste auffrischen
      else setErr(`Vorschläge nicht ladbar: ${j.error ?? `Fehler ${r.status}`}`);
    }).catch((e: Error) => { if (live) setErr(`Vorschläge nicht ladbar: ${e.message}`); });
    return () => { live = false; };
  }, [isRun, item.ref]);

  const decide = async (a: ApprovalAction) => {
    if (busy) return;
    if (a.kind === "reject" && !sure) { setSure(true); return; }
    setBusy(true); setErr(null);
    try {
      const r = await perform(a, picked);
      if (!r.ok) { setErr(r.error); return; }
      setSure(false);
      if (isRun && a.kind === "approve") {
        const n = picked.length === 1 ? "1 Aufgabe" : `${picked.length} Aufgaben`;
        const again = await fetch(`/api/runs/${item.ref}`).then((x) => (x.ok ? (x.json() as Promise<Run>) : null)).catch(() => null);
        if (again?.status === "waiting") { setRun(again); setPicked([]); onNotice(`${n} angelegt. Weitere Vorschläge warten noch.`); onChanged(); return; }
        onNotice(`${n} angelegt, Freigabe erledigt.`);
      } else if (item.source === "automation" && a.kind === "approve" && r.data.status === "failed") {
        onNotice(`Freigegeben, der Lauf schlug danach fehl: ${typeof r.data.error === "string" ? r.data.error : "unbekannter Fehler"}`);
      } else onNotice(a.done);
      onDone(item.id); onChanged();
    } finally { setBusy(false); }
  };

  const open = (run?.proposals ?? []).map((p, i) => ({ p, i })).filter((x) => !x.p.taskId);
  return (
    <>
      <div className="np-cb">
        {notice && <p className="np-cok" role="status">{notice}</p>}
        <p className="np-ct">{item.title}</p>
        <dl className="np-cd">
          <dt>Herkunft</dt><dd>{SOURCE_LABEL[item.source]}{item.type ? ` · ${item.type}` : ""}{item.source === "automation" && item.name ? ` „${item.name}“` : ""}</dd>
          {item.createdAt !== null ? <><dt>Wartet seit</dt><dd>{fmtAge((nowMs - item.createdAt) / 1000)}</dd></> : null}
          {item.by ? <><dt>Angefragt von</dt><dd>{item.by}</dd></> : null}
          {item.source === "paperclip" && item.detail ? <><dt>Inhalt</dt><dd>{item.detail}</dd></> : null}
          {item.source === "automation" ? <><dt>Schritt</dt><dd>{item.detail || "Freigabe nötig."}</dd></> : null}
          {item.source === "coach" && item.detail ? <><dt>Entwurf</dt><dd>{item.detail}</dd></> : null}
          {isRun && run ? <><dt>Anfrage</dt><dd>{run.request}</dd></> : null}
        </dl>
        {isRun && (
          <div className="np-cp">
            <span className="np-cap">Vorschläge · Aufgaben entstehen nur mit deiner Freigabe</span>
            {!run && !err && <p className="np-cnone">lädt …</p>}
            {run && open.length === 0 && <p className="np-cnone">Keine offenen Vorschläge.</p>}
            {open.map(({ p, i }) => (
              <label key={i} className="np-pr">
                <input type="checkbox" checked={picked.includes(i)} disabled={busy} onChange={() => setPicked((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]))} />
                <span>{p.title}<small> · {p.source}</small></span>
              </label>
            ))}
            {open.length > 1 && <button className="np-lk" onClick={() => setPicked(picked.length === open.length ? [] : open.map((x) => x.i))}>{picked.length === open.length ? "Auswahl aufheben" : "Alle auswählen"}</button>}
          </div>
        )}
        {err && <p className="np-cerr" role="alert">{err}</p>}
      </div>
      <footer className="np-af">
        {approve && <button className="np-ok" disabled={busy || (isRun && !picked.length)} onClick={() => void decide(approve)}>{isRun ? `Genehmigen (${picked.length})` : approve.label}</button>}
        {reject && <button className="np-no" disabled={busy} onClick={() => void decide(reject)} onBlur={() => setSure(false)}>{sure ? "Ablehnen bestätigen" : reject.label}</button>}
        {isRun && !picked.length && !busy && <span className="np-chint">Vorschlag wählen</span>}
      </footer>
    </>
  );
}

/**
 * Veraltete Freigaben (älter als 24 h): ohne Fokus, gruppiert. Einzeln aufklappbar und entscheidbar;
 * „Alle veralteten verwerfen“ nutzt die Ablehnen-Aktion jeder Quelle und fragt vorher nach.
 */
export function StaleGroup({ items, nowMs, onDone, onChanged }: { items: Approval[]; nowMs: number; onDone: (id: string) => void; onChanged: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!items.length && !msg) return null;
  const all = async () => {
    if (busy) return;
    if (!sure) { setSure(true); return; }
    setBusy(true); setSure(false); setMsg(null);
    try {
      const r = await discardAll(items);
      r.done.forEach(onDone);
      setMsg(r.failed.length
        ? { ok: false, text: `${plural(r.done.length, "Freigabe", "Freigaben")} verworfen, ${r.failed.length} nicht: ${r.failed.map((f) => `${f.title} (${f.error})`).join("; ")}` }
        : { ok: true, text: `${plural(r.done.length, "veraltete Freigabe", "veraltete Freigaben")} verworfen.` });
      onChanged();
    } finally { setBusy(false); }
  };
  return (
    <section className="np-stale" aria-label="Veraltete Freigaben">
      <div className="np-stale-h">
        <b>VERALTET · {items.length}</b>
        <span>älter als 24 h · lösen keinen Fokus aus</span>
      </div>
      {msg && <p className={msg.ok ? "np-cok" : "np-cerr"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {items.length > 0 && (
        <>
          <ul>
            {items.map((a) => (
              <li key={a.id} className={openId === a.id ? "on" : ""}>
                <button className="np-stale-row" aria-expanded={openId === a.id} onClick={() => { setOpenId((p) => (p === a.id ? null : a.id)); setNotice(null); }}>
                  <span className="np-stale-t" title={a.title}>{a.title}</span>
                  <span className="np-stale-m">{SOURCE_LABEL[a.source]} · {a.createdAt !== null ? fmtAge((nowMs - a.createdAt) / 1000) : "–"}</span>
                </button>
                {openId === a.id && <div className="np-stale-e"><ApprovalEntry item={a} nowMs={nowMs} notice={notice} onNotice={setNotice} onDone={(id) => { onDone(id); setOpenId(null); }} onChanged={onChanged} /></div>}
              </li>
            ))}
          </ul>
          <div className="np-stale-f">
            <button className="np-stale-all" disabled={busy} onClick={() => void all()} onBlur={() => setSure(false)}>
              {busy ? "verwirft …" : sure ? `${plural(items.length, "Freigabe", "Freigaben")} endgültig verwerfen` : "Alle veralteten verwerfen"}
            </button>
            {sure && !busy && <span className="np-chint">Nochmal klicken bestätigt · lässt sich nicht rückgängig machen</span>}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Gemeinsame Freigabe-Liste: frische Einträge zum Entscheiden, darunter die veraltete Gruppe.
 * Für jeden Bereich einsetzbar (`sources` filtert auf die eigenen Einträge); Daten aus useOverview (frisch + veraltet) oder collectApprovals.
 */
export default function ApprovalList({ approvals, nowMs = Date.now(), sources, onChanged, empty = "Keine Freigabe wartet." }: {
  approvals: Approval[]; nowMs?: number; sources?: Approval["source"][]; onChanged: () => void; empty?: string;
}) {
  const [gone, setGone] = useState<string[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const mine = approvals.filter((a) => (!sources || sources.includes(a.source)) && !gone.includes(a.id));
  const { fresh, stale } = splitApprovals(mine, nowMs);
  const done = (id: string) => setGone((g) => [...g, id]);
  return (
    <div className="np-al">
      {last && <p className="np-cok" role="status">{last}</p>}
      {fresh.length === 0 && <p className="np-cnone">{empty}</p>}
      {fresh.map((a) => (
        <article key={a.id} className="np-al-i" aria-label={`Freigabe: ${a.title}`}>
          <ApprovalEntry item={a} nowMs={nowMs} onNotice={setLast} onDone={done} onChanged={onChanged} />
        </article>
      ))}
      <StaleGroup items={stale} nowMs={nowMs} onDone={done} onChanged={onChanged} />
    </div>
  );
}
