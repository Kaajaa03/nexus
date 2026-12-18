// Tab Verlauf (ersetzt „Protokoll“): Zeitleiste aller Aktionen aus dem append-only Audit-Log, nach Tag gruppiert,
// mit Filter und Sprung zum Objekt (Aufgabe, Frage, Notiz, Bereich). Nur lesend: es gibt nichts zu bearbeiten.
import { Fragment, useEffect, useMemo, useState } from "react";
import { auditApi, type AuditEntry, type AuditKind, type WeekCounts, type WeekSummary } from "../api";
import { KIND_LABEL, filterEntries, groupByDay, groupVault, jumpLabel, jumpOf, type Jump, type Range } from "./verlauf-model";
import SessionPanel from "./SessionPanel";
import "./np-verlauf.css";

const KINDS: ["alle" | AuditKind, string][] = [["alle", "Alle"], ["aufgabe", "Aufgaben"], ["lauf", "Fragen"], ["freigabe", "Freigaben"], ["automation", "Automationen"], ["verteilung", "Verteilt"], ["vault", "Vault"], ["sitzung", "Sitzungen"], ["agent", "Agenten"]];
const RANGES: [Range, string][] = [["heute", "Heute"], ["woche", "7 Tage"], ["alle", "Alle"]];
const usd = (x: number) => `≈ ${x.toFixed(2).replace(".", ",")} $`;
const MAX = 300;
const WEEK: { key: string; label: string; val: (w: WeekSummary) => string; num?: (c: WeekCounts) => number; bad?: boolean; lowerBetter?: boolean }[] = [
  { key: "done", label: "Erledigt", val: (w) => String(w.done), num: (c) => c.done },
  { key: "created", label: "Neu angelegt", val: (w) => String(w.created), num: (c) => c.created },
  { key: "runs", label: "Agent-Läufe · fertig / Fehler", val: (w) => `${w.runsOk} / ${w.runsFail}`, num: (c) => c.runsOk + c.runsFail },
  { key: "cost", label: "Kosten Läufe", val: (w) => usd(w.costUsd), num: (c) => c.costUsd, lowerBetter: true },
  { key: "overdue", label: "Überfällig offen", val: (w) => String(w.overdue), bad: true },
  { key: "notes", label: "Notizen geändert", val: (w) => String(w.notes), num: (c) => c.notes },
];
function delta(w: WeekSummary, m: (typeof WEEK)[number]): string | null {
  if (!m.num) return null;
  const d = m.num(w) - m.num(w.prev);
  const fmt = (x: number) => (m.key === "cost" ? x.toFixed(2).replace(".", ",") : String(x));
  return d === 0 ? "= Vorwoche" : `${d > 0 ? "▲" : "▼"} ${fmt(Math.abs(d))} Vorwoche`;
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

export default function Verlauf({ tick, onJump }: { tick: number; onJump: (j: Jump) => void }) {
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  const [err, setErr] = useState(false);
  const [kind, setKind] = useState<"alle" | AuditKind>("alle");
  const [range, setRange] = useState<Range>("woche");
  const [find, setFind] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [session, setSession] = useState<string | null>(null);
  const [week, setWeek] = useState<WeekSummary | null>(null);
  const [openB, setOpenB] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    const load = () => auditApi.verlauf(30).then((r) => { if (live) { setItems(r.items); setErr(false); setNow(Date.now()); } }).catch(() => { if (live) setErr(true); });
    void load();
    const loadW = () => auditApi.verlaufWeek().then((r) => { if (live) setWeek(r); }).catch(() => { /* Leiste bleibt aus */ });
    void loadW();
    const iv = setInterval(() => { void load(); void loadW(); }, 15000);
    return () => { live = false; clearInterval(iv); };
  }, [tick]);

  const shown = useMemo(() => filterEntries(items ?? [], { kind, find, range, now }), [items, kind, find, range, now]);
  const groups = useMemo(() => groupByDay(shown.slice(0, MAX), now), [shown, now]);

  const renderRow = (e: AuditEntry, key: string, sub: boolean) => {
    const j = jumpOf(e);
    return (
      <li key={key} data-kind={e.kind} data-derived={e.derived ? "" : undefined} data-sub={sub ? "" : undefined}>
        <time dateTime={new Date(e.t).toISOString()}>{hhmm(e.t)}</time>
        <span className="np-vl-k">{KIND_LABEL[e.kind]}</span>
        <span className="np-vl-w">
          <b>{e.what}</b>
          {e.detail && <small title={e.detail}>{e.detail}</small>}
        </span>
        {e.approved !== undefined && <span className={e.approved ? "np-vl-ok" : "np-vl-no"}>{e.approved ? "Freigabe erteilt" : "Freigabe nein"}</span>}
        {j ? <button className="np-vl-go" onClick={() => (j.type === "session" ? setSession(j.id) : onJump(j))}>{jumpLabel(j)} →</button> : <span />}
      </li>
    );
  };

  return (
    <div className="np-vl" data-verlauf>
      <header className="np-vl-head">
        <h1>Verlauf</h1>
        <p className="np-vl-sub">Was NEXUS, Agents und Automationen getan haben, dazu geänderte Notizen und deine Claude-Sessions.</p>
        <div className="np-vl-tools">
          <div className="np-vl-seg" role="group" aria-label="Zeitraum">
            {RANGES.map(([k, l]) => <button key={k} aria-pressed={range === k} onClick={() => setRange(k)}>{l}</button>)}
          </div>
          <div className="np-vl-seg" role="group" aria-label="Nach Art filtern">
            {KINDS.map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}
          </div>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Verlauf durchsuchen" aria-label="Verlauf durchsuchen" />
        </div>
      </header>

      {week && (
        <section className="np-vl-week" aria-label="Wochenrückblick">
          <h2>Diese Woche</h2>
          {WEEK.map((m) => (
            <div key={m.key} data-k={m.key} className={m.bad && week.overdue > 0 ? "bad" : undefined}>
              <b>{m.val(week)}</b><span>{m.label}</span>
              {delta(week, m) && <small>{delta(week, m)}</small>}
            </div>
          ))}
        </section>
      )}

      <section className="np-vl-list" aria-label="Verlauf">
        {err && !items && <p className="np-vl-none">Verlauf nicht erreichbar.</p>}
        {items && items.length === 0 && <p className="np-vl-none">Noch keine Einträge. Jede schreibende Aktion landet hier.</p>}
        {items && items.length > 0 && shown.length === 0 && <p className="np-vl-none">Nichts passt zu Zeitraum, Filter und Suche.</p>}
        {groups.map((g) => (
          <div key={g.day} className="np-vl-day">
            <h2>{g.day}<span>{g.items.length}</span></h2>
            <ol>
              {(find.trim() ? g.items.map((entry) => ({ kind: "one" as const, entry })) : groupVault(g.items)).map((row, ri) => {
                if (row.kind === "bundle") {
                  const bk = `${g.day}-${row.entries[0].t}`;
                  const isOpen = openB.has(bk);
                  return (
                    <Fragment key={bk}>
                      <li data-kind="vault" data-bundle>
                        <time dateTime={new Date(row.entries[0].t).toISOString()}>{hhmm(row.entries[0].t)}</time>
                        <span className="np-vl-k">{KIND_LABEL.vault}</span>
                        <span className="np-vl-w"><b>{row.label}</b></span>
                        <span />
                        <button className="np-vl-go" aria-expanded={isOpen} onClick={() => setOpenB((p) => { const n = new Set(p); if (n.has(bk)) n.delete(bk); else n.add(bk); return n; })}>{isOpen ? "weniger" : "alle zeigen"}</button>
                      </li>
                      {isOpen && row.entries.map((e, i) => renderRow(e, `${bk}-${i}`, true))}
                    </Fragment>
                  );
                }
                return renderRow(row.entry, `${row.entry.t}-${ri}`, false);
              })}
            </ol>
          </div>
        ))}
        {shown.length > MAX && <p className="np-vl-none">Die neuesten {MAX} von {shown.length} Einträgen. Filter oder Suche eingrenzen.</p>}
      </section>
      {session && <SessionPanel id={session} onClose={() => setSession(null)} />}
    </div>
  );
}
