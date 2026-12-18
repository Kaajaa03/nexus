import { useEffect, useState } from "react";
import { api, type Note } from "../api";
import { render, wikiTarget } from "../markdown";

/** Echte Notiz aus dem Vault, als „Beilage“ rechts eingeblendet. */
export default function Drawer({ path, quote, onClose, onOpen, onWissen }: { path: string; quote?: string; onClose: () => void; onOpen: (p: string) => void; onWissen: (p: string) => void }) {
  const [note, setNote] = useState<Note | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setNote(null);
    setErr(null);
    api.note(path).then((n) => live && setNote(n)).catch(() => live && setErr(`Notiz nicht lesbar: ${path}`));
    return () => { live = false; };
  }, [path]);

  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    const h = a?.getAttribute("href") ?? "";
    if (!h.startsWith("#wl:")) return;
    e.preventDefault();
    api.resolve(wikiTarget(h), path).then((r) => onOpen(r.path)).catch(() => setErr("Link nicht auflösbar"));
  };

  return (
    <aside className="drawer" role="dialog" aria-label={`Notiz ${path}`}>
      <header><span className="m">{path}</span><button className="x" onClick={onClose} aria-label="Schließen">Schließen · Esc</button></header>
      {quote && <blockquote className="quote">{quote}</blockquote>}
      {err && <p className="m err">{err}</p>}
      {!note && !err && <p className="m">Lädt …</p>}
      {note && (
        <>
          <div className="prose" onClick={onClick} dangerouslySetInnerHTML={{ __html: render(note.content) }} />
          <footer className="m">
            {note.backlinks.length} Backlinks · {note.outgoing.length} Links · <button className="x" onClick={() => onWissen(path)}>Im Wissen öffnen</button>
          </footer>
        </>
      )}
    </aside>
  );
}
