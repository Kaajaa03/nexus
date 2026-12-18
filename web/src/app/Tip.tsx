import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Schwebender Hinweis (kein Modal, nimmt keinen Fokus): sitzt am Anker (Fensterkoordinaten) und bleibt im Fenster. */
export default function Tip({ x, y, id, children }: { x: number; y: number; id?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x + 14, top: y + 16 });
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    let left = x + 14, top = y + 16;
    if (left + w > innerWidth - 8) left = Math.max(8, x - w - 14);
    if (top + h > innerHeight - 8) top = Math.max(8, y - h - 14);
    setPos((p) => (p.left === left && p.top === top ? p : { left, top }));
  });
  return <div ref={ref} id={id} role="tooltip" className="np-tip" style={{ left: pos.left, top: pos.top }}>{children}</div>;
}
