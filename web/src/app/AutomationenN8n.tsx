import { useCallback, useEffect, useState } from "react";
import "./np-n8n.css";

interface Wf { id: string; name: string; active: boolean; updatedAt: string; tags: string[]; link: string }
interface Ex { id: string; workflowId: string; workflowName?: string; status: string; startedAt: string; stoppedAt?: string }
interface Ov { url: string; configured: boolean; reachable: boolean; version?: string; error?: string; workflows: Wf[]; executions: Ex[] }
interface Hook { base: string; tokenHint: string }

const when = (s: string) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? "–" : d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
const cls = (s: string) => (s === "ok" ? "ok" : s === "fehler" ? "bad" : "run");

/** n8n-Ansicht (hybrid): Workflows und Ausführungen aus der lokalen n8n-Instanz, dazu der tokengeschützte Eingang. Pollt nur, solange sie sichtbar (eingehängt) ist. */
export default function AutomationenN8n() {
  const [ov, setOv] = useState<Ov | null>(null);
  const [hook, setHook] = useState<Hook | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const r = await fetch("/api/n8n/overview"); if (r.ok) setOv((await r.json()) as Ov); } catch { /* nächster Versuch beim Poll */ }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    const iv = setInterval(() => void load(), 15000);
    return () => { clearTimeout(t); clearInterval(iv); };
  }, [load]);
  const loadHook = useCallback(async () => {
    try { const r = await fetch("/api/n8n/hook"); if (r.ok) setHook((await r.json()) as Hook); } catch { /* ignorieren */ }
  }, []);
  useEffect(() => { const t = setTimeout(() => void loadHook(), 0); return () => clearTimeout(t); }, [loadHook]);

  const rotate = async () => {
    setConfirm(false);
    try {
      const r = await fetch("/api/n8n/hook/rotate", { method: "POST" });
      if (!r.ok) { setMsg("Token konnte nicht erzeugt werden."); return; }
      setToken(((await r.json()) as { token: string }).token); setMsg("Neues Token erzeugt. Das alte ist ungültig; dieses wird nur jetzt angezeigt.");
      void loadHook();
    } catch { setMsg("Token konnte nicht erzeugt werden."); }
  };
  const copy = async () => {
    if (!token) return;
    try { await navigator.clipboard.writeText(token); setMsg("Token kopiert."); } catch { setMsg("Kopieren blockiert — Token im Feld markieren und von Hand kopieren."); }
  };

  const last = (id: string) => ov?.executions.find((e) => e.workflowId === id);
  const ready = !!ov?.configured && ov.reachable && !ov.error;
  const base = hook?.base ?? "http://127.0.0.1:8800/api/hooks/n8n";
  const curl = `curl -X POST ${base}/task \\\n  -H "Authorization: Bearer <TOKEN>" -H "Content-Type: application/json" \\\n  -d '{"title":"Rechnung prüfen","description":"aus n8n"}'`;

  return (
    <div className="au-n8n">
      <p className="lab au-n8n-status" role="status">
        {!ov ? "Lade n8n …" : <>n8n: <b className={ov.reachable ? "au-n8n-ok" : "au-n8n-bad"}>{ov.reachable ? "erreichbar" : "nicht erreichbar"}</b>{ov.version ? ` · Version ${ov.version}` : ""} · {ov.url}{ov.error ? ` · ${ov.error}` : ""}</>}
      </p>

      {ov && !ready && (
        <section className="au-n8n-card" aria-label="Einrichtung">
          <h2 className="lab">Einrichtung</h2>
          <ol className="au-n8n-steps">
            <li><code>npm install -g n8n</code> (einmalig)</li>
            <li><code>npm run n8n</code> (startet lokal auf 127.0.0.1:5678)</li>
            <li>In n8n unter Settings → n8n API einen Key anlegen, als <code>N8N_API_KEY</code> setzen und NEXUS neu starten.</li>
          </ol>
        </section>
      )}

      <div className="au-n8n-cols">
        <section className="au-n8n-card" aria-label="Workflows">
          <h2 className="lab">Workflows ({ov?.workflows.length ?? 0})</h2>
          {ov && ov.workflows.length === 0 && <p className="lab dim">{ready ? "Keine Workflows in n8n." : "Keine Daten."}</p>}
          <ul className="au-n8n-list">
            {ov?.workflows.map((w) => {
              const l = last(w.id);
              return (
                <li key={w.id}>
                  <b>{w.name}</b>
                  <span className="mono au-n8n-meta">{w.active ? "aktiv" : "inaktiv"}{w.tags.length ? ` · ${w.tags.join(", ")}` : ""}</span>
                  <span className="mono au-n8n-meta">{l ? <>letzter Lauf: <span className={`au-n8n-${cls(l.status)}`}>{l.status}</span> · {when(l.startedAt)}</> : "kein Lauf in den letzten 20"}</span>
                  <a href={w.link} target="_blank" rel="noopener">In n8n öffnen ↗</a>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="au-n8n-card" aria-label="Ausführungen">
          <h2 className="lab">Letzte Ausführungen</h2>
          {ov && ov.executions.length === 0 && <p className="lab dim">Keine Ausführungen.</p>}
          <ol className="au-n8n-list">
            {ov?.executions.map((e) => (
              <li key={e.id}>
                <b>{e.workflowName ?? `Workflow ${e.workflowId}`}</b>
                <span className="mono au-n8n-meta"><span className={`au-n8n-${cls(e.status)}`}>{e.status}</span> · {when(e.startedAt)}{e.stoppedAt ? ` → ${when(e.stoppedAt)}` : ""}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section className="au-n8n-card" aria-label="Eingang für n8n">
        <h2 className="lab">Eingang für n8n</h2>
        <p className="lab dim">n8n darf Aufgaben anlegen und das Vault fragen. Lokale Agents startet nur du im Tab Arbeit.</p>
        <ul className="au-n8n-eps">
          <li><code>POST {base}/task</code> <span className="lab dim">Body: title (3–200), description</span></li>
          <li><code>POST {base}/ask</code> <span className="lab dim">Body: question (3–500)</span></li>
        </ul>
        <pre className="au-n8n-code" aria-label="Beispiel">{curl}</pre>
        <p className="lab dim">In n8n: HTTP-Request-Node, Methode POST, Header <code>Authorization: Bearer &lt;TOKEN&gt;</code>, Body als JSON. Limit: 30 Anfragen pro Minute und Endpunkt.</p>
        <div className="row au-n8n-tok">
          <span className="mono">Token: {hook?.tokenHint ?? "…"}</span>
          {!confirm && <button className="btn ghost" onClick={() => setConfirm(true)}>Token neu erzeugen</button>}
          {confirm && (<>
            <span className="lab">Altes Token wird ungültig. Sicher?</span>
            <button className="btn" onClick={() => void rotate()}>Ja, neu erzeugen</button>
            <button className="btn ghost" onClick={() => setConfirm(false)}>Abbrechen</button>
          </>)}
        </div>
        {token && (
          <div className="au-hook">
            <input readOnly value={token} aria-label="Neues Token" onFocus={(e) => e.currentTarget.select()} />
            <button className="btn ghost" onClick={() => void copy()}>Kopieren</button>
          </div>
        )}
        {msg && <p className="lab ag-msg" role="status">{msg}</p>}
      </section>
    </div>
  );
}
