import { RUN_STATUS, dur, runAgeSeconds, type RunRow } from "./auftragsbuch";
import { decay } from "./nachleuchten";
import { colors } from "./pal";

const err = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Timeline einer Karte (NEX-74): alle zugehörigen Läufe chronologisch (ältester zuerst, Reihenfolge aus
 * `cardRuns`) — Paperclip-Läufe zum Issue plus der Ursprungs-Lauf aus dem Protokoll. Die Karte selbst bleibt
 * klein; die volle Historie steht hier im Detail.
 */
export default function Timeline({ runs, now }: { runs: RunRow[]; now: number }) {
  const pal = colors();
  if (runs.length === 0) return <p className="np-ab-dim">Noch keine Läufe.</p>;
  return (
    <ol className="np-ab-tl" aria-label="Läufe dieser Karte">
      {runs.map((r) => {
        const g = runAgeSeconds(r, now);
        const d = r.startedAt && r.finishedAt ? dur(r.finishedAt - r.startedAt) : null;
        return (
          <li key={`${r.src}:${r.id}`} className="np-ab-tl-row" data-status={r.status}>
            <i style={{ background: g !== null ? decay(g, pal).color : pal.nl }} aria-hidden="true" />
            <span className="np-ab-tl-st">{RUN_STATUS[r.status] ?? r.status}</span>
            <span className="np-ab-tl-src">{r.src === "paperclip" ? "Paperclip" : "Frage"}</span>
            <span className="np-ab-tl-t" title={r.startedAt ? new Date(r.startedAt).toLocaleString("de-DE") : "ohne Zeitpunkt"}>
              {r.startedAt ? new Date(r.startedAt).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "ohne Zeitpunkt"}
            </span>
            {d && <span className="np-ab-tl-dur">{d}</span>}
            {r.model && <span className="np-ab-tl-m" title={`Werkstoff ${r.model}`}>{r.model}</span>}
            {r.error && <span className="np-ab-tl-err" title={r.error}>{err(r.error)}</span>}
          </li>
        );
      })}
    </ol>
  );
}
