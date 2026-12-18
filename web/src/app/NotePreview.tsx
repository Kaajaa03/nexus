import { useCallback, useEffect, useRef, useState } from "react";
import { api, base } from "../api";
import { firstLines } from "./streams";
import Tip from "./Tip";

interface Preview { lines: string[]; backlinks: string[] }
type Entry = { at: number; data: Preview | null };
const TTL = 60_000;

/**
 * Notiz-Vorschau beim Überfahren: kurze Verzögerung (Debounce), danach erste 6 Zeilen und Backlinks aus /api/note.
 * Antworten werden eine Minute zwischengespeichert; verlässt der Zeiger das Symbol vor Ablauf der Verzögerung, entsteht keine Abfrage.
 */
export function useNotePreview(delay = 260) {
  const cache = useRef(new Map<string, Entry>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const want = useRef<string | null>(null);
  const [tip, setTip] = useState<{ path: string; x: number; y: number; data: Preview | null } | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const hide = useCallback(() => { clearTimeout(timer.current); want.current = null; setTip(null); }, []);
  const show = useCallback((path: string, x: number, y: number) => {
    clearTimeout(timer.current); want.current = path;
    timer.current = setTimeout(async () => {
      const c = cache.current.get(path);
      if (c && Date.now() - c.at < TTL) { if (want.current === path) setTip({ path, x, y, data: c.data }); return; }
      let data: Preview | null = null;
      try { const n = await api.note(path); data = { lines: firstLines(n.content), backlinks: n.backlinks }; } catch { data = null; }
      cache.current.set(path, { at: Date.now(), data });
      if (want.current === path) setTip({ path, x, y, data });
    }, delay);
  }, [delay]);
  return { tip, show, hide };
}

export function PreviewTip({ tip, meta = "" }: { tip: { path: string; x: number; y: number; data: Preview | null } | null; meta?: string }) {
  if (!tip) return null;
  const d = tip.data;
  return (
    <Tip x={tip.x} y={tip.y} id="np-preview">
      <b className="np-tp-h">{base(tip.path)}</b>
      <span className="np-tp-p">{tip.path}{meta ? ` · ${meta}` : ""}</span>
      {d ? (
        <>
          <pre className="np-tp-b">{d.lines.length ? d.lines.join("\n") : "(leer)"}</pre>
          <span className="np-tp-k">{d.backlinks.length ? `BACKLINKS · ${d.backlinks.length}` : "keine Backlinks"}</span>
          {d.backlinks.length > 0 && <span className="np-tp-l">{d.backlinks.slice(0, 4).map(base).join(" · ")}{d.backlinks.length > 4 ? ` · +${d.backlinks.length - 4}` : ""}</span>}
        </>
      ) : <span className="np-tp-p">Vorschau nicht lesbar (Notiz nicht erreichbar).</span>}
    </Tip>
  );
}
