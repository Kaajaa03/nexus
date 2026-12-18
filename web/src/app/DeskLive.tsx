// Halle, Zone „Läuft jetzt“: lokale Claude-Sessions (/api/live) und Paperclip-Läufe auf der VM in einer Liste.
// Genau eine Zeile ist aufgeklappt (Werkzeuge, Profil, Subagents); ruhige Sessions liegen eingeklappt darunter.
import { useMemo, useState } from "react";
import { colors } from "./pal";
import { fmtAge, isInternalTool, sessionLabel, shortNum, tagOf, topSessions, type Session, type Sub } from "./halle-model";
import { toolText, type StreamSpec } from "./streams";
import { Badge, Profile, Stream, Tools } from "./SessionBits";
import type { VmRun } from "./vm-runs";

export interface Kz { arbeiten: number; takt: number; tokens: number }

function SubList({ subs, nowMs, sel, onSub }: { subs: Sub[]; nowMs: number; sel: string | null; onSub: (id: string) => void }) {
  if (!subs.length) return null;
  const list = [...subs].sort((a, b) => Number(a.finished) - Number(b.finished) || b.lastTs - a.lastTs).slice(0, 5);
  return (
    <ul className="np-dk-subs" aria-label="Subagents">
      {list.map((u) => (
        <li key={u.id}>
          <button className={sel === u.id ? "sel" : ""} aria-pressed={sel === u.id} data-sub={u.finished ? "angekommen" : "unterwegs"} onClick={() => onSub(u.id)}
            title={`${u.description || u.type} · Klick: Spur im Plan und Ereignisse`}>
            <span className="np-dk-sk">{u.finished ? "fertig" : "unterwegs"}</span>
            <b>{u.type}</b>
            <span className="np-dk-sd">{u.description}</span>
            <span className="np-dk-sa">{fmtAge((nowMs - u.lastTs) / 1000)}</span>
          </button>
        </li>
      ))}
      {subs.length > list.length && <li className="np-dk-more-n">{`+ ${subs.length - list.length} weitere`}</li>}
    </ul>
  );
}

export default function DeskLive({ sessions, vm, nowMs, palKey, kz, err, selSession, selSub, stream, onSession, onSub, onCloseStream, onAgents }: {
  sessions: Session[]; vm: { connected: boolean; runs: VmRun[] } | null; nowMs: number; palKey: string; kz: Kz; err: boolean;
  selSession: string | null; selSub: string | null; stream: StreamSpec | null;
  onSession: (sid: string) => void; onSub: (id: string) => void; onCloseStream: () => void; onAgents: () => void;
}) {
  const pal = useMemo(() => colors(), [palKey]);
  const all = useMemo(() => topSessions(sessions, sessions.length), [sessions]);
  const active = all.filter((s) => s.status !== "ruhig");
  const quiet = all.filter((s) => s.status === "ruhig");
  const [showQuiet, setShowQuiet] = useState(false);
  // undefined = keine eigene Wahl: dann ist die oberste aktive Session offen; null = bewusst alles zu. Eine verschwundene Wahl fällt zurück.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const cur = open === null ? null : open && all.some((s) => s.id === open) ? open : active[0]?.id ?? null;
  const vmRuns = vm?.runs ?? [];
  const vmNote = vm === null ? "VM (Paperclip) lädt …" : !vm.connected ? "VM (Paperclip) nicht erreichbar" : vmRuns.length ? `VM (Paperclip) verbunden · ${vmRuns.length} ${vmRuns.length === 1 ? "Lauf" : "Läufe"}` : "VM (Paperclip) verbunden · nichts läuft";
  const empty = !all.length && !vmRuns.length;

  const row = (s: Session) => {
    const isOpen = cur === s.id;
    const last = s.events.find((e) => !isInternalTool(e.tool));
    return (
      <li key={s.id} className={`np-dk-s s-${s.status}${isOpen ? " open" : ""}${selSession === s.id ? " sel" : ""}`}>
        <div className="np-dk-sh" data-cand={`s-${s.id}`} tabIndex={0} role="button" aria-expanded={isOpen}
          aria-label={`Session ${sessionLabel(s)}, ${s.status}: ${s.title}`}
          onClick={() => setOpen(isOpen ? null : s.id)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); setOpen(isOpen ? null : s.id); } }}>
          <Badge status={s.status} lastTs={s.lastTs} nowMs={nowMs} pal={pal} />
          <span className="np-dk-o">LOKAL</span>
          <b className="np-dk-nm" title={`Projektordner ${s.project}`}>{sessionLabel(s)}</b>
          <span className="np-dk-age">{`vor ${fmtAge((nowMs - s.lastTs) / 1000)}`}</span>
          <p className="np-dk-t" title={s.title}>{s.title}</p>
          {!isOpen && last && (
            <p className="np-dk-last"><span className={`np-tag k-${tagOf(last.tool).toLowerCase()}`}>{tagOf(last.tool)}</span><span className="np-cm">{toolText(last.tool, last.target)}</span></p>
          )}
          {!isOpen && s.subs.some((u) => !u.finished) && <p className="np-dk-subn">{`${s.subs.filter((u) => !u.finished).length} Subagent${s.subs.filter((u) => !u.finished).length === 1 ? "" : "s"} unterwegs`}</p>}
        </div>
        {isOpen && (
          <div className="np-dk-sb">
            <div className="np-dk-ml"><span>{s.model}</span><span>{`${shortNum(s.outTokens)} Tokens`}</span>
              <button className="np-dk-b" aria-pressed={selSession === s.id} onClick={() => onSession(s.id)}>Ereignisstrom</button></div>
            <Tools s={s} nowMs={nowMs} pal={pal} rows={5} />
            <div className="np-dk-pw"><Profile s={s} pal={pal} /><span>15 min</span><span>jetzt</span></div>
            <SubList subs={s.subs} nowMs={nowMs} sel={selSub} onSub={onSub} />
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="np-dk-z np-dk-live" aria-label="Läuft jetzt">
      <header className="np-dk-h">
        <h2>LÄUFT JETZT</h2>
        <span className="np-dk-n" aria-label={`${kz.arbeiten} arbeiten`}>{kz.arbeiten}</span>
        <span className="np-dk-kz" title="Werkzeugaufrufe der letzten 60 s · Ausgabe-Tokens im gelesenen Ausschnitt (15 min)">{`Takt ${kz.takt}/min · ${shortNum(kz.tokens)} Tokens`}</span>
      </header>
      <div className="np-dk-body">
        {empty ? (
          <div className="np-dk-empty">
            <p className="np-dk-calm">{err ? "Live-Lage nicht erreichbar." : "Gerade läuft nichts."}</p>
            <p className="np-dk-brief">{err ? "Der Server antwortet nicht auf /api/live." : "Starte eine Claude-Code-Session oder gib einem Agent einen Auftrag (@agent in der Befehlszeile), dann erscheint sie hier live."}</p>
          </div>
        ) : (
          <ul className="np-dk-list">
            {active.map(row)}
            {vmRuns.map((r) => (
              <li key={r.id} className={`np-dk-s np-dk-vmr s-${r.status === "running" ? "arbeitet" : "wartet"}`}>
                <div className="np-dk-sh" data-cand={`v-${r.id}`} tabIndex={0} role="button" aria-label={`VM-Lauf ${r.agent}: ${r.issue}. Enter öffnet Agents`}
                  onClick={onAgents} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onAgents(); } }}>
                  <Badge status={r.status === "running" ? "arbeitet" : "wartet"} lastTs={nowMs} nowMs={nowMs} pal={pal} label={r.status === "running" ? "ARBEITET" : "WARTET"} />
                  <span className="np-dk-o vm">VM</span>
                  <b className="np-dk-nm" title={r.agent}>{r.agent}</b>
                  <span className="np-dk-age">{r.startedAt ? `seit ${fmtAge((nowMs - r.startedAt) / 1000)}` : ""}</span>
                  <p className="np-dk-t" title={r.issue}>{r.issue}</p>
                  {r.model && <p className="np-dk-last"><span className="np-cm">{r.model}</span></p>}
                </div>
              </li>
            ))}
            {quiet.length > 0 && (
              <li className="np-dk-qt">
                <button className="np-dk-more" aria-expanded={showQuiet} onClick={() => setShowQuiet((v) => !v)}>
                  {`${quiet.length} ruhig${quiet.length === 1 ? "e Session" : "e Sessions"} (15 min)`}<span>{showQuiet ? "ausblenden" : "zeigen"}</span>
                </button>
              </li>
            )}
            {showQuiet && quiet.map(row)}
          </ul>
        )}
        {stream && <Stream spec={stream} nowMs={nowMs} pal={pal} onClose={onCloseStream} />}
      </div>
      <footer className="np-dk-f">
        <span className="np-dk-con" title="Paperclip-Agents auf der VM (alle 15 s)">{vmNote}</span>
      </footer>
    </section>
  );
}
