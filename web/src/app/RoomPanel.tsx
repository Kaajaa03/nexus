import { useEffect, useRef } from "react";
import { fmtAge } from "./halle-model";

export interface RoomNote { path: string; title: string; ts: number; touched: boolean }

/** Raum-Ansicht im Plan: die 5 zuletzt berührten Notizen der Zone. Kein Modal; Esc oder × schließt, ↑/↓ wechseln die Zeile. */
export default function RoomPanel({ name, title, count, notes, nowMs, style, onOpen, onHover, onLeave, onClose }: {
  name: string; /** voller Ordnerpfad (Tooltip) */ title?: string; count: number; notes: RoomNote[]; nowMs: number; style: React.CSSProperties;
  onOpen: (path: string) => void; onHover: (path: string, x: number, y: number) => void; onLeave: () => void; onClose: () => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => { list.current?.querySelector<HTMLElement>("button")?.focus(); }, [name]);
  const move = (e: React.KeyboardEvent, dir: 1 | -1) => {
    const bs = [...(list.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const i = bs.indexOf(e.target as HTMLElement);
    if (i < 0) return;
    e.preventDefault(); bs[Math.min(bs.length - 1, Math.max(0, i + dir))]?.focus();
  };
  return (
    <section className="np-rp" style={style} role="region" aria-label={`Raum ${name}: zuletzt berührte Notizen`} data-room-panel={name}>
      <header><h3 title={title}>{name.toUpperCase()}</h3><span>{count === 1 ? "1 Notiz" : `${count} Notizen`}</span><button className="np-x" onClick={onClose} aria-label={`Raumansicht ${name} schließen`}>×</button></header>
      <ul ref={list} onKeyDown={(e) => { if (e.key === "ArrowDown") move(e, 1); else if (e.key === "ArrowUp") move(e, -1); }}>
        {notes.map((n) => {
          const dir = n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : "Wurzel";
          return (
            <li key={n.path}>
              <button onClick={() => onOpen(n.path)} data-note={n.path}
                onPointerEnter={(e) => onHover(n.path, e.clientX, e.clientY)} onPointerLeave={onLeave}
                onFocus={(e) => { const r = e.currentTarget.getBoundingClientRect(); onHover(n.path, r.right - 40, r.top + 8); }} onBlur={onLeave}
                aria-label={`${n.title}, ${n.touched ? "berührt" : "geändert"} vor ${fmtAge((nowMs - n.ts) / 1000)}. Notiz öffnen`}>
                <b>{n.title}</b><span title={n.path}>{dir}</span><em>{n.ts ? `${n.touched ? "berührt" : "geändert"} vor ${fmtAge((nowMs - n.ts) / 1000)}` : "ohne Zeitstempel"}</em>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
