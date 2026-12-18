// Bausteine einer Session-Zeile (Halle, „Läuft jetzt“): Status-Marke, Werkzeugliste, Aktivitätsprofil, Ereignisstrom.
import { useMemo } from "react";
import { colors } from "./pal";
import { decay } from "./nachleuchten";
import { fmtAge, groupEv, tagOf, type Session, type SStatus } from "./halle-model";
import { toolText, type StreamSpec } from "./streams";

type Pal = ReturnType<typeof colors>;
const STATUS: Record<SStatus, string> = { arbeitet: "ARBEITET", wartet: "WARTET", ruhig: "RUHIG" };
const r = (x: number) => Math.round(x * 10) / 10;

/** Aktivitätsprofil: 30 Buckets à 30 s über 15 min (links alt, rechts jetzt), Balkenfarbe = Nachleuchten des Bucket-Alters. */
export function Profile({ s, pal }: { s: Session; pal: Pal }) {
  const W = 466, H = 100, n = s.profile.length, bw = W / n, max = Math.max(4, ...s.profile);
  const unknown = Math.max(0, Math.round((900 - s.profileSpan) / 30)); // Buckets links, die der gelesene Transkript-Schwanz nicht mehr abdeckt
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Aktivitätsprofil ${s.project}, 15 Minuten, ${s.profile.reduce((a, b) => a + b, 0)} Aufrufe`}>
      <path d={`M${W / 3} 0V${H}M${(2 * W) / 3} 0V${H}`} stroke="var(--l0)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {unknown > 0 && <path d={Array.from({ length: unknown * 2 }, (_, i) => `M${i * (bw / 2)} ${H}l${bw / 2} -${H}`).join("")} stroke="var(--l0)" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />}
      {s.profile.map((v, i) => {
        if (!v) return null;
        const h = Math.max(3, (v / max) * H * 0.92);
        return <rect key={i} x={r(i * bw + 1)} y={r(H - h)} width={r(bw - 2)} height={r(h)} style={{ fill: decay((n - 1 - i) * 30 + 15, pal).color }} />;
      })}
      <path d={`M0 ${H - 0.5}H${W}`} stroke="var(--l2)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <path d={`M${W - 0.5} 0V${H}`} stroke="var(--tx)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Gebündelte Werkzeugaufrufe, neueste zuerst; der Balken links leuchtet nach dem Alter des Aufrufs. */
export function Tools({ s, nowMs, pal, rows }: { s: Session; nowMs: number; pal: Pal; rows: number }) {
  const ev = useMemo(() => groupEv(s.events).slice(0, rows), [s, rows]);
  if (!ev.length) return <p className="np-none">Noch keine Werkzeugaufrufe im Fenster.</p>;
  return (
    <ul className="np-tl">
      {ev.map((e, i) => (
        <li key={`${e.ts}-${i}`}>
          <u style={{ background: decay((nowMs - e.ts) / 1000, pal).color }} />
          <span className={`np-tag k-${tagOf(e.tool).toLowerCase()}`}>{tagOf(e.tool)}</span>
          <span className="np-cm" title={`${e.tool} ${e.target}`}>{toolText(e.tool, e.target)}{e.n > 1 && <em> ×{e.n}</em>}</span>
          <span className="np-ag">{`vor ${fmtAge((nowMs - e.ts) / 1000)}`}</span>
        </li>
      ))}
    </ul>
  );
}

/** Status-Marke: füllt sich mit der Nachleuchtfarbe der letzten Aktivität. */
export function Badge({ status, lastTs, nowMs, pal, label }: { status: SStatus; lastTs: number; nowMs: number; pal: Pal; label?: string }) {
  const d = decay((nowMs - lastTs) / 1000, pal), on = d.f > 0.35;
  return <span className={`np-st s-${status}`} style={{ background: on ? d.color : "transparent", borderColor: on ? d.color : d.f > 0.03 ? d.color : "var(--l2)", color: on ? "var(--bg)" : "var(--tx)" }}>{label ?? STATUS[status]}</span>;
}

/** Ereignisstrom (Session, Subagent-Spur oder Ausgangs-Filter des Plans). */
export function Stream({ spec, nowMs, pal, onClose }: { spec: StreamSpec; nowMs: number; pal: Pal; onClose: () => void }) {
  return (
    <div className="np-stream np-dk-stream" role="region" aria-label={`${spec.head}: ${spec.sub}`} data-stream={spec.key.split(":")[0]}>
      <div className="np-dh"><b>{spec.head}</b><button className="np-x" onClick={onClose} aria-label="Strom schließen (Esc)">×</button></div>
      <p className="np-ssub" title={spec.sub}>{spec.sub}</p>
      {spec.rows.length === 0 ? <p className="np-none">{spec.empty}</p> : (
        <ul className="np-tl np-sl">
          {spec.rows.map((e, i) => (
            <li key={`${e.ts}-${i}`}>
              <u style={{ background: decay((nowMs - e.ts) / 1000, pal).color }} />
              <span className={`np-tag k-${tagOf(e.tool).toLowerCase()}`}>{tagOf(e.tool)}</span>
              <span className="np-cm" title={`${e.tool} ${e.target}`}>{e.who && <em className="np-who">{e.who}</em>}{toolText(e.tool, e.target)}{e.n > 1 && <em> ×{e.n}</em>}</span>
              <span className="np-ag">{`vor ${fmtAge((nowMs - e.ts) / 1000)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
