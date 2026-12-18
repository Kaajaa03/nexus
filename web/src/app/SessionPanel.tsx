// Seitenpanel „Sitzung“ (aus dem Verlauf): Kopf, Prompts, Werkzeuge, Modelle einer vergangenen Claude-Code-Sitzung. Nur lesend.
import { useEffect, useRef, useState } from "react";
import { auditApi, type SessionDetail } from "../api";
import "./np-sessiondetail.css";

const tm = (t: number) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const dm = (t: number) => new Date(t).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dur = (ms: number) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const num = (n: number) => n.toLocaleString("de-DE");
const cost = (x: number | null) => (x === null ? "–" : `$${x.toFixed(x < 1 ? 3 : 2)}`);

export default function SessionPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<SessionDetail | null>(null);
  const [err, setErr] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    let live = true;
    setD(null); setErr(false);
    auditApi.session(id).then((x) => live && setD(x)).catch(() => live && setErr(true));
    return () => { live = false; };
  }, [id]);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <aside className="np-sd" role="dialog" aria-label="Sitzung" tabIndex={-1} ref={ref}>
      <header>
        <h2>Sitzung</h2>
        <button onClick={onClose} aria-label="Schließen">Schließen · Esc</button>
      </header>
      {err && <p className="np-sd-m np-sd-err">Sitzung nicht lesbar.</p>}
      {!d && !err && <p className="np-sd-m">Lädt …</p>}
      {d && (
        <>
          <dl className="np-sd-head">
            <div><dt>Projekt</dt><dd>{d.project}</dd></div>
            <div><dt>Zeitraum</dt><dd>{dm(d.started)} – {tm(d.ended)}</dd></div>
            <div><dt>Dauer</dt><dd>{dur(d.durationMs)}</dd></div>
            <div><dt>Runden</dt><dd>{d.turns}</dd></div>
            <div><dt>API-Gegenwert</dt><dd>≈ {cost(d.costUsd)}</dd></div>
          </dl>
          <section aria-label="Prompts">
            <h3>Prompts</h3>
            {d.prompts.length === 0 ? <p className="np-sd-m">Keine Prompts.</p> : (
              <ol className="np-sd-prompts">{d.prompts.map((p, i) => <li key={i}><time dateTime={new Date(p.t).toISOString()}>{tm(p.t)}</time><span>{p.text}</span></li>)}</ol>
            )}
          </section>
          <section aria-label="Werkzeuge">
            <h3>Werkzeuge</h3>
            {d.tools.length === 0 ? <p className="np-sd-m">Keine Werkzeugaufrufe.</p> : (
              <table><thead><tr><th>Name</th><th>Anzahl</th><th>Fehler</th></tr></thead>
                <tbody>{d.tools.map((t) => <tr key={t.name}><td>{t.name}</td><td>{num(t.count)}</td><td className={t.failed ? "np-sd-bad" : undefined}>{t.failed}</td></tr>)}</tbody></table>
            )}
          </section>
          <section aria-label="Modelle">
            <h3>Modelle</h3>
            {d.models.length === 0 ? <p className="np-sd-m">Keine Modellnutzung.</p> : (
              <table><thead><tr><th>Modell</th><th>Aus</th><th>Ein</th><th>Cache</th><th>≈ $</th></tr></thead>
                <tbody>{d.models.map((m) => <tr key={m.model}><td>{m.model}</td><td>{num(m.out)}</td><td>{num(m.in)}</td><td title={`gelesen ${num(m.cacheRead)}, geschrieben ${num(m.cacheCreate)}`}>{num(m.cacheRead + m.cacheCreate)}</td><td>{cost(m.costUsd)}</td></tr>)}</tbody></table>
            )}
          </section>
        </>
      )}
    </aside>
  );
}
