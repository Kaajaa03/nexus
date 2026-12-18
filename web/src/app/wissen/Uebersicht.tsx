import { useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { buildOverview, type OvNote, type OvEdge } from "./vault-overview";

/** Vault-Übersicht in der rechten Spalte, solange keine Notiz gewählt ist: Kennzahlen, Offenes (status: aktiv), Aufräumen. */
export default function Uebersicht({ onOpen }: { onOpen: (p: string) => void }) {
  const [data, setData] = useState<{ notes: OvNote[]; edges: OvEdge[] } | null | "err">(null);
  useEffect(() => {
    let live = true;
    Promise.all([api.overview(), api.graph()]).then(([notes, g]) => live && setData({ notes, edges: g.edges })).catch(() => live && setData("err"));
    return () => { live = false; };
  }, []);
  const o = useMemo(() => (data && data !== "err" ? buildOverview(data.notes, data.edges, Date.now()) : null), [data]);

  const list = (rows: OvNote[], extra?: (n: OvNote) => string | null) => (
    <ul className="wg-ov-list">
      {rows.map((n) => <li key={n.path}><button onClick={() => onOpen(n.path)} title={n.path}><b>{n.title}</b>{extra?.(n) && <em>{extra(n)}</em>}</button></li>)}
    </ul>
  );
  return (
    <section className="wg-ov" aria-label="Vault-Übersicht">
      <h2 className="lab">Vault</h2>
      {data === "err" && <p className="lab dim">Übersicht nicht verfügbar.</p>}
      {!o && data !== "err" && <p className="lab dim">Lädt …</p>}
      {o && (
        <>
          <dl className="wg-ov-stats">
            <div><dd>{o.total}</dd><dt className="lab">Notizen</dt></div>
            <div><dd>{o.today}</dd><dt className="lab">heute</dt></div>
            <div><dd>{o.week}</dd><dt className="lab">7 Tage</dt></div>
          </dl>
          <h2 className="lab">Offen · {o.offenTotal}</h2>
          {o.offen.length === 0 ? <p className="lab dim">Nichts mit status: aktiv.</p> : list(o.offen, (n) => n.prioritaet)}
          <h2 className="lab">Aufräumen</h2>
          <h3 className="wg-ov-sub">Verwaist (keine Backlinks) · {o.verwaistTotal}</h3>
          {list(o.verwaist)}
          <h3 className="wg-ov-sub">Ohne type · {o.ohneTypeTotal}</h3>
          {list(o.ohneType)}
        </>
      )}
    </section>
  );
}
