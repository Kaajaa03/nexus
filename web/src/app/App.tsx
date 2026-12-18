import { useCallback, useEffect, useRef, useState } from "react";
import Console from "./Console";
import Drawer from "./Drawer";

import Wissen from "./wissen/Wissen";
import Coach from "./Coach";
import Halle from "./Halle";
import Tasks from "./Tasks";
import Automationen from "./Automationen";
import Verlauf from "./Verlauf";
import Roll from "./Roll";
import ShortcutHelp from "./ShortcutHelp";
import { isHelpKey, viewForAltDigit } from "./shortcuts";
import { setPal as setPalette, usePal } from "./pal";
import type { CmdReq } from "./CommandLine";
import { useOverview, useRun } from "./data";
import type { AttentionItem } from "./types";
import type { Jump } from "./verlauf-model";
import "./np-auftragsbuch.css";

// „home“ = Fragen ans Vault (Unterseite von Wissen, #fragen); „verlauf“ ersetzt das frühere Protokoll (#verlauf, alt #protokoll).
type View = "home" | "halle" | "wissen" | "aufgaben" | "automationen" | "agents" | "coach" | "verlauf";
// Aufgaben und Agents sind ein Tab „Arbeit“ (#arbeit); alte Adressen führen dorthin.
const viewOf = (h: string): View => (h === "#fragen" || h === "#console" ? "home" : h === "#verlauf" || h === "#protokoll" ? "verlauf" : h === "#arbeit" || h === "#agents" || h === "#aufgaben" ? "aufgaben" : h === "#wissen" ? "wissen" : h === "#coach" ? "coach" : h === "#automationen" ? "automationen" : "halle");
const clock = () => new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const ACK = "nexus.ack";
const readAck = (): string[] => { try { return JSON.parse(localStorage.getItem(ACK) ?? "[]") as string[]; } catch { return []; } };

export default function App() {
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((t) => t + 1), []);
  const { run, error, start, load, discard } = useRun(bump);
  const { attentionAll, approvals, stale, today, offline, aiReady, ext, tasksAll, nSuggest } = useOverview(tick);
  const [note, setNote] = useState<{ path: string; quote?: string } | null>(null);
  const [taskFocus, setTaskFocus] = useState<string | null>(null);
  // Fenstertitel zählt fertige Agent-Läufe, die auf Prüfung warten (sichtbar auch im Hintergrund-Tab)
  const review = today?.toReview ?? 0;
  useEffect(() => { document.title = review > 0 ? `(${review}) NEXUS` : "NEXUS"; }, [review]);
  const [cmdReq, setCmdReq] = useState<CmdReq | null>(null);
  const [view, setView] = useState<View>(viewOf(location.hash));
  const [help, setHelp] = useState(false);
  const [wOpen, setWOpen] = useState<{ path: string; n: number } | null>(null);
  const go = (v0: View) => { const v = v0 === "agents" ? "aufgaben" : v0; setView(v); history.replaceState(null, "", v === "halle" ? location.pathname : v === "home" ? "#fragen" : v === "aufgaben" ? "#arbeit" : `#${v}`); };
  const nxPal = usePal();
  const [time, setTime] = useState(clock());
  const [acked, setAcked] = useState<string[]>(readAck);

  useEffect(() => { const t = setInterval(() => setTime(clock()), 10000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const h = () => setView(viewOf(location.hash));
    addEventListener("hashchange", h);
    return () => removeEventListener("hashchange", h);
  }, []);
  // Befehlszeile (Kommando-Zentrum der Halle): Strg+K öffnet sie mit Vorschlagsliste, `/` und `:` fokussieren sie von überall außer in Eingabefeldern.
  const viewRef = useRef(view); viewRef.current = view;
  const openCmd = useCallback((list: boolean, slash = false) => {
    const inHalle = viewRef.current === "halle";
    if (!inHalle) { setView("halle"); history.replaceState(null, "", location.pathname); }
    setCmdReq({ list, slash: slash || (!inHalle && !list) });
    if (inHalle) document.querySelector<HTMLInputElement>("input[data-cmdline]")?.focus(); // sofort, damit ein getipptes „/“ schon in der Zeile landet
  }, []);
  const goRef = useRef(go); goRef.current = go;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const av = viewForAltDigit(e);
      if (help) return; // das Hilfe-Overlay fängt Esc selbst ab; dahinter ruht alles
      if (av) { e.preventDefault(); goRef.current(av); } // Alt+Ziffer gilt auch in Eingabefeldern
      else if (isHelpKey(e) && !note && !t?.closest("input, textarea, select, [contenteditable=true], [contenteditable=\"\"]")) { e.preventDefault(); setHelp(true); }
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); openCmd(true); }
      else if (e.key === "Escape") { if (note) setNote(null); }
      else if ((e.key === "/" || e.key === ":") && !e.ctrlKey && !e.metaKey && !e.altKey && !note && !t?.closest("input, textarea, select, [contenteditable=true], [contenteditable=\"\"]")) {
        if (e.key === ":" || viewRef.current !== "halle") e.preventDefault(); // in der Halle schreibt die Taste das „/“ selbst in die eben fokussierte Zeile
        openCmd(false, e.key === ":");
      }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [note, help, openCmd]);



  const writeAck = (next: string[]) => { setAcked(next); try { localStorage.setItem(ACK, JSON.stringify(next)); } catch { /* ohne Speicher gilt die Quittierung nur bis zum Neuladen */ } };
  const ack = (ids: string[]) => writeAck([...new Set([...acked, ...ids])].slice(-50));
  const unack = (ids: string[]) => writeAck(acked.filter((i) => !ids.includes(i)));

  const act = (a: AttentionItem) => {
    ack([a.id]);
    const x = a.action;
    if (x.type === "run") void load(x.id);
    else if (x.type === "note") setNote({ path: x.path, quote: x.quote });
    else if (x.type === "url") window.open(x.url, "_blank", "noopener");
    else { if (x.task) setTaskFocus(x.task); go(x.view); }
  };

  // Sprung aus dem Verlauf zum Objekt
  const jump = (j: Jump) => {
    if (j.type === "task") { setTaskFocus(j.id); go("aufgaben"); }
    else if (j.type === "run") { go("home"); void load(j.id); }
    else if (j.type === "note") setNote({ path: j.path });
    else if (j.type === "view") go(j.view);
  };

  return (
    <div className={`app view-${view}`}>
      <header className="bar">
        <b className="brand">NEXUS</b><nav className="tabs" aria-label="Bereiche"><button className={view === "halle" ? "on" : ""} onClick={() => go("halle")}>Halle</button><button className={view === "aufgaben" ? "on" : ""} onClick={() => go("aufgaben")}>Arbeit</button><button className={view === "wissen" || view === "home" ? "on" : ""} onClick={() => go("wissen")}>Wissen</button><button className={view === "automationen" ? "on" : ""} onClick={() => go("automationen")}>Automationen</button><button className={view === "verlauf" ? "on" : ""} onClick={() => go("verlauf")}>Verlauf</button><button className={view === "coach" ? "on" : ""} onClick={() => go("coach")}>Coach</button></nav><span className="sp" />
        <div className="palsw" role="group" aria-label="Palette"><button aria-pressed={nxPal === "blau"} onClick={() => setPalette("blau")}>Blaupause</button><button aria-pressed={nxPal === "stahl"} onClick={() => setPalette("stahl")}>Stahl</button><button aria-pressed={nxPal === "hell"} onClick={() => setPalette("hell")}>Hell</button></div>
        <button className="kbd" onClick={() => setHelp(true)} aria-label="Tastenkürzel anzeigen" title="Tastenkürzel (?)">?</button>
        <button className="kbd" onClick={() => openCmd(true)} aria-label="Befehlszeile öffnen">STRG + K</button>
        <span className="clock">{time}</span>
        <span className="prof">Profil <b>Heim</b></span>
      </header>

      {(view === "wissen" || view === "home") && <nav className="np-sub" aria-label="Wissen">
        <button aria-current={view === "wissen" ? "page" : undefined} onClick={() => go("wissen")}>Notizen</button>
        <button aria-current={view === "home" ? "page" : undefined} onClick={() => go("home")}>Fragen ans Vault</button>
      </nav>}
      {offline && view !== "halle" && <p className="np-off" role="alert">NEXUS-Server nicht erreichbar. npm run doctor prüft die Umgebung.</p>}

      <main className="main">{view === "halle" ? <Halle ai={aiReady} onOpenNote={(p) => setNote({ path: p })} onNav={go} onOpenRun={(id) => { go("home"); void load(id); }} cmdReq={cmdReq} onCmdReqDone={() => setCmdReq(null)} attention={attentionAll} ready={!!today || offline} acked={acked} onAck={ack} onUnack={unack} onAct={act} approvals={approvals} stale={stale} ext={ext} tasks={tasksAll} nSuggest={nSuggest} onOpenTask={(id) => { setTaskFocus(id); go("aufgaben"); }} onChanged={bump} overlayOpen={!!note || help} /> : view === "coach" ? <Coach /> : view === "verlauf" ? <Verlauf tick={tick} onJump={jump} /> : view === "automationen" ? <Automationen /> : view === "aufgaben" ? <Tasks onOpenNote={(p, quote) => setNote({ path: p, quote })} focus={taskFocus} onFocused={() => setTaskFocus(null)} /> : view === "wissen" ? <Wissen openPath={wOpen} onAsk={(q, ctx) => { go("home"); void start(q, ctx); }} /> : <Console tick={tick} ai={aiReady} run={run} error={error} onSelect={(id) => void load(id)} onAsk={(q, ai) => void start(q, undefined, ai ? "claude-cli" : undefined)} onDiscard={(id) => void discard(id)}
        onOpenNote={(p) => setNote({ path: p })} onChanged={bump} />}</main>

      {view !== "halle" && <footer className="foot">
        <span className="lab">Heute</span>
        {today ? (
          <>
            <span><i><Roll value={today.notesToday} /></i> Notizen geändert</span>
            <span className="np-ab-foot" data-freigaben={approvals.length} title="Wartende Freigaben (NEXUS-Anfragen, Paperclip, Automationen, Coach-Entwürfe); dieselbe Zahl wie in der Halle"><i><Roll value={approvals.length} /></i> {approvals.length === 1 ? "Freigabe wartet" : "Freigaben warten"}{stale.length > 0 && <em> · {stale.length} veraltet</em>}</span>
            <span><i><Roll value={today.tasksOpen} /></i> Aufgaben offen{today.toReview > 0 && <em> · {today.toReview} zu prüfen</em>}</span>
            <span className="end">{today.executor}</span>
          </>
        ) : <span>lädt …</span>}
      </footer>}

      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
      {note && <Drawer path={note.path} quote={note.quote} onClose={() => setNote(null)} onOpen={(p) => setNote({ path: p })} onWissen={(p) => { setNote(null); setWOpen({ path: p, n: Date.now() }); go("wissen"); }} />}
    </div>
  );
}
