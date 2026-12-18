// Tab Arbeit, rechte Spalte: Mannschaft — lokale Agents mit ihrer aktuellen Aufgabe, darunter die VM (Paperclip).
import { folderName, workLine } from "./auftragsbuch";
import { crewNow, type WorkOptions } from "./work";
import type { PcOverview } from "./pc";
import type { Task } from "./types";

export default function WorkCrew({ tasks, opts, ov, onSelect, onStats }: {
  tasks: Task[]; opts: WorkOptions | null; ov: PcOverview | null;
  onSelect: (taskId: string) => void; onStats: () => void;
}) {
  const now = crewNow(tasks);
  const names = opts?.agents.map((a) => a.name) ?? [];
  // Läufe von Agents, die es (nicht mehr) als Definition gibt, trotzdem zeigen — nichts darf unsichtbar laufen
  const extra = [...now.keys()].filter((k) => !names.includes(k));
  const rows = [...names, ...extra];
  const vmAgents = (ov?.agents ?? []).filter((a) => a.status !== "terminated");
  const connected = !!ov?.status.connected;
  return (
    <section className="np-wk-crew" aria-label="Mannschaft">
      <header className="np-wk-ch">
        <h2>MANNSCHAFT</h2>
        {opts && <span className="np-ab-cap">{`${opts.running} läuft · ${opts.queued} wartet`}</span>}
      </header>
      {!opts ? <p className="np-ab-dim">Lädt …</p> : !opts.exe ? (
        <p className="np-wk-warn">Claude CLI nicht gefunden: lokale Agents können nicht starten. In nexus.config.json „claudeExe“ setzen.</p>
      ) : opts.loggedIn === false ? (
        <p className="np-wk-warn">Claude CLI ist nicht angemeldet: lokale Agents können nicht starten. Im Terminal einmal <code>claude</code> starten und <code>/login</code> ausführen; NEXUS merkt es innerhalb einer Minute.</p>
      ) : rows.length === 0 ? (
        <p className="np-ab-dim">Keine lokalen Agents gefunden (.claude/agents). Aufgaben laufen dann ohne Agent-Profil.</p>
      ) : (
        <ul className="np-wk-list">
          {rows.map((n) => {
            const a = opts.agents.find((x) => x.name === n);
            const mine = now.get(n) ?? [];
            const cur = mine.find((t) => t.work?.state === "läuft") ?? null;
            const waiting = mine.filter((t) => t.work?.state === "wartet");
            return (
              <li key={n} className={`np-wk-a${cur ? " on" : ""}`}>
                <div className="np-wk-al1">
                  <b>{n}</b>
                  <span className="np-ab-dim">{a?.model ?? "–"}</span>
                  <span className={`np-wk-st${cur ? " on" : ""}`}>{cur ? "arbeitet" : waiting.length ? "wartet" : "ruhig"}</span>
                </div>
                {cur && (
                  <button className="np-wk-cur" onClick={() => onSelect(cur.id)} title={`${cur.title} · ${cur.work!.cwd}`}>
                    <span className="np-wk-tt">{cur.title}</span>
                    <span className="np-wk-ln">{folderName(cur.work!.cwd)} · {workLine(cur.work!)}</span>
                  </button>
                )}
                {waiting.length > 0 && <p className="np-ab-dim">{waiting.length === 1 ? `danach: ${waiting[0].title}` : `${waiting.length} Aufgaben warten`}</p>}
                {!cur && !waiting.length && a?.description && <p className="np-wk-desc" title={a.description}>{a.description}</p>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="np-wk-vm">
        <h3>VM · PAPERCLIP</h3>
        {ov === null ? <p className="np-ab-dim">prüft …</p> : !connected ? <p className="np-ab-dim">nicht erreichbar · lokale Agents arbeiten trotzdem</p> : (
          <p className="np-ab-dim">{`verbunden · ${vmAgents.length} Agents (${vmAgents.filter((a) => a.status === "running").length} arbeiten)`}</p>
        )}
      </div>
      <button className="np-dk-more np-wk-stats" onClick={onStats}>Statistik & Agent-Details<span>öffnen</span></button>
    </section>
  );
}
