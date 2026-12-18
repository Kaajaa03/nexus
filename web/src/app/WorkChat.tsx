// Tab Arbeit: lokale Aufgabe als Chat-Panel. Verlauf live (Polling), Eingabe je nach Zustand (senden / fortsetzen / starten / vormerken).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { folderName } from "./auftragsbuch";
import { composerHint, paragraphs, statsLine, workApi, isGone, type ChatEvent, type WorkOptions } from "./work";
import WorkBox from "./WorkBox";
import ReviewPanel from "./ReviewPanel";
import type { Task } from "./types";

type Msg = { ok: boolean; text: string } | null;
const STATE: Record<string, string> = { wartet: "wartet", "läuft": "läuft", fertig: "fertig · prüfen", fehler: "Fehler", abgebrochen: "abgebrochen" };
const clock = (ts: number) => new Date(ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

interface Row { ev: ChatEvent; excerpts: ChatEvent[] }
/** Werkzeugergebnisse (Rolle tool ohne Namen) hängen an der Werkzeugzeile davor. */
function toRows(items: ChatEvent[]): Row[] {
  const rows: Row[] = [];
  for (const ev of items) {
    const last = rows[rows.length - 1];
    if (ev.role === "tool" && !ev.tool && last?.ev.role === "tool") last.excerpts.push(ev);
    else rows.push({ ev: ev.role === "tool" && !ev.tool ? { ...ev, tool: "Ergebnis" } : ev, excerpts: ev.role === "tool" && !ev.tool ? [ev] : [] });
  }
  return rows;
}

export default function WorkChat({ task, opts, now, onChanged, onClose, children }: {
  task: Task; opts: WorkOptions | null; now: number; onChanged: (m: Msg) => void; onClose: () => void; children?: ReactNode;
}) {
  const w = task.work ?? null;
  const active = w?.state === "läuft" || w?.state === "wartet";
  const [items, setItems] = useState<ChatEvent[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const nextRef = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const kick = useRef<() => void>(() => {});
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    let live = true; let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (isGone(task.id)) return;
      const p = await workApi.chat(task.id, nextRef.current);
      if (!live) return;
      if (p?.gone) return; // Aufgabe gelöscht: Polling beenden
      if (p && p.items.length) { nextRef.current = p.next; setItems((x) => [...x, ...p.items]); }
      t = setTimeout(() => void tick(), activeRef.current ? 1500 : 5000);
    };
    kick.current = () => { if (t) clearTimeout(t); void tick(); };
    void tick();
    return () => { live = false; if (t) clearTimeout(t); };
  }, [task.id]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);

  const onScroll = () => { const el = logRef.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; };
  useLayoutEffect(() => { const el = logRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [items]);

  const rows = useMemo(() => toRows(items), [items]);
  const lastResult = useMemo(() => { for (let i = items.length - 1; i >= 0; i--) if (items[i].role === "result") return items[i].n; return -1; }, [items]);
  const toggle = useCallback((n: number) => setOpen((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; }), []);

  const finished = task.status === "erledigt";
  const send = async () => {
    const t = text.trim();
    if (!t || busy || finished) return;
    setBusy(true); setErr(null);
    try {
      const r = await workApi.message(task.id, t, sure);
      if (r.ok) { setText(""); setSure(false); stick.current = true; kick.current(); onChanged(null); }
      else if (r.dirty) { setSure(true); setErr("Der Ordner hat offene Änderungen. Der Agent ändert direkt darin. „Trotzdem senden“ startet den Lauf."); }
      else setErr(r.error);
    } finally { setBusy(false); }
  };

  const meta = w ? `${w.agent ?? "Claude"} · ${folderName(w.cwd)} · ${STATE[w.state] ?? w.state}` : "noch kein Lauf";
  return (
    <div className="np-ab-d np-wc" data-kind="task" data-state={w?.state ?? "neu"}>
      <div className="np-wc-head">
        <div>
          <span className="np-ab-cap">{`lokale Aufgabe · ${task.status}`}</span>
          <h2>{task.title}</h2>
          <p className={`np-wc-meta${active ? " on" : ""}${w?.state === "fehler" ? " bad" : ""}`} title={w?.cwd}>{meta}{w?.state === "wartet" && w.queuePos ? ` (Platz ${w.queuePos})` : ""}</p>
        </div>
        <button className="np-x" onClick={onClose} aria-label="Detail schließen">×</button>
      </div>

      <WorkBox task={task} opts={opts} now={now} onChanged={(m) => { kick.current(); onChanged(m); }} compact />

      <ReviewPanel task={task} opts={opts} onSent={() => { stick.current = true; kick.current(); onChanged(null); }} />

      <div className="np-wc-log" ref={logRef} onScroll={onScroll} role="log" aria-label="Verlauf der Aufgabe" aria-live="off">
        {rows.length === 0 && <p className="np-ab-dim">Noch kein Verlauf. Eine Nachricht unten startet den Lauf.</p>}
        {rows.map(({ ev, excerpts }) => {
          if (ev.role === "user") return <div key={ev.n} className="np-wc-user" title={clock(ev.ts)}><p>{ev.text}</p></div>;
          if (ev.role === "agent") return <div key={ev.n} className="np-wc-agent" title={clock(ev.ts)}>{paragraphs(ev.text).map((p, i) => <p key={i}>{p}</p>)}</div>;
          if (ev.role === "system") return <p key={ev.n} className={`np-wc-sys${ev.isError ? " bad" : ""}`}>{clock(ev.ts)} · {ev.text}</p>;
          if (ev.role === "result") {
            const last = ev.n === lastResult;
            return (
              <div key={ev.n} className={`np-wc-result${ev.isError ? " bad" : ""}`}>
                <span className="np-ab-cap">{ev.isError ? "Ergebnis · Fehler" : "Ergebnis"}{last && w?.stats ? ` · ${statsLine(w.stats)}` : ""}</span>
                <pre className={last ? "np-wk-res" : "np-wc-res"}>{ev.text.trim() || "(kein Ergebnistext)"}</pre>
              </div>
            );
          }
          const ex = excerpts.map((x) => x.text).filter(Boolean).join("\n");
          const isOpen = open.has(ev.n);
          const head = <><b>{ev.tool}</b><span>{ev.target ?? ""}</span></>;
          return ex ? (
            <div key={ev.n} className="np-wc-tool">
              <button aria-expanded={isOpen} onClick={() => toggle(ev.n)}>{head}<em>{isOpen ? "−" : "+"}</em></button>
              {isOpen && <pre className={excerpts.some((x) => x.isError) ? "bad" : undefined}>{ex}</pre>}
            </div>
          ) : <div key={ev.n} className="np-wc-tool"><div className="np-wc-tl">{head}</div></div>;
        })}
      </div>

      <div className="np-wc-comp">
        {err && <p className="np-cerr" role="alert">{err}</p>}
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Nachricht an den Agent" maxLength={4000} disabled={finished}
          placeholder={finished ? "Aufgabe ist erledigt" : composerHint(w?.state)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
        <div className="np-ab-acts">
          <button className={`btn${sure ? " sure" : ""}`} disabled={busy || !text.trim() || finished} onClick={() => void send()}>{busy ? "sendet …" : sure ? "Trotzdem senden" : "Senden"}</button>
          <span className="np-ab-dim">Enter sendet, Shift+Enter neue Zeile</span>
        </div>
      </div>

      <details className="np-wc-notes" open>
        <summary>Notizen &amp; Nachweis</summary>
        {children}
      </details>
    </div>
  );
}
