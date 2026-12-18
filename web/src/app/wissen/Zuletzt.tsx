import { useEffect, useState } from "react";
import { ago, api, type Recent } from "../../api";
import { colors, usePal } from "../pal";
import { decay } from "../nachleuchten";

/** Startbild des Wissens: zuletzt berührte Notizen (echte mtime aus /api/recent), Punkt = Nachleuchten des Alters. Klick öffnet die Notiz. */
export default function Zuletzt({ onOpen }: { onOpen: (p: string) => void }) {
  const [rows, setRows] = useState<Recent[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const pal = usePal();
  useEffect(() => {
    let live = true;
    api.recent(14).then((r) => live && setRows(r)).catch(() => live && setRows([]));
    const iv = setInterval(() => setNow(Date.now()), 30000);
    return () => { live = false; clearInterval(iv); };
  }, []);
  const c = colors();
  void pal;
  return (
    <div className="wk-recent" data-wissen-start>
      <h2 className="lab">Zuletzt berührt</h2>
      {!rows && <p className="np-none">Lädt …</p>}
      {rows && rows.length === 0 && <p className="np-none">Keine Notizen gefunden. Links suchen oder den Graph öffnen.</p>}
      <ul>
        {(rows ?? []).map((n) => (
          <li key={n.path}>
            <button onClick={() => onOpen(n.path)}>
              <u style={{ background: decay((now - n.mtime) / 1000, c).color }} aria-hidden="true" />
              <b>{n.title}</b>
              <span className="mono">{n.path}</span>
              <em>vor {ago(n.mtime)}</em>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
