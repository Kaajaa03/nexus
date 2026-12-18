import { useEffect, useMemo, useRef, useState } from "react";
import { render, wikiTarget } from "../markdown";
import { api, runsApi, type RunRow } from "../api";
import type { Run } from "./types";
import ApprovalList, { StaleGroup } from "./ApprovalList";
import { collectApprovals, isStale, splitApprovals } from "./approvals";

interface Props {
  tick: number;
  run: Run | null;
  error: string | null;
  ai: boolean;
  onSelect: (id: string) => void;
  onAsk: (q: string, ai: boolean) => void;
  onDiscard: (id: string) => void;
  onOpenNote: (p: string) => void;
  /** Lage neu laden, wenn eine Freigabe entschieden wurde */
  onChanged: () => void;
}

type Filter = "alle" | "offen" | "fehler" | "fertig";
const FILTERS: [Filter, string][] = [["alle", "Alle"], ["offen", "Offen"], ["fehler", "Fehler"], ["fertig", "Fertig"]];
const LABEL: Record<Run["status"], string> = { running: "Läuft", waiting: "Wartet auf Freigabe", done: "Fertig", failed: "Fehlgeschlagen", cancelled: "Abgebrochen" };
const MAX_ROWS = 200;

const matchFilter = (s: Run["status"], f: Filter) => f === "alle" || (f === "offen" ? s === "running" || s === "waiting" : f === "fehler" ? s === "failed" : s === "done");
const stamp = (ms: number) => new Date(ms).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Rot nur für frische Freigabe und Fehler; ein veralteter wartender Lauf (> 24 h, approvals.ts) ist gedämpft. */
const red = (s: Run["status"], old: boolean) => ((s === "waiting" && !old) || s === "failed" ? " np-pk-red" : "");

/** Wissen · Fragen ans Vault (ehem. Protokoll): Eingabe oben, links alle Läufe (Frage, Zeit, Status, Quellen), rechts die gewählte Antwort mit Quellen [n]. Ohne Quelle keine Antwort. */
export default function Console({ tick, run, error, ai, onSelect, onAsk, onDiscard, onOpenNote, onChanged }: Props) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<RunRow[] | null>(null);
  const [listErr, setListErr] = useState(false);
  const [filter, setFilter] = useState<Filter>("alle");
  const [find, setFind] = useState("");
  const [gone, setGone] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [useAi, setUseAi] = useState(() => localStorage.getItem("nexus.ai") === "1");
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => { setMsg(null); }, [run?.id]);
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(iv); }, []);
  // NEX-13: Nach der Antwort steht die Eingabe sofort wieder fokussiert bereit.
  useEffect(() => { if (run && run.status !== "running") input.current?.focus(); }, [run?.id, run?.status]);
  useEffect(() => {
    let live = true;
    const load = () => runsApi.list().then((r) => { if (live) { setRows(r); setListErr(false); } }).catch(() => { if (live) setListErr(true); });
    void load();
    const iv = setInterval(() => void load(), 10000);
    return () => { live = false; clearInterval(iv); };
  }, [tick, run?.id, run?.status]);

  const html = useMemo(() => (run?.result ? render(run.result.replace(/<!--[\s\S]*?-->/g, "")) : ""), [run?.result]);
  const running = run?.status === "running";
  const step = run?.steps.find((s) => s.status === "active");
  const shown = useMemo(() => {
    const t = find.trim().toLowerCase();
    return (rows ?? []).filter((r) => matchFilter(r.status, filter) && (!t || r.request.toLowerCase().includes(t)));
  }, [rows, filter, find]);

  // Freigaben der Läufe über den gemeinsamen Baustein: der gewählte Lauf (frisch) im Detail, alle veralteten unter der Liste
  const stale = useMemo(() => splitApprovals(collectApprovals({ runs: (rows ?? []).filter((r) => !gone.includes(`w-${r.id}`)) }), now).stale, [rows, gone, now]);
  const mine = useMemo(() => (run?.status === "waiting" ? collectApprovals({ runs: [run] }) : []), [run]);
  const mineStale = mine.length > 0 && isStale(mine[0], now);
  const changed = () => { if (run) onSelect(run.id); onChanged(); };

  const submit = () => {
    if (running) return;
    const t = q.trim();
    if (t.length >= 3) { onAsk(t, ai && useAi); setQ(""); }
  };
  const clickAnswer = (e: React.MouseEvent) => {
    const h = (e.target as HTMLElement).closest("a")?.getAttribute("href") ?? "";
    if (!h.startsWith("#wl:")) return;
    e.preventDefault();
    api.resolve(wikiTarget(h)).then((r) => onOpenNote(r.path)).catch(() => {});
  };
  const cancel = (id: string) => { runsApi.cancel(id).then(() => onSelect(id)).catch((e: Error) => setMsg(e.message)); };

  return (
    <div className="np-pk" data-protokoll>
      <div className="np-pk-in">
        <div className="np-pk-prompt">
          <span aria-hidden>&gt;</span>
          <input ref={input} value={q} placeholder="Frage an dein Vault" aria-label="Frage an dein Vault" disabled={running}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") submit(); }} autoComplete="off" autoFocus />
        </div>
        <div className="np-pk-sub">
          {ai && !running ? (
            <label className="np-pk-ai"><input type="checkbox" checked={useAi} onChange={(e) => { setUseAi(e.target.checked); localStorage.setItem("nexus.ai", e.target.checked ? "1" : "0"); }} />
              <span>Mit KI zusammenfassen</span><small>sendet Auszüge der gefundenen Notizen an Claude · Antwort nur mit gültigen Quellen</small></label>
          ) : <span className="np-pk-hint">Jede Antwort kommt mit Quellen, ohne Quelle gibt es keine Antwort. Befehle (/ @ # &gt;) und Aktenvermerke: Befehlszeile der Halle (Strg+K).</span>}
        </div>
        {error && <p className="np-pk-bad" role="alert">{error}</p>}
      </div>

      <div className="np-pk-body">
        <aside className="np-pk-list" aria-label="Läufe">
          <div className="np-pk-tools">
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Fragen durchsuchen" aria-label="Läufe durchsuchen" />
            <div className="np-pk-fl" role="group" aria-label="Status filtern">
              {FILTERS.map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
            </div>
          </div>
          {listErr && !rows && <p className="np-pk-none">Läufe nicht erreichbar.</p>}
          {rows && rows.length === 0 && <p className="np-pk-none">Noch keine Anfragen. Stelle oben die erste Frage.</p>}
          {rows && rows.length > 0 && shown.length === 0 && <p className="np-pk-none">Kein Lauf passt zu Suche und Filter.</p>}
          <ul>
            {shown.slice(0, MAX_ROWS).map((r) => (
              <li key={r.id}>
                <button className={`np-pk-row${run?.id === r.id ? " on" : ""}`} aria-current={run?.id === r.id} onClick={() => onSelect(r.id)}>
                  <span className="np-pk-q" title={r.request}>{r.request}</span>
                  <span className="np-pk-m">
                    <span>{stamp(r.created)}</span>
                    <span className={`np-pk-st${red(r.status, r.status === "waiting" && isStale({ createdAt: r.created }, now))}`}>{LABEL[r.status]}</span>
                    {r.status === "waiting" && isStale({ createdAt: r.created }, now) && <span className="np-pk-old" title="Freigabe wartet seit mehr als 24 h">veraltet</span>}
                    <span>{r.sourceCount === 1 ? "1 Quelle" : `${r.sourceCount} Quellen`}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {shown.length > MAX_ROWS && <p className="np-pk-none">Die ersten {MAX_ROWS} von {shown.length} Läufen. Suche eingrenzen.</p>}
          <StaleGroup items={stale} nowMs={now} onDone={(id) => setGone((g) => [...g, id])} onChanged={changed} />
        </aside>

        <section className="np-pk-det" aria-label="Antwort">
          {!run ? <p className="np-pk-none">Lauf links wählen oder oben eine Frage stellen.</p> : (
            <>
              <div className="np-pk-stl">
                <span className={`np-pk-st${red(run.status, mineStale)}`}>{running ? `Läuft · ${step?.label ?? "…"}` : LABEL[run.status]}</span>
                {mineStale && <span className="np-pk-old">veraltet</span>}
                <span>{stamp(run.created)}</span>
                {run.executor === "claude-cli" && <span className="np-pk-ki">KI</span>}
                {run.verification && <span>{run.verification.verified} Zitate geprüft{run.verification.failed ? `, ${run.verification.failed} nicht belegt` : ""}</span>}
              </div>
              <h1 className="np-pk-ask">{run.request}</h1>
              <div className="np-pk-act">
                {running ? <button className="btn ghost" onClick={() => cancel(run.id)}>Abbrechen</button> : (
                  <>
                    <button className="btn ghost" onClick={() => onAsk(run.request, run.executor === "claude-cli")}>Erneut fragen</button>
                    <button className="btn ghost" onClick={() => { if (run.status !== "waiting" || confirm("Anfrage und ihre offenen Vorschläge verwerfen?")) onDiscard(run.id); }}>Verwerfen</button>
                  </>
                )}
                {msg && <span className="np-pk-bad" role="alert">{msg}</span>}
              </div>
              {run.error && <p className="np-pk-bad">{run.error}</p>}
              <div className="np-pk-scroll">
                {run.steps.length > 0 && <ol className="np-pk-steps" aria-label="Schritte">{run.steps.map((s) => <li key={s.id} className={s.status}>{s.label}</li>)}</ol>}
                <div className="prose np-pk-text" onClick={clickAnswer} dangerouslySetInnerHTML={{ __html: html }} />
                <div className="np-pk-src">
                  <h2>Quellen</h2>
                  {(run.sources ?? []).length > 0 && (
                    <ul>{(run.sources ?? []).map((s, i) => (
                      <li key={s.path}><button onClick={() => onOpenNote(s.path)} title={s.title}><i>[{i + 1}]</i><span>{s.path}</span></button></li>
                    ))}</ul>
                  )}
                  {!running && !(run.sources ?? []).length && <p className="np-pk-bad">Keine Quelle gefunden. Ohne Quelle gibt es keine Antwort.</p>}
                </div>

                {mine.length > 0 && !mineStale && (
                  <div className="np-pk-fg">
                    <h2>Freigabe</h2>
                    <ApprovalList approvals={mine} nowMs={now} sources={["run"]} onChanged={changed} />
                  </div>
                )}
                {mineStale && <p className="np-pk-none">Diese Freigabe ist veraltet (älter als 24 h). Entscheiden unter „Veraltet“ unter der Liste links.</p>}
              </div>
            </>
          )}
        </section>
      </div>

    </div>
  );
}
