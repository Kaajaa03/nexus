// Tab Arbeit, Detail einer lokalen Aufgabe: Agent-Lauf starten (Agent · Ordner), live verfolgen, Ergebnis prüfen, „Nochmal“ mit Rückmeldung.
import { useEffect, useRef, useState } from "react";
import { runsApi } from "../api";
import { age, folderName, workLine } from "./auftragsbuch";
import { statsLine, workApi, workBlock, type WorkDiff, type WorkOptions } from "./work";
import { SHOW_DIFF_EVENT } from "./review";
import type { Task } from "./types";

type Msg = { ok: boolean; text: string } | null;
const STATE: Record<string, string> = { wartet: "wartet", "läuft": "läuft", fertig: "fertig · prüfen", fehler: "Fehler", abgebrochen: "abgebrochen" };

/** `compact`: Kopfaktionen im Chat-Panel (Auswahl, Starten/Abbrechen/Erledigt, Änderungen). Ergebnis, Log und Rückmeldung liefert dort der Chat. */
export default function WorkBox({ task, opts, now, onChanged, compact = false }: { task: Task; opts: WorkOptions | null; now: number; onChanged: (m: Msg) => void; compact?: boolean }) {
  const w = task.work ?? null;
  const active = w?.state === "läuft" || w?.state === "wartet";
  const [agent, setAgent] = useState<string>(w?.agent ?? "");
  const [cwd, setCwd] = useState<string>(w?.cwd ?? "");
  const [why, setWhy] = useState<string>("");
  const [dirty, setDirty] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [diff, setDiff] = useState<WorkDiff | { error: string } | "lädt" | null>(null);
  // Neuer Durchgang oder andere Aufgabe: alte Diff-Ansicht verwerfen
  useEffect(() => { setDiff(null); }, [task.id, w?.finished]);
  const filesRef = useRef<HTMLSpanElement>(null);
  // Sprung aus dem Review: Diff laden (falls zu) und ins Bild holen
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent).detail !== task.id) return;
      setDiff((d) => d ?? "lädt");
      void workApi.diff(task.id).then((x) => { setDiff(x); requestAnimationFrame(() => filesRef.current?.scrollIntoView({ block: "nearest" })); });
    };
    window.addEventListener(SHOW_DIFF_EVENT, on);
    return () => window.removeEventListener(SHOW_DIFF_EVENT, on);
  }, [task.id]);
  const toggleDiff = async () => { if (diff) { setDiff(null); return; } setDiff("lädt"); setDiff(await workApi.diff(task.id)); };

  // Ohne bisherigen Lauf schlägt NEXUS Agent und Ordner aus Titel und Beschreibung vor
  useEffect(() => {
    if (w) return;
    let live = true;
    void workApi.preview(`${task.title}\n${task.description ?? ""}`).then((p) => {
      if (!live || !p) return;
      setAgent((a) => a || p.agent || ""); setCwd((c) => c || p.cwd || ""); setWhy(`${p.agentWhy} · ${p.cwdWhy}`); setDirty(p.dirty);
    });
    return () => { live = false; };
  }, [task.id, task.title, task.description, w]);

  const go = async (f: () => ReturnType<typeof workApi.start>, ok: string) => {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const r = await f();
      if (r.ok) { setSure(false); setFb(""); onChanged({ ok: true, text: ok }); }
      else if (r.dirty) { setSure(true); setDirty(true); setErr("Der Ordner hat offene Änderungen. Der Agent ändert direkt darin. Nochmal klicken startet trotzdem."); }
      else setErr(r.error);
    } finally { setBusy(false); }
  };
  const start = () => go(() => workApi.start(task.id, { agent: agent || null, cwd: cwd || undefined, confirmDirty: sure }), `Gestartet: ${agent || "Claude"} in ${folderName(cwd)}.`);
  const cancel = () => go(() => workApi.cancel(task.id), "Lauf abgebrochen.");
  const again = () => go(() => workApi.retry(task.id, fb.trim(), sure), "Nochmal gestartet: der Agent setzt mit deiner Rückmeldung fort.");
  const done = async () => {
    if (busy) return;
    setBusy(true);
    try { await runsApi.patchTask(task.id, { status: "erledigt", evidence: (w?.result ?? "").trim().slice(0, 2000) || "Agent-Lauf geprüft" }); onChanged({ ok: true, text: "Erledigt: Ergebnis des Agents ist der Nachweis." }); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const folders = opts ? [...new Set([...(cwd ? [cwd] : []), ...opts.folders])] : cwd ? [cwd] : [];
  const blockedBy = workBlock(opts);
  const picker = (
    <div className="np-wk-pick">
      <label><span className="np-ab-cap">Agent</span>
        <select value={agent} onChange={(e) => setAgent(e.target.value)} disabled={busy} aria-label="Agent für den Lauf">
          <option value="">Claude (ohne Agent-Profil)</option>
          {(opts?.agents ?? []).map((a) => <option key={a.name} value={a.name}>{a.name}{a.model ? ` · ${a.model}` : ""}</option>)}
        </select>
      </label>
      <label><span className="np-ab-cap">Ordner</span>
        <select value={cwd} onChange={(e) => { setCwd(e.target.value); setSure(false); }} disabled={busy} aria-label="Ordner, in dem der Agent arbeitet">
          {!cwd && <option value="">– wählen –</option>}
          {folders.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>
    </div>
  );

  return (
    <section className="np-wk-box" data-state={w?.state ?? "neu"} aria-label="Agent-Lauf">
      {!compact && <h3>AGENT-LAUF {w && <span className={`np-wk-st${active ? " on" : ""}${w.state === "fehler" ? " bad" : ""}`}>{STATE[w.state] ?? w.state}</span>}</h3>}

      {(!w || w.state === "fehler" || w.state === "abgebrochen") && (
        <>
          {w?.error && !compact && <p className="np-cerr" role="alert">{w.error}</p>}
          {picker}
          {!w && why && <p className="np-ab-dim">Vorschlag: {why}</p>}
          {dirty && !sure && <p className="np-wk-dirty">Ordner hat offene Änderungen: der Agent ändert direkt darin.</p>}
          <div className="np-ab-acts">
            <button className={`btn${sure ? " sure" : ""}`} disabled={busy || !cwd || !!blockedBy} onClick={() => void start()}>{busy ? "startet …" : sure ? "Trotzdem starten" : w ? "Erneut starten" : "Starten"}</button>
            {blockedBy && <span className="np-ab-dim">{blockedBy}</span>}
          </div>
        </>
      )}

      {w && active && (
        <>
          {!compact && <p className="np-wk-now"><b>{w.agent ?? "Claude"}</b> in <b title={w.cwd}>{folderName(w.cwd)}</b> · {workLine(w)}{w.started ? ` · seit ${age(w.started, now)}` : ""}</p>}
          {!compact && w.sessionId && <p className="np-ab-dim">Läuft als Claude-Code-Session und erscheint in der Halle unter „Läuft jetzt“.</p>}
          <div className="np-ab-acts"><button className="btn ghost" disabled={busy} onClick={() => void cancel()}>Abbrechen</button></div>
        </>
      )}

      {w && w.state === "fertig" && task.status !== "erledigt" && (
        <>
          {!compact && <>
            <p className="np-wk-now"><b>{w.agent ?? "Claude"}</b> in <b title={w.cwd}>{folderName(w.cwd)}</b>{w.finished ? ` · fertig vor ${age(w.finished, now)}` : ""}{w.stats ? ` · ${statsLine(w.stats)}` : ""}</p>
            <span className="np-ab-cap">Ergebnis</span>
            <pre className="np-wk-res">{w.result?.trim() || "(kein Ergebnistext)"}</pre>
          </>}
          <div className="np-ab-acts"><button className="btn" disabled={busy} onClick={() => void done()}>Erledigt</button></div>
          {!compact && <div className="np-ab-cf">
            <textarea rows={2} value={fb} onChange={(e) => setFb(e.target.value)} placeholder="Rückmeldung an den Agent: was fehlt, was anders …" aria-label="Rückmeldung für einen weiteren Durchgang" />
            <div className="np-ab-acts"><button className={`btn ghost${sure ? " sure" : ""}`} disabled={busy || !fb.trim()} onClick={() => void again()}>{sure ? "Trotzdem fortsetzen" : "Nochmal mit Rückmeldung"}</button></div>
          </div>}
        </>
      )}

      {w && (w.files?.length ?? 0) > 0 && (
        <>
          <span ref={filesRef} className="np-ab-cap">{`Geänderte Dateien · ${w.files!.length}`}</span>
          <ul className="np-wk-files">{w.files!.slice(0, 20).map((f) => <li key={f}>{f}</li>)}</ul>
          {!active && <div className="np-ab-acts"><button className="btn ghost" aria-expanded={!!diff} onClick={() => void toggleDiff()}>{diff ? "Änderungen ausblenden" : "Änderungen ansehen"}</button></div>}
          {diff === "lädt" && <p className="np-ab-dim">Lädt Änderungen …</p>}
          {diff && diff !== "lädt" && "error" in diff && <p className="np-cerr" role="alert">{diff.error}</p>}
          {diff && diff !== "lädt" && "files" in diff && (
            <div className="np-wk-diff" aria-label="Änderungen des Agents">
              {!diff.git && <p className="np-ab-dim">Kein Git-Ordner: nur die Liste der Dateien ist bekannt.</p>}
              {diff.files.map((f) => (
                <section key={f.path}>
                  <h4><span>{f.path}</span><em>{f.kind}</em></h4>
                  {f.lines.length > 0 && <pre>{f.lines.map((l, i) => <span key={i} className={l.startsWith("@@") ? "h" : l.startsWith("+") ? "a" : l.startsWith("-") ? "d" : undefined}>{l || " "}</span>)}</pre>}
                  {f.truncated && <p className="np-ab-dim">gekürzt (erste 400 Zeilen)</p>}
                </section>
              ))}
            </div>
          )}
        </>
      )}
      {w && !compact && (w.log?.length ?? 0) > 0 && (
        <>
          <span className="np-ab-cap">Werkzeugaufrufe</span>
          <ol className="np-wk-log" aria-label="Werkzeugaufrufe des Agents">
            {w.log!.slice(-12).reverse().map((l, i) => <li key={`${l.ts}-${i}`}><b>{l.tool}</b><span>{l.target}</span><em>{age(l.ts, now)}</em></li>)}
          </ol>
        </>
      )}
      {w && !compact && w.attempts.length > 1 && <p className="np-ab-dim">{`${w.attempts.length} Durchgänge`}</p>}
      {err && <p className="np-cerr" role="alert">{err}</p>}
    </section>
  );
}
