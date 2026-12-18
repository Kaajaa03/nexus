import { useCallback, useEffect, useMemo, useState } from "react";
import { api, saveNote, type Note } from "../../api";
import { render, wikiTarget } from "../../markdown";
import Source from "./Source";

const PREVIEW_KEY = "nexus.wissen.preview";
const readPreviews = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(PREVIEW_KEY) ?? "{}") as Record<string, boolean>; } catch { return {}; } };

interface Props {
  path: string;
  writable: boolean;
  onOpen: (p: string) => void;
  onLoaded: (n: Note) => void;
  onDirty: (path: string, dirty: boolean) => void;
  onSplit?: (p: string) => void; // NEX-48: „In zweiter Hälfte (Split) öffnen“
}

/** Eine Notiz: Lesen oder Quelltext, optional Live-Vorschau daneben (NEX-47), Speichern mit Backup und Konflikterkennung (Server prüft mtime). */
export default function NotePane({ path, writable, onOpen, onLoaded, onDirty, onSplit }: Props) {
  const [note, setNote] = useState<Note | null>(null);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<"lesen" | "quelltext">("lesen");
  const [msg, setMsg] = useState<string | null>(null);
  const [conflict, setConflict] = useState<number | null>(null);
  const [rev, setRev] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  // NEX-47: Live-Vorschau neben dem Quelltext-Editor — Zustand je Notiz gemerkt
  const [live, setLive] = useState(() => readPreviews()[path] === true);
  const persistLive = useCallback((n: boolean) => {
    const map = readPreviews();
    if (n) map[path] = true; else delete map[path];
    try { localStorage.setItem(PREVIEW_KEY, JSON.stringify(map)); } catch { /* Speicher voll oder gesperrt: Vorschau bleibt nur für diese Sitzung */ }
  }, [path]);
  const clickLive = () => {
    if (mode !== "quelltext") { setMode("quelltext"); setLive(true); persistLive(true); }
    else setLive((v) => { persistLive(!v); return !v; });
  };

  const load = useCallback(async () => {
    try {
      const n = await api.note(path);
      setNote(n); setDraft(n.content); setConflict(null); setErr(null); setRev((r) => r + 1);
      onLoaded(n);
    } catch { setErr(`Notiz nicht lesbar: ${path}`); }
  }, [path, onLoaded]);
  useEffect(() => { setNote(null); setMsg(null); setMode("lesen"); void load(); }, [load]);

  const dirty = note !== null && draft !== note.content;
  useEffect(() => { onDirty(path, dirty); }, [dirty, path, onDirty]);

  const save = useCallback(async (mtime?: number) => {
    if (!note) return;
    const r = await saveNote(path, draft, mtime ?? note.mtime);
    if (r.ok) { setMsg("Gespeichert (Backup angelegt)."); const n = await api.note(path); setNote(n); setConflict(null); onLoaded(n); }
    else if (r.kind === "conflict") { setConflict(r.mtime ?? 0); setMsg(null); }
    else setMsg(r.message);
  }, [note, path, draft, onLoaded]);

  const html = useMemo(() => render(draft), [draft]);
  const click = (e: React.MouseEvent) => {
    const h = (e.target as HTMLElement).closest("a")?.getAttribute("href") ?? "";
    if (!h.startsWith("#wl:")) return;
    e.preventDefault();
    api.resolve(wikiTarget(h), path).then((r) => onOpen(r.path)).catch(() => setMsg("Link nicht auflösbar (Notiz existiert nicht)."));
  };

  if (err) return <p className="lab bad wn-pad">{err}</p>;
  if (!note) return <p className="lab wn-pad">Lädt …</p>;
  return (
    <div className="wn">
      <div className="wn-bar">
        <span className="mono">{path}</span>
        <span className="sp" />
        <button className={mode === "lesen" ? "on" : ""} onClick={() => setMode("lesen")}>Lesen</button>
        <button className={mode === "quelltext" ? "on" : ""} onClick={() => setMode("quelltext")}>Quelltext</button>
        <button className={mode === "quelltext" && live ? "on" : ""} onClick={clickLive} title="Live-Vorschau neben dem Quelltext (rendert beim Tippen)">Vorschau</button>
        {onSplit && <button className="split" onClick={() => onSplit(path)} title="Diese Notiz in der zweiten Hälfte (Split) öffnen">⫿ Split</button>}
        <button className="save" disabled={!writable || !dirty} onClick={() => void save()} title={writable ? "Strg+S" : "Vault ist schreibgeschützt (vaultWrite in nexus.config.json)"}>
          {dirty ? "Speichern" : "Gespeichert"}
        </button>
      </div>
      {!writable && <p className="lab wn-note">Schreibgeschützt: Änderungen sind erst mit <code>vaultWrite: true</code> in nexus.config.json möglich.</p>}
      {conflict !== null && (
        <div className="wn-conflict" role="alert">
          <b className="lab">Konflikt</b> Die Datei wurde außerhalb von NEXUS geändert.
          <button onClick={() => void load()}>Neu laden (meine Änderung verwerfen)</button>
          <button onClick={() => void save(conflict)}>Meine Version überschreibt</button>
        </div>
      )}
      {msg && <p className="lab wn-note" role="status">{msg}</p>}
      <div className="wn-body">
        {mode === "lesen"
          ? <div className="prose wn-read" onClick={click} dangerouslySetInnerHTML={{ __html: html }} />
          : live
            ? (
              <div className="wn-live">
                <Source key={`${path}-${rev}`} doc={draft} onChange={setDraft} onSave={() => void save()} />
                <div className="prose wn-liveprev" onClick={click} dangerouslySetInnerHTML={{ __html: html }} aria-label="Live-Vorschau" />
              </div>
            )
            : <Source key={`${path}-${rev}`} doc={draft} onChange={setDraft} onSave={() => void save()} />}
      </div>
    </div>
  );
}
