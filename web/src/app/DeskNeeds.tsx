// Halle, Zone „Braucht dich“: Freigaben (inline entscheiden), Fehler und Aufgaben (öffnen, quittieren), veraltete Freigaben gruppiert.
import { useEffect, useState } from "react";
import { ApprovalEntry, StaleGroup } from "./ApprovalList";
import { SOURCE_LABEL } from "./approvals";
import { actionLabel, type DeskRow } from "./desk";
import { fmtAge, nextUp } from "./halle-model";
import type { Approval, AttentionItem, Task } from "./types";

const KIND_LABEL: Record<DeskRow["kind"], string> = { freigabe: "FREIGABE", fehler: "FEHLER", aufgabe: "AUFGABE" };

export default function DeskNeeds({ tasks, nSuggest, onOpenTask, onGoWork, rows, stale, ackedIds, ackedCount, showAcked, onShowAcked, nowMs, brief, connectors, openFirst, openReq, onAct, onAck, onUnack, onDone, onChanged }: {
  /** „Als Nächstes“ im Leerzustand */
  tasks: Task[]; nSuggest: number; onOpenTask: (id: string) => void; onGoWork: () => void;
  rows: DeskRow[]; stale: Approval[];
  /** quittierte IDs (nur relevant, wenn `showAcked`: diese Zeilen bieten „Zurückholen“) */
  ackedIds: readonly string[]; ackedCount: number; showAcked: boolean; onShowAcked: (v: boolean) => void;
  nowMs: number; brief: string; connectors: string[];
  /** erste Freigabe aufgeklappt zeigen (Fokus „freigabe“) */
  openFirst: boolean;
  /** Anforderung von außen (Freigabe-Tür im Plan): diese Freigabe aufklappen; Zähler macht jede Anforderung neu */
  openReq: { id: string; n: number } | null;
  onAct: (a: AttentionItem) => void; onAck: (id: string) => void; onUnack: (id: string) => void;
  onDone: (id: string) => void; onChanged: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [staleOpen, setStaleOpen] = useState(false);
  const firstAp = rows.find((r) => r.kind === "freigabe")?.id ?? null;
  // Ohne eigene Wahl klappt die erste Freigabe von selbst auf, sobald der Fokus auf „freigabe“ steht.
  const cur = touched ? open : openFirst ? firstAp : open;
  useEffect(() => { if (openReq) { setTouched(true); setOpen(openReq.id); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-cand="n-${CSS.escape(openReq.id)}"]`)?.focus()); } }, [openReq]);
  const toggle = (id: string) => { setTouched(true); setNotice(null); setOpen(cur === id ? null : id); };
  const nAp = rows.filter((r) => r.kind === "freigabe").length;

  return (
    <section className={`np-dk-z np-dk-needs${nAp ? " has-ap" : ""}`} aria-label="Braucht dich">
      <header className="np-dk-h">
        <h2>BRAUCHT DICH</h2>
        <span className="np-dk-n" aria-label={`${rows.length} Einträge`}>{rows.length}</span>
        {nAp > 0 && <span className="np-dk-hap">{nAp === 1 ? "1 Freigabe" : `${nAp} Freigaben`}</span>}
      </header>
      <div className="np-dk-body">
        {rows.length === 0 ? (
          <div className="np-dk-empty">
            <p className="np-dk-calm">Nichts wartet auf dich.</p>
            <p className="np-dk-brief">{brief === "Alles ruhig" ? "Keine Freigabe, kein Fehler, keine offene Aufgabe." : brief}</p>
            <NextUp tasks={tasks} nSuggest={nSuggest} nowMs={nowMs} onOpenTask={onOpenTask} onGoWork={onGoWork} />
          </div>
        ) : (
          <ul className="np-dk-list">
            {rows.map((r) => {
              const isOpen = r.kind === "freigabe" && cur === r.id;
              const isAcked = showAcked && ackedIds.includes(r.id);
              const primary = () => { if (r.approval) toggle(r.id); else if (r.item) onAct(r.item); };
              return (
                <li key={r.id} className={`np-dk-row k-${r.kind}${isOpen ? " open" : ""}${isAcked ? " acked" : ""}`}>
                  <div className="np-dk-rh" data-cand={`n-${r.id}`} tabIndex={0} role="button" aria-expanded={r.approval ? isOpen : undefined}
                    aria-label={`${KIND_LABEL[r.kind]}: ${r.title}. Enter: ${r.approval ? "entscheiden" : r.item ? actionLabel(r.item.action) : ""}`}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) primary(); }}
                    onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); primary(); } }}>
                    <div className="np-dk-l1">
                      <span className="np-dk-k">{KIND_LABEL[r.kind]}</span>
                      <span className="np-dk-src">{r.approval ? SOURCE_LABEL[r.approval.source] : r.meta.split(" · ")[0]}</span>
                      {r.at !== undefined && <span className="np-dk-age">{`vor ${fmtAge((nowMs - r.at) / 1000)}`}</span>}
                    </div>
                    <p className="np-dk-t" title={r.title}>{r.title}</p>
                    {r.item && r.meta.includes(" · ") && <p className="np-dk-m" title={r.meta}>{r.meta.split(" · ").slice(1).join(" · ")}</p>}
                    <div className="np-dk-act">
                      {r.approval ? (
                        <button className="np-dk-b pri" aria-expanded={isOpen} onClick={() => toggle(r.id)}>{isOpen ? "Zuklappen" : "Entscheiden"}</button>
                      ) : r.item ? (
                        <>
                          <button className="np-dk-b pri" onClick={() => onAct(r.item!)}>{actionLabel(r.item.action)}</button>
                          {isAcked
                            ? <button className="np-dk-b" onClick={() => onUnack(r.id)}>Zurückholen</button>
                            : <button className="np-dk-b" onClick={() => onAck(r.id)} title="Ausblenden, bis eine neue Ursache kommt">Quittieren</button>}
                        </>
                      ) : null}
                    </div>
                  </div>
                  {isOpen && r.approval && (
                    <div className="np-dk-ap">
                      <ApprovalEntry item={r.approval} nowMs={nowMs} notice={notice} onNotice={setNotice} onDone={(id) => { onDone(id); setOpen(null); }} onChanged={onChanged} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {notice && !cur && <p className="np-cok np-dk-notice" role="status">{notice}</p>}
        {/* Aufgeklappt bleibt die Gruppe stehen, auch wenn „Alle verwerfen“ sie leert: sonst verschwindet die Erfolgsmeldung mit ihr */}
        {(stale.length > 0 || staleOpen) && (
          <div className="np-dk-stale">
            {stale.length > 0 && (
              <button className="np-dk-more" aria-expanded={staleOpen} onClick={() => setStaleOpen((v) => !v)}>
                {`${stale.length === 1 ? "1 veraltete Freigabe" : `${stale.length} veraltete Freigaben`} (älter als 24 h)`}<span>{staleOpen ? "Zuklappen" : "Prüfen"}</span>
              </button>
            )}
            {staleOpen && <StaleGroup items={stale} nowMs={nowMs} onDone={onDone} onChanged={onChanged} />}
          </div>
        )}
      </div>
      <footer className="np-dk-f">
        {(ackedCount > 0 || showAcked) && (
          <button className="np-dk-more" aria-pressed={showAcked} onClick={() => onShowAcked(!showAcked)}>
            {showAcked ? "Quittierte ausblenden" : `${ackedCount} quittiert · zeigen`}
          </button>
        )}
        {connectors.length > 0 && <span className="np-dk-con" title="Quellen für Fehler und Aufgaben">{connectors.join(" · ")}</span>}
      </footer>
    </section>
  );
}

function NextUp({ tasks, nSuggest, nowMs, onOpenTask, onGoWork }: { tasks: Task[]; nSuggest: number; nowMs: number; onOpenTask: (id: string) => void; onGoWork: () => void }) {
  const items = nextUp(tasks, nowMs);
  return (
    <section className="np-nx" aria-label="Als Nächstes">
      <h3 className="np-nx-h">Als Nächstes</h3>
      {items.length === 0 ? <p className="np-nx-none">Keine offenen Aufgaben. Neu: /neu in der Befehlszeile.</p> : (
        <ul className="np-nx-list">
          {items.map((i) => (
            <li key={i.id} className="np-nx-row" tabIndex={0} role="button"
              aria-label={`Aufgabe öffnen: ${i.title}${i.mark ? `, ${i.mark}` : ""}, Priorität ${i.prio}`}
              onClick={() => onOpenTask(i.id)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) { e.preventDefault(); onOpenTask(i.id); } }}>
              <span className="np-nx-t" title={i.title}>{i.title}</span>
              <span className="np-nx-m">
                {i.mark && <span className={`np-nx-due${i.overdue ? " od" : i.today ? " td" : ""}`}>{i.mark}</span>}
                <span className={`np-nx-p p-${i.prio}`}>{i.prio}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {nSuggest > 0 && <button className="np-nx-sug" onClick={onGoWork}>{nSuggest === 1 ? "1 Vorschlag wartet" : `${nSuggest} Vorschläge warten`}<span>Prüfen</span></button>}
    </section>
  );
}
