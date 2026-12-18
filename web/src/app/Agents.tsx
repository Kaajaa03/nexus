import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./np-mannschaft.css";
import Roll from "./Roll";
import { decay } from "./nachleuchten";
import { colors, usePal } from "./pal";
import { barFrac, fmtAlter, fmtDauer, lastColor, localRows, localWay, orderText, pcRows, pcWay, shortProject, type CrewAgent, type CrewReport, type Row, type Way } from "./mannschaft";
import { pcPost, usePaperclip, type PcAgent } from "./pc";
import IssueThread from "./IssueThread";

type Pal = ReturnType<typeof colors>;
const STATUS_PC: Record<string, string> = { running: "arbeitet", idle: "bereit", paused: "pausiert", error: "Fehler", active: "aktiv" };
const fmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : String(n));
const time = (s: string | null) => (s ? new Date(s).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "–");

/** Lokale Claude-Code-Agents samt Nutzung (Server: /api/crew); Fehler ist ein eigener Zustand. */
function useCrew() {
  const [crew, setCrew] = useState<CrewReport | null>(null);
  const [err, setErr] = useState(false);
  const load = useCallback(async () => {
    try { const r = await fetch("/api/crew"); if (!r.ok) throw new Error(String(r.status)); setCrew((await r.json()) as CrewReport); setErr(false); } catch { setErr(true); }
  }, []);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const iv = setInterval(() => void load(), 15000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [load]);
  return { crew, err };
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* Fallback unten */ }
  try {
    const t = document.createElement("textarea");
    t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    const ok = document.execCommand("copy");
    t.remove();
    return ok;
  } catch { return false; }
}

/** Mannschaft: Stückliste der lokalen Claude-Code-Agents und der Paperclip-Org, rechts Detail mit Laufweg und Aktionen. */
export default function Agents() {
  const { ov, approvals, reload } = usePaperclip(true);
  const { crew, err: crewErr } = useCrew();
  usePal();
  const pal = colors();
  const [sel, setSel] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 10000); return () => clearInterval(iv); }, []);
  const bomRef = useRef<HTMLElement>(null);
  const detailRef = useRef<HTMLElement>(null);

  const connected = !!ov?.status.connected;
  const local = useMemo(() => localRows(crew), [crew]);
  const pc = useMemo(() => (connected ? pcRows(ov, now) : []), [ov, connected, now]);
  const rows = useMemo(() => [...local, ...pc], [local, pc]);
  const cur = rows.find((r) => r.key === sel) ?? rows[0] ?? null;
  const maxLocal = Math.max(0, ...local.map((r) => r.uses));
  const maxPc = Math.max(0, ...pc.map((r) => r.uses));

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Enter") return;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-key]");
    if (!el) return;
    if (e.key === "Enter") { e.preventDefault(); setSel(el.dataset.key!); detailRef.current?.focus(); return; }
    e.preventDefault();
    const i = rows.findIndex((r) => r.key === el.dataset.key);
    const n = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (!n) return;
    setSel(n.key);
    bomRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(n.key)}"]`)?.focus();
  };

  const d = ov?.dashboard;
  const hints = crew?.hints ?? [];
  const rowEl = (r: Row, max: number) => {
    const age = r.lastTs ? (now - r.lastTs) / 1000 : null;
    const glow = age !== null ? decay(age, pal).color : pal.l1;
    const on = cur?.key === r.key;
    return (
      <button key={r.key} data-key={r.key} className={`np-mrow${on ? " cur" : ""}`} tabIndex={on ? 0 : -1} aria-current={on ? "true" : undefined} onClick={() => setSel(r.key)}>
        <span className="np-pos">{r.pos}</span>
        <span className="np-nm" style={{ paddingLeft: r.depth * 14 }}><b title={r.name}>{r.name}</b>{r.hint && <i className="np-flag" title="Regel-Check: siehe Detail">Regel</i>}</span>
        <span className="np-role" title={r.role}>{r.role}</span>
        <span className="np-mat" title={`Werkstoff (Modell): ${r.model}`}>{r.model}</span>
        <span className={`np-mst s-${r.status}`}><u />{r.status}</span>
        <span className="np-use"><em>{r.uses}</em><s><u style={{ width: `${Math.round(barFrac(r.uses, max) * 100)}%` }} /></s></span>
        <span className="np-last" style={{ color: lastColor(age, pal.tx2, pal.lit) }}><u style={{ background: glow }} />{age === null ? "–" : `vor ${fmtAlter(age)}`}</span>
      </button>
    );
  };

  return (
    <div className="ag mn">
      <section className="ag-bar" aria-label="Lage">
        <div><b><Roll value={crew?.totals.defined ?? 0} /></b><span className="lab">Agents lokal</span></div>
        <div><b><Roll value={crew?.totals.uses ?? 0} /></b><span className="lab">Einsätze 30 T</span></div>
        <div className={crew?.totals.running ? "hot" : ""}><b><Roll value={crew?.totals.running ?? 0} /></b><span className="lab">laufen jetzt</span></div>
        <div><b><Roll value={connected ? (d?.agents.active ?? 0) + (d?.agents.running ?? 0) : "–"} /></b><span className="lab">Paperclip aktiv</span></div>
        <div><b><Roll value={connected ? (d?.agents.paused ?? 0) : "–"} /></b><span className="lab">Paperclip pausiert</span></div>
        <div className={approvals.length ? "hot" : ""}><b><Roll value={connected ? approvals.length : "–"} /></b><span className="lab">Freigaben</span></div>
        <span className="lab end">{connected ? `Paperclip ${ov?.status.version ?? ""}` : "Paperclip nicht angebunden"}</span>
      </section>
      {hints.length > 0 && (
        <p className="mn-rule" role="status"><b>Regel-Check</b>{hints.length} {hints.length === 1 ? "Hinweis" : "Hinweise"} · Opus nur für Architektur und Design: {hints.map((h) => `${h.agent} (${h.count}×)`).join(", ")}</p>
      )}

      <div className="mn-grid">
        <nav className="mn-bom" aria-label="Stückliste Mannschaft" ref={bomRef} onKeyDown={onKey}>
          <div className="np-mhead" aria-hidden="true"><span>Pos.</span><span>Benennung</span><span>Rolle</span><span>Werkstoff</span><span>Status</span><span>Einsätze 30 T</span><span>Zuletzt</span></div>

          <h2 className="np-mgrp">Claude Code · lokal<span>{crew ? `${crew.agents.length} Einträge` : ""}</span></h2>
          {!crew && !crewErr && <p className="np-mnote">lädt …</p>}
          {crewErr && !crew && <div className="np-empty"><b className="bad">Mannschaft nicht abrufbar.</b><p>Der NEXUS-Server liefert /api/crew nicht.</p></div>}
          {crew?.dir.note && <div className="np-empty"><b>Keine lokalen Agents.</b><p>{crew.dir.note} Gesucht in <code>{crew.dir.path}</code>.</p></div>}
          {local.map((r) => rowEl(r, maxLocal))}

          <h2 className="np-mgrp">Paperclip-Org<span>{connected ? `${pc.length} Agents` : ""}</span></h2>
          {!ov && <p className="np-mnote">lädt …</p>}
          {ov && !connected && <div className="np-empty np-off"><b>nicht angebunden</b><p>Paperclip ist nicht erreichbar. Starten mit <code>npm run paperclip -- start</code> (oder paperclipStart in nexus.config.json setzen).</p></div>}
          {pc.map((r) => rowEl(r, maxPc))}
        </nav>

        <div className="mn-side">
          <section className="mn-detail" tabIndex={-1} ref={detailRef} aria-label="Detail des gewählten Agents">
            {cur?.group === "local" && <LocalDetail key={cur.key} a={crew?.agents.find((x) => `l:${x.name}` === cur.key)} now={now} pal={pal} />}
            {cur?.group === "pc" && <PcDetail key={cur.key} id={cur.key.slice(2)} ov={ov} now={now} pal={pal} reload={reload} />}
            {!cur && <p className="lab dim">Nichts ausgewählt.</p>}
          </section>
          <ApprovalsPc approvals={approvals} connected={connected} reload={reload} />
        </div>
      </div>
    </div>
  );
}

function WayList({ way, now, pal }: { way: Way[]; now: number; pal: Pal }) {
  if (way.length === 0) return <p className="lab dim">Noch keine Einsätze in den letzten 30 Tagen.</p>;
  return (
    <ol className="mn-way">
      {way.map((w) => (
        <li key={w.key}>
          <u style={{ background: decay((now - w.ts) / 1000, pal).color }} />
          <span className="np-wa">vor {fmtAlter((now - w.ts) / 1000)}</span>
          <p>{w.title}</p>
          <span className="np-ws">{w.sub}</span>
        </li>
      ))}
    </ol>
  );
}

function LocalDetail({ a, now, pal }: { a: CrewAgent | undefined; now: number; pal: Pal }) {
  const [task, setTask] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  if (!a) return <p className="lab dim">Agent nicht mehr vorhanden.</p>;
  const copy = async () => {
    const text = orderText(a.name, task);
    setCopied((await copyText(text)) ? `kopiert: ${text}` : "Kopieren nicht möglich: Text markieren und mit Strg+C übernehmen.");
  };
  return (
    <>
      <header>
        <h1>{a.name}</h1>
        <div className="lab">Claude Code · lokal · {a.model ?? "Modell nicht festgelegt"} · {a.now.length ? "arbeitet" : "bereit"}</div>
      </header>
      <p className="mn-desc">{a.description || (a.defined ? "Keine Beschreibung." : "Keine Definitionsdatei im Agents-Ordner: eingebauter oder entfernter Agent, nur aus den Transkripten bekannt.")}</p>
      {a.tools.length > 0 && <ul className="mn-tags" aria-label="Werkzeuge">{a.tools.map((t) => <li key={t}>{t}</li>)}</ul>}
      {a.hint && <p className="mn-hint" role="note"><b>Regel-Check</b>{a.hint.evidence}</p>}
      <dl className="mn-kv">
        <div><dt>Einsätze 30 T</dt><dd>{a.uses}</dd></div>
        <div><dt>Typ. Dauer</dt><dd title="Median je Einsatz (Spanne zwischen erster und letzter Nachricht)">{fmtDauer(a.medianDurationMs)}</dd></div>
        <div><dt>Tokens raus</dt><dd>{a.uses ? fmt(a.outTokens) : "–"}</dd></div>
        <div><dt>Modelle genutzt</dt><dd className="np-mods">{a.models.length ? a.models.map((m) => `${m.model} ${m.uses}×`).join(" · ") : "–"}</dd></div>
      </dl>
      <h2 className="lab">Aktuelle Aufgabe</h2>
      {a.now.length === 0 ? <p className="lab dim">Läuft gerade nicht.</p> : (
        <ul className="mn-now">{a.now.map((n) => <li key={n.id}><b>{n.description || "(ohne Auftragstext)"}</b><span className="np-ws">{n.status} · {n.model} · {shortProject(n.project)} · Aktivität vor {fmtAlter((now - n.lastTs) / 1000)}</span></li>)}</ul>
      )}
      <h2 className="lab">Laufweg</h2>
      <WayList way={localWay(a)} now={now} pal={pal} />
      <h2 className="lab">Auftrag kopieren</h2>
      <p className="lab dim mn-explain">NEXUS führt lokale Agents nicht selbst aus: der Auftrag geht als fertiger Satz in die Zwischenablage, einfügen in Claude Code.</p>
      <div className="ag-form">
        <textarea value={task} onChange={(e) => setTask(e.target.value)} rows={3} placeholder="Auftrag in einem Satz: was genau, was nicht anfassen" aria-label={`Auftrag für ${a.name}`} />
        <button className="btn" disabled={task.trim().length < 3} onClick={() => void copy()}>Auftrag kopieren</button>
      </div>
      {copied && <p className="lab ag-msg mn-copied" role="status">{copied}</p>}
    </>
  );
}

function PcDetail({ id, ov, now, pal, reload }: { id: string; ov: ReturnType<typeof usePaperclip>["ov"]; now: number; pal: Pal; reload: () => Promise<void> }) {
  const cur: PcAgent | undefined = ov?.agents?.find((a) => a.id === id);
  const [msg, setMsg] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [thread, setThread] = useState<{ id: string; ident: string } | null>(null);
  const [threadTick, setThreadTick] = useState(0);
  const issues = useMemo(() => (ov?.issues ?? []).filter((i) => i.assigneeAgentId === id), [ov, id]);
  const way = useMemo(() => pcWay(id, ov ?? null, (i) => Date.parse(i.createdAt ?? "")), [ov, id]);
  if (!cur) return <p className="lab dim">Agent nicht mehr vorhanden.</p>;
  const active = issues.filter((i) => i.status === "in_progress");

  const act = async (what: "pause" | "resume") => {
    const r = await pcPost(`/api/paperclip/agents/${cur.id}/${what}`);
    setMsg(r.ok ? (what === "resume" ? "Aktiviert." : "Pausiert.") : String(r.data.error ?? "Fehlgeschlagen."));
    void reload();
  };
  const assign = async () => {
    if (title.trim().length < 3) return;
    const r = await pcPost("/api/paperclip/issues", { title: title.trim(), description: desc.trim(), assigneeAgentId: cur.id });
    const issue = r.data.issue as { identifier?: string } | undefined;
    setMsg(r.ok ? `Aufgabe ${issue?.identifier ?? ""} angelegt${cur.status === "paused" ? ". Agent ist pausiert: erst aktivieren, dann läuft sie." : "."}` : String((r.data as { error?: string }).error ?? "Fehlgeschlagen."));
    if (r.ok) { setTitle(""); setDesc(""); }
    void reload();
  };
  const operate = async (status: string) => {
    if (!thread) return;
    if (status === "cancelled" && !confirm(`${thread.ident} abbrechen? Der Agent bearbeitet die Aufgabe dann nicht weiter.`)) return;
    const r = await pcPost(`/api/paperclip/issues/${thread.id}/operate`, { status });
    setMsg(r.ok ? "Gesendet." : String(r.data.error ?? "Fehlgeschlagen."));
    if (r.ok) setThreadTick((t) => t + 1);
    void reload();
  };

  return (
    <>
      <header>
        <h1>{cur.name}</h1>
        <div className="lab">Paperclip · {cur.title ?? cur.role} · {cur.role} · {cur.model ?? "kein Modell"} · <span className={`st s-${cur.status}`}>{STATUS_PC[cur.status] ?? cur.status}</span></div>
      </header>
      <div className="ag-actions">
        {cur.status === "paused" ? <button className="btn" onClick={() => void act("resume")}>Aktivieren</button> : <button className="btn ghost" onClick={() => void act("pause")}>Pausieren</button>}
        <span className="lab">Letzter Herzschlag {time(cur.lastHeartbeatAt)}</span>
      </div>
      {cur.fullAccess ? (
        <p className="lab dim">Vollzugriff: dieser Agent nutzt alle Werkzeuge ohne Rückfrage (Bash, Schreiben, Netz). Änderung nur im Template (orgs/default.json, fullAccess).</p>
      ) : cur.allowedTools && cur.allowedTools.length > 0 ? (
        <>
          <ul className="mn-tags" aria-label="Erlaubte Werkzeuge">{cur.allowedTools.map((t) => <li key={t}>{t}</li>)}</ul>
          <p className="lab dim">Erlaubte Werkzeuge (ohne Rückfrage); alles andere wird abgelehnt. Änderung nur im Template (orgs/default.json).</p>
        </>
      ) : null}
      {cur.usage && (
        <dl className="mn-kv">
          <div><dt>Tokens rein</dt><dd>{fmt(cur.usage.inputTokens)}</dd></div>
          <div><dt>Tokens raus</dt><dd>{fmt(cur.usage.outputTokens)}</dd></div>
          <div><dt>Läufe</dt><dd>{cur.usage.subscriptionRunCount + cur.usage.apiRunCount}</dd></div>
          <div><dt>Kosten</dt><dd>{cur.usage.apiRunCount ? `${(cur.usage.costCents / 100).toFixed(2)} €` : "Abo"}</dd></div>
        </dl>
      )}
      <h2 className="lab">Aktuelle Aufgabe</h2>
      {active.length === 0 ? <p className="lab dim">Keine Aufgabe in Arbeit.</p> : <ul className="mn-now">{active.map((i) => <li key={i.id}><b>{i.identifier} {i.title}</b></li>)}</ul>}
      <h2 className="lab">Laufweg</h2>
      <WayList way={way} now={now} pal={pal} />

      <h2 className="lab">Aufgabe zuweisen</h2>
      <div className="ag-form">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titel (mind. 3 Zeichen)" aria-label="Titel der Aufgabe" />
        <textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Beschreibung: was genau, was nicht anfassen" rows={3} aria-label="Beschreibung" />
        <button className="btn" disabled={title.trim().length < 3} onClick={() => void assign()}>Zuweisen an {cur.name}</button>
      </div>
      {msg && <p className="lab ag-msg" role="status">{msg}</p>}

      <h2 className="lab">Aufgaben dieses Agents</h2>
      {issues.length === 0 && <p className="lab dim">Keine.</p>}
      <ul className="ag-list">
        {issues.map((i) => (
          <li key={i.id}><button onClick={() => setThread({ id: i.id, ident: i.identifier })}><span className="mono">{i.identifier}</span><span>{i.title}</span><span className={`st t-${i.status}`}>{i.status}</span></button></li>
        ))}
      </ul>
      {thread && (
        <div className="ag-thread">
          <h3 className="lab">{thread.ident} · Verlauf</h3>
          <IssueThread issueId={thread.id} ident={thread.ident} compose refresh={threadTick} onMsg={setMsg} />
          <div className="ag-op">
            <div className="row">
              <button className="btn ghost" onClick={() => void operate("todo")}>Zurück an Agent</button>
              <button className="btn" onClick={() => void operate("done")}>Als erledigt markieren</button>
              <button className="btn ghost" onClick={() => void operate("cancelled")}>Abbrechen</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ApprovalsPc({ approvals, connected, reload }: { approvals: ReturnType<typeof usePaperclip>["approvals"]; connected: boolean; reload: () => Promise<void> }) {
  const [msg, setMsg] = useState<string | null>(null);
  const decide = async (id: string, what: "approve" | "reject") => {
    const r = await pcPost(`/api/paperclip/approvals/${id}/${what}`);
    setMsg(r.ok ? (what === "approve" ? "Freigegeben." : "Abgelehnt.") : String(r.data.error ?? "Fehlgeschlagen."));
    void reload();
  };
  return (
    <aside className="mn-appr" aria-label="Freigaben">
      <h2 className="lab">Freigaben · Paperclip</h2>
      {!connected && <p className="lab dim">Nicht angebunden.</p>}
      {connected && approvals.length === 0 && <p className="lab dim">Keine offenen Freigaben in Paperclip.</p>}
      {approvals.map((a) => (
        <div key={a.id} className="ag-ap">
          <span className="lab">{a.type ?? "Freigabe"} · {time(a.createdAt ?? null)}</span>
          <p>{a.title ?? a.id}</p>
          <div className="row"><button className="btn" onClick={() => void decide(a.id, "approve")}>Freigeben</button><button className="btn ghost" onClick={() => void decide(a.id, "reject")}>Ablehnen</button></div>
        </div>
      ))}
      {msg && <p className="lab ag-msg" role="status">{msg}</p>}
      {connected && approvals.length > 0 && <p className="lab dim note">Paperclip-Agents laufen mit Vollzugriff (fullAccess im Template orgs/default.json). Meldet ein Agent „blockiert“, steht der Grund im Verlauf der Aufgabe.</p>}
    </aside>
  );
}
