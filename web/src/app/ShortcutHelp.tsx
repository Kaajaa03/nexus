import { useEffect, useRef } from "react";
import { GROUPS, SHORTCUTS } from "./shortcuts";

/** Overlay „Tastenkürzel“: Esc und Klick außerhalb schließen, Fokus kehrt zum vorherigen Element zurück. */
export default function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    btn.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (e.key === "Tab") { e.preventDefault(); btn.current?.focus(); }
    };
    addEventListener("keydown", k, true);
    return () => { removeEventListener("keydown", k, true); if (prev && prev.isConnected) prev.focus(); };
  }, [onClose]);
  return (
    <div className="np-kb-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="np-kb" role="dialog" aria-modal="true" aria-label="Tastenkürzel">
        <header><b>Tastenkürzel</b><button ref={btn} className="np-kb-x" onClick={onClose} aria-label="Schließen">Schließen · Esc</button></header>
        {GROUPS.map((g) => (
          <section key={g}>
            <h2>{g}</h2>
            <dl>{SHORTCUTS.filter((s) => s.group === g).map((s) => <div key={s.keys + s.text}><dt><kbd>{s.keys}</kbd></dt><dd>{s.text}</dd></div>)}</dl>
          </section>
        ))}
      </div>
    </div>
  );
}
