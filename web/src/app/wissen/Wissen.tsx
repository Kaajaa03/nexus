import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, base, wissenApi, type GraphView, type Hit, type Note, type TreeNode, type WissenSettings } from "../../api";
import GraphPane from "./GraphPane";
import NotePane from "./NotePane";
import Zuletzt from "./Zuletzt";
import Uebersicht from "./Uebersicht";

const KEY = "nexus.wissen";
const SPLIT_KEY = "nexus.wissen.split";
const GRAPH = "::graph";
const GRIP_MIN = 20;
const GRIP_MAX = 80; // Prozent, auf die eine Hälfte schrumpfen darf
interface Saved { tabs: string[]; active: string | null; open: string[] }
const read = (): Saved => { try { return { tabs: [], active: null, open: [], ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Saved>) }; } catch { return { tabs: [], active: null, open: [] }; } };
const splitPct = (key: string): number => { const v = Number(localStorage.getItem(key)); return v >= GRIP_MIN && v <= GRIP_MAX ? v : 50; };
const label = (p: string) => (p === GRAPH ? "Graph" : base(p));

/** Wissen-Arbeitsbereich: Dateibaum + Suche links, Tabs (Notizen, Graph) in der Mitte, Inspektor rechts. Obsidian bleibt die Quelle der Wahrheit. */
export default function Wissen({ openPath, onAsk }: { openPath: { path: string; n: number } | null; onAsk: (q: string, ctx: string) => void }) {
  const [saved, setSaved] = useState<Saved>(read);
  const [tree, setTree] = useState<TreeNode[] | null>(null);
  const [writable, setWritable] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [meta, setMeta] = useState<Note | null>(null);
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState("");
  const [settings, setSettings] = useState<WissenSettings | null>(null); // NEX-49: Ordnerfarben, Ansichten
  const [menu, setMenu] = useState<{ folder: string; x: number; y: number } | null>(null);
  // NEX-48: Split-View — die zweite Notiz als eigene Hälfte neben/unter der aktiven
  const [split, setSplit] = useState<string | null>(null);
  const [splitPctState, setSplitPctState] = useState(() => splitPct(SPLIT_KEY));
  const [dragging, setDragging] = useState(false);
  const splitRef = useRef<string | null>(null);
  const dragRef = useRef<{ horiz: boolean; start: number; from: number; size: number } | null>(null);
  const setSplitState = useCallback((p: string | null) => { splitRef.current = p; setSplit(p); }, []);

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)); }, [saved]);
  useEffect(() => {
    api.tree().then(setTree).catch(() => setTree([]));
    api.health().then((h) => setWritable(h.vault.writable)).catch(() => {});
    wissenApi.settings().then(setSettings).catch(() => {});
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    let live = true;
    const t = setTimeout(() => api.search(q).then((h) => live && setHits(h.slice(0, 40))).catch(() => live && setHits([])), 150);
    return () => { live = false; clearTimeout(t); };
  }, [q]);

  const open = useCallback((p: string) => setSaved((s) => ({ ...s, tabs: s.tabs.includes(p) ? s.tabs : [...s.tabs, p], active: p })), []);
  useEffect(() => { if (openPath) open(openPath.path); }, [openPath, open]);
  const close = (p: string) => {
    if (dirty.has(p) && !confirm(`„${label(p)}“ hat ungespeicherte Änderungen. Trotzdem schließen?`)) return;
    // Erst nach beständigem Schließen weg: sonst würde ein abgebrochener Schließen den Split
    // loslösen, die NotePane neu mounten und den ungespeicherten Entwurf still werfen.
    if (splitRef.current === p) setSplitState(null);
    setSaved((s) => { const tabs = s.tabs.filter((t) => t !== p); return { ...s, tabs, active: s.active === p ? tabs[tabs.length - 1] ?? null : s.active }; });
    setDirty((d) => { const n = new Set(d); n.delete(p); return n; });
  };
  // NEX-48: zweite Notiz als geteilte Ansicht öffnen (Kontextmenü in Baum/Suche)
  const openSplit = (p: string) => {
    if (p === GRAPH) return;
    if (curNote === p || splitRef.current === p) { open(p); return; }
    setSplitState(p);
  };
  const closeSplit = useCallback(() => {
    if (!splitRef.current) return;
    if (dirty.has(splitRef.current) && !confirm(`„${label(splitRef.current)}“ hat ungespeicherte Änderungen. Zweite Hälfte trotzdem schließen?`)) return;
    setSplitState(null);
    setSplitPctState(50);
  }, [dirty]);
  useEffect(() => { if (!split) return; localStorage.setItem(SPLIT_KEY, String(splitPctState)); }, [split, splitPctState]);
  // NEX-48: Resize-Griff zwischen den Hälften (horizontal breit, vertikal schmal)
  const startDrag = (e: React.PointerEvent) => {
    const splitEl = e.currentTarget.closest(".wk-split");
    if (!splitEl) return;
    const horiz = matchMedia("(max-width: 1100px)").matches;
    dragRef.current = { horiz, start: horiz ? e.clientX : e.clientY, from: splitPctState, size: horiz ? splitEl.clientWidth : splitEl.clientHeight };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || !d.size) return;
    let pct = (d.from + ((d.horiz ? e.clientX : e.clientY) - d.start) / d.size) * 100;
    if (!d.horiz) pct = 100 - pct; // vertikal: Griff nach oben vergrößert die obere Hälfte
    setSplitPctState(Math.round(Math.min(GRIP_MAX, Math.max(GRIP_MIN, pct))));
  };
  const endDrag = () => { dragRef.current = null; setDragging(false); };
  const onDirty = useCallback((p: string, d: boolean) => setDirty((s) => { if (s.has(p) === d) return s; const n = new Set(s); if (d) n.add(p); else n.delete(p); return n; }), []);
  const onLoaded = useCallback((n: Note) => setMeta(n), []);

  // NEX-49: Ordnerfarben — Rechtsklick auf einen Ordner öffnet die Palette, Graph und Baum färben sich danach.
  const hexOf = useCallback((folder: string) => {
    const key = settings?.folders[folder];
    return key ? settings?.palette.find((p) => p.key === key)?.hex ?? null : null;
  }, [settings]);
  const onFolderMenu = (e: React.MouseEvent, folder: string) => { e.preventDefault(); setMenu({ folder, x: e.clientX, y: e.clientY }); };
  const pickColor = (color: string | null) => {
    if (!menu) return;
    setMenu(null);
    wissenApi.setFolderColor(menu.folder, color).then(setSettings).catch(() => {});
  };
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    addEventListener("click", close); addEventListener("keydown", esc);
    return () => { removeEventListener("click", close); removeEventListener("keydown", esc); };
  }, [menu]);
  const folderHex = useMemo(() => {
    if (!settings) return {} as Record<string, string>;
    return Object.fromEntries(Object.entries(settings.folders).map(([f, k]) => [f, settings.palette.find((p) => p.key === k)?.hex ?? ""]));
  }, [settings]);
  const onViews = useCallback((views: GraphView[]) => setSettings((s) => (s ? { ...s, views } : s)), []);

  const cur = saved.active;
  const curNote = cur && cur !== GRAPH ? cur : null;
  const toggle = (p: string) => setSaved((s) => ({ ...s, open: s.open.includes(p) ? s.open.filter((x) => x !== p) : [...s.open, p] }));

  const tn = (n: TreeNode, depth: number): React.ReactNode => {
    if (n.type === "file") return n.name.endsWith(".md") ? (
      <li key={n.path}><button className={`wt-f${cur === n.path ? " cur" : ""}${split === n.path ? " sp" : ""}`} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => open(n.path)} onContextMenu={(e) => { e.preventDefault(); openSplit(n.path); }} title={split === n.path ? "In der zweiten Hälfte (Split) — Rechtsklick öffnet hier" : "Klick öffnet den Tab · Rechtsklick: in zweiter Hälfte (Split)"}>{n.name.replace(/\.md$/, "")}</button></li>
    ) : null;
    const isOpen = saved.open.includes(n.path);
    return (
      <li key={n.path}>
        <button className="wt-d" style={{ paddingLeft: 10 + depth * 14 }} onClick={() => toggle(n.path)} onContextMenu={(e) => onFolderMenu(e, n.path)} aria-expanded={isOpen} title={`${n.name} (Rechtsklick: Farbe)`}>
          <i>{isOpen ? "▾" : "▸"}</i>{hexOf(n.path) && <u className="fdot" style={{ background: hexOf(n.path)! }} />}{n.name}
        </button>
        {isOpen && <ul>{(n.children ?? []).map((c) => tn(c, depth + 1))}</ul>}
      </li>
    );
  };

  const kv = useMemo(() => Object.entries(meta?.props ?? {}).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)] as const), [meta]);

  return (
    <div className="wk">
      <nav className="wk-left" aria-label="Dateien">
        <input className="wk-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen …" aria-label="Notizen suchen" />
        {q.trim().length >= 2 ? (
          <ul className="wk-hits">
            {hits.length === 0 && <li className="lab dim wn-pad">Nichts gefunden.</li>}
            {hits.map((h) => <li key={h.path}><button onClick={() => open(h.path)} onContextMenu={(e) => { e.preventDefault(); openSplit(h.path); }}><b>{h.title}</b><span className="mono">{h.path}</span><small>{h.snippet}</small></button></li>)}
          </ul>
        ) : (
          <ul className="wt">{!tree ? <li className="lab wn-pad">Lädt …</li> : tree.map((n) => tn(n, 0))}</ul>
        )}
      </nav>

      <section className="wk-mid">
        <div className="wk-tabs" role="tablist">
          {saved.tabs.map((p) => (
            <div key={p} className={`wk-tab${cur === p ? " on" : ""}${split === p ? " sp" : ""}${cur === p ? " act" : ""}`} role="tab" aria-selected={cur === p} title={split === p ? "In zweiter Hälfte (Split) geöffnet" : undefined}>
              <button onClick={() => setSaved((s) => ({ ...s, active: p }))}>{label(p)}{dirty.has(p) ? " ●" : ""}</button>
              <button className="x" onClick={() => close(p)} aria-label={`${label(p)} schließen`}>×</button>
            </div>
          ))}
          <button className="wk-add" onClick={() => open(GRAPH)} title="Graph öffnen">+ Graph</button>
          {split && (
            <span className="wk-splitbar" role="group" aria-label="Geteilte Ansicht (Split)">
              <button onClick={() => setSplitState(split)}>{label(split)}{dirty.has(split) ? " ●" : ""}</button>
              <button className="x" onClick={closeSplit} aria-label="Zweite Hälfte schließen">×</button>
            </span>
          )}
        </div>
        {curNote && split && split !== curNote && (
          // Die erste Hälfte bekommt den Griff-Anteil als Prozent — `fr` würde sich auf das
          // verbundene Minimum beziehen (25.2.2.2), und mit dem unbeschnittenen CodeMirror
          // schrumpfte die zweite Spalte auf ~16–26 px statt 50 %. Prozent bleibt 1:1
          // proportional (NEX-48, fix 2026-12-04).
          <div className="wk-split" style={{ gridTemplateColumns: matchMedia("(max-width: 1100px)").matches ? undefined : `${splitPctState}% 6px minmax(0, 1fr)`, gridTemplateRows: matchMedia("(max-width: 1100px)").matches ? `minmax(0, ${splitPctState}fr) 6px minmax(0, 1fr)` : undefined }}>
            <div className="wk-half"><NotePane key={`a:${curNote}`} path={curNote} writable={writable} onOpen={open} onLoaded={onLoaded} onDirty={onDirty} /></div>
            <div
              className={`wk-grip${dragging ? " drag" : ""}`}
              role="separator"
              aria-orientation={matchMedia("(max-width: 1100px)").matches ? "horizontal" : "vertical"}
              aria-label="Hälften neu einteilen"
              aria-valuenow={splitPctState}
              tabIndex={0}
              onPointerDown={startDrag}
              onPointerMove={onDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={(e) => {
                const d = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -2 : e.key === "ArrowRight" || e.key === "ArrowDown" ? 2 : 0;
                if (d) { e.preventDefault(); setSplitPctState((p) => Math.round(Math.min(GRIP_MAX, Math.max(GRIP_MIN, p + d)))); }
              }}
            />
            <div className="wk-half"><NotePane key={`b:${split}`} path={split} writable={writable} onOpen={open} onLoaded={onLoaded} onDirty={onDirty} /></div>
          </div>
        )}
        {/* NEX-48 hat nur die Split-Hälfte ergänzt — die einfache Ansicht (eine Notiz, kein Split)
            renderte danach nichts mehr. Einzeltab hier wieder aufnehmen (NEX-79/80). */}
        {curNote && (!split || split === curNote) && (
          <div className="wk-pane">
            <NotePane key={`s:${curNote}`} path={curNote} writable={writable} onOpen={open} onLoaded={onLoaded} onDirty={onDirty} onSplit={openSplit} />
          </div>
        )}
        {!curNote && (
          <div className="wk-pane">
            {!cur && <div className="wk-empty"><Zuletzt onOpen={open} /></div>}
            {cur === GRAPH && <GraphPane current={meta?.path ?? null} onOpen={open} folderHex={folderHex} views={settings?.views ?? []} onViews={onViews} />}
          </div>
        )}
      </section>

      <aside className="wk-right" aria-label="Inspektor">
        {curNote && meta && meta.path === curNote ? (
          <>
            <h2 className="lab">Eigenschaften</h2>
            {kv.length === 0 ? <p className="lab dim">Keine.</p> : <dl className="wk-kv">{kv.map(([k, v]) => <div key={k}><dt className="lab">{k}</dt><dd>{v}</dd></div>)}</dl>}
            {meta.tags.length > 0 && <><h2 className="lab">Tags</h2><div className="wk-tags">{meta.tags.map((t) => <button key={t} onClick={() => setQ(`#${t}`)}>#{t}</button>)}</div></>}
            <h2 className="lab">Backlinks · {meta.backlinks.length}</h2>
            <ul className="wk-links">{meta.backlinks.map((b) => <li key={b}><button onClick={() => open(b)}>{base(b)}</button></li>)}</ul>
            <h2 className="lab">Links · {meta.outgoing.length}</h2>
            <ul className="wk-links">{meta.outgoing.map((o, i) => <li key={`${o.target}${i}`}>{o.resolved ? <button onClick={() => open(o.resolved!)}>{o.target}</button> : <span className="un" title="Notiz existiert nicht">{o.target}</span>}</li>)}</ul>
            <h2 className="lab">Frage an diese Notiz</h2>
            <form className="wk-ask" onSubmit={(e) => { e.preventDefault(); if (ask.trim().length >= 3) { onAsk(ask.trim(), curNote); setAsk(""); } }}>
              <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Was steht hier zu …?" aria-label="Frage an diese Notiz" />
              <button className="btn" disabled={ask.trim().length < 3}>Fragen</button>
            </form>
          </>
        ) : !curNote ? <Uebersicht onOpen={open} /> : <div className="np-empty"><b>Lädt …</b></div>}
      </aside>

      {menu && (
        <div className="wk-menu" role="menu" aria-label={`Farbe für ${menu.folder}`} style={{ left: Math.min(menu.x, innerWidth - 180), top: Math.min(menu.y, innerHeight - 140) }}>
          <span className="lab">{menu.folder.split("/").pop()}</span>
          <div className="wk-menu-farben">
            {(settings?.palette ?? []).map((f) => (
              <button key={f.key} style={{ background: f.hex }} title={f.name} aria-label={f.name} onClick={() => pickColor(f.key)} />
            ))}
          </div>
          <button className="wk-menu-clear" onClick={() => pickColor(null)}>Entfärben</button>
        </div>
      )}
    </div>
  );
}
