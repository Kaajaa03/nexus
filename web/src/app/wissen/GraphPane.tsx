import { useEffect, useMemo, useRef, useState } from "react";
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import Sigma from "sigma";
import { api, wissenApi, type GraphData, type GraphView } from "../../api";
import { colors, usePal } from "../pal";

/** Graph aus den echten Vault-Links. Global oder lokal (Nachbarn der aktuellen Notiz), Klick öffnet die Notiz.
 *  NEX-49: Ordner färben die Knoten, Filter (Text, Tag, Ordner) lassen sich als benannte Ansicht speichern und wieder aufrufen. */
export default function GraphPane({ current, onOpen, folderHex, views, onViews }:
  { current: string | null; onOpen: (p: string) => void; folderHex: Record<string, string>; views: GraphView[]; onViews: (v: GraphView[]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [g, setG] = useState<GraphData | null>(null);
  const [mode, setMode] = useState<"global" | "lokal">(current ? "lokal" : "global");
  const [q, setQ] = useState("");
  const [tag, setTag] = useState(""); // "" = alle Tags
  const [folder, setFolder] = useState(""); // "" = alle Ordner
  const [vname, setVname] = useState("");
  const [err, setErr] = useState(false);
  const pal = usePal();
  const open = useRef(onOpen);
  open.current = onOpen;

  useEffect(() => { api.graph().then(setG).catch(() => setErr(true)); }, []);

  const tags = useMemo(() => [...new Set((g?.nodes ?? []).flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b)), [g]);
  const folders = useMemo(() => [...new Set((g?.nodes ?? []).map((n) => n.folder))].sort((a, b) => a.localeCompare(b)), [g]);
  // Legende: gefärbte Ordner, die im aktuellen Graph überhaupt vorkommen
  const legend = useMemo(() => Object.entries(folderHex).filter(([f, hex]) => hex && folders.includes(f)), [folderHex, folders]);

  useEffect(() => {
    if (!g || !box.current) return;
    const near = new Set<string>();
    if (mode === "lokal" && current) {
      near.add(current);
      for (const e of g.edges) { if (e.source === current) near.add(e.target); if (e.target === current) near.add(e.source); }
    }
    const gr = new Graph({ type: "undirected", multi: false });
    const deg = new Map<string, number>();
    for (const e of g.edges) { deg.set(e.source, (deg.get(e.source) ?? 0) + 1); deg.set(e.target, (deg.get(e.target) ?? 0) + 1); }
    for (const n of g.nodes) {
      if (mode === "lokal" && current && !near.has(n.id)) continue;
      if (folder && n.folder !== folder) continue;
      if (tag && !n.tags.includes(tag)) continue;
      gr.addNode(n.id, { label: n.label, x: Math.random() * 100, y: Math.random() * 100, size: 4 + Math.sqrt(deg.get(n.id) ?? 0) * 2.2 });
    }
    for (const e of g.edges) if (gr.hasNode(e.source) && gr.hasNode(e.target) && e.source !== e.target && !gr.hasEdge(e.source, e.target)) gr.addEdge(e.source, e.target, { size: 1, color: colors().l1 });
    if (gr.order > 1) forceAtlas2.assign(gr, { iterations: 250, settings: { gravity: 1, scalingRatio: 12, slowDown: 4 } });
    const needle = q.trim().toLowerCase();
    const s = new Sigma(gr, box.current, {
      settings: { itemSizesReference: "screen", zoomToSizeRatioFunction: () => 1, labelDensity: 0.5, labelRenderedSizeThreshold: 6, minCameraRatio: 0.2, maxCameraRatio: 6 },
      nodeReducer: (n, d) => {
        if (n === current) return { ...d, color: colors().lit, size: d.size * 1.5, zIndex: 3, forceLabel: true, labelColor: colors().tx };
        if (needle && !String(d.label).toLowerCase().includes(needle)) return { ...d, color: colors().l1, label: "" };
        const hex = folderHex[g.nodes.find((x) => x.id === n)?.folder ?? ""];
        if (hex) return { ...d, color: hex, labelColor: colors().tx };
        return { ...d, color: needle ? colors().sig : colors().l2, labelColor: colors().tx };
      },
    });
    s.on("clickNode", ({ node }) => open.current(node));
    s.getContainer().style.cursor = "pointer";
    return () => s.kill();
  }, [g, mode, current, q, tag, folder, folderHex, pal]);

  const restore = (v: GraphView) => {
    setMode(v.mode); setQ(v.q); setTag(v.tags[0] ?? ""); setFolder(v.folders[0] ?? "");
    // Fokus-Notiz nur laden, wenn sie nicht schon geladen ist (current = letzte geladene Notiz):
    // sonst würde open() auf den Notiz-Tab schalten und den Graph samt restored Filter abschießen.
    if (v.focus && v.focus !== current) open.current(v.focus);
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const name = vname.trim();
    if (!name) return;
    wissenApi.saveView(name, { mode, q, tags: tag ? [tag] : [], folders: folder ? [folder] : [], focus: current })
      .then((v) => { onViews([v, ...views]); setVname(""); })
      .catch(() => {});
  };
  const remove = (id: string) => wissenApi.deleteView(id).then(() => onViews(views.filter((v) => v.id !== id))).catch(() => {});

  if (err) return <p className="lab bad">Graph nicht ladbar.</p>;
  return (
    <div className="wg">
      <div className="wg-bar">
        <button className={mode === "global" ? "on" : ""} onClick={() => setMode("global")}>Global</button>
        <button className={mode === "lokal" ? "on" : ""} disabled={!current} onClick={() => setMode("lokal")}>Lokal</button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Knoten filtern" aria-label="Graph filtern" />
        <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Nach Tag filtern">
          <option value="">Alle Tags</option>
          {tags.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={folder} onChange={(e) => setFolder(e.target.value)} aria-label="Nach Ordner filtern">
          <option value="">Alle Ordner</option>
          {folders.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <form className="wg-save" onSubmit={save}>
          <input value={vname} onChange={(e) => setVname(e.target.value)} placeholder="Ansicht speichern als …" aria-label="Name der Ansicht" />
          <button type="submit" disabled={!vname.trim()}>Speichern</button>
        </form>
        <span className="lab">{g ? `${g.nodes.length} Notizen · ${g.edges.length} Links` : "lädt …"}</span>
      </div>
      {legend.length > 0 && (
        <div className="wg-legend" aria-label="Ordnerfarben">
          {legend.map(([f, hex]) => <span key={f}><u className="fdot" style={{ background: hex }} />{f}</span>)}
        </div>
      )}
      {views.length > 0 && (
        <div className="wg-views" aria-label="Gespeicherte Ansichten">
          {views.map((v) => (
            <span key={v.id} className="wg-view">
              <button title={`Modus ${v.mode}${v.tags.length ? ` · Tag ${v.tags[0]}` : ""}${v.folders.length ? ` · Ordner ${v.folders[0]}` : ""}${v.focus ? ` · Fokus ${v.focus}` : ""}`} onClick={() => restore(v)}>{v.name}</button>
              <button className="x" aria-label={`Ansicht ${v.name} löschen`} onClick={() => remove(v.id)}>×</button>
            </span>
          ))}
        </div>
      )}
      <div className="wg-canvas" ref={box} />
    </div>
  );
}
