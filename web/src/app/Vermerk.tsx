import { useEffect, useMemo, useRef } from "react";
import { api } from "../api";
import { render, wikiTarget } from "../markdown";
import { safeUrl } from "./aussen";
import { linkCitations } from "./cmdline";

export type VStatus = "laeuft" | "fertig" | "freigabe" | "wartet" | "fehler" | "verworfen";
export interface VSource { path: string; title: string }
/** Ein Aktenvermerk: Ergebnis (oder ausstehende Freigabe) eines Befehls der Befehlszeile. */
export interface VermerkData {
  nr: number;
  art: "FRAGE" | "AUFGABE" | "DELEGATION" | "AUTOMATION";
  /** die Frage bzw. der Befehl */
  titel: string;
  status: VStatus;
  statusText: string;
  /** Antworttext als Markdown (nur mit Quellen); wird über markdown.ts sicher gerendert, nie als HTML übernommen */
  md?: string;
  /** schlichte Textzeilen (Beschreibung einer Freigabe, Protokoll einer Automation) */
  zeilen?: string[];
  quellen?: VSource[];
  /** Kontextnotiz bei `#notiz ?frage` */
  kontext?: string;
  fehler?: string;
  runId?: string;
  /** Wiederholen anbieten */
  retry?: boolean;
}
export const vnr = (n: number) => `V-${String(n).padStart(3, "0")}`;
const CHIP: Record<VStatus, string> = { laeuft: "LÄUFT", fertig: "FERTIG", freigabe: "ZUR FREIGABE", wartet: "ZUR FREIGABE", fehler: "FEHLER", verworfen: "VERWORFEN" };

interface Props {
  items: VermerkData[]; idx: number; onIdx: (i: number) => void; onClose: () => void;
  onOpenNote: (path: string) => void; onOpenRun: (id: string) => void;
  /** Nummer der Freigabe, die gerade auf Bestätigung wartet (Strg+Enter / Esc) */
  pendingNr: number | null; onApprove: () => void; onDiscard: () => void; onRetry: (nr: number) => void;
}

/** Aktenvermerk: Normblatt-Streifen über der Befehlszeile (kein Modal). Esc klappt ein; ←/→ blättert. */
export default function Vermerk({ items, idx, onIdx, onClose, onOpenNote, onOpenRun, pendingNr, onApprove, onDiscard, onRetry }: Props) {
  const v = items[idx];
  const host = useRef<HTMLElement>(null);
  const html = useMemo(() => (v?.md ? render(linkCitations(v.md.replace(/<!--[\s\S]*?-->/g, ""), v.quellen?.length ?? 0)) : ""), [v?.md, v?.quellen?.length]);
  useEffect(() => { host.current?.querySelector<HTMLElement>(".np-vl")?.scrollTo?.(0, 0); }, [v?.nr]);
  if (!v) return null;
  const red = v.status === "freigabe" || v.status === "wartet" || v.status === "fehler";
  const pending = pendingNr === v.nr;
  const q = v.quellen ?? [];

  const onAnswerClick = (e: React.MouseEvent) => {
    const h = (e.target as HTMLElement).closest("a")?.getAttribute("href") ?? "";
    if (h.startsWith("#src:")) { e.preventDefault(); const s = q[Number(h.slice(5)) - 1]; if (s) onOpenNote(s.path); }
    else if (h.startsWith("#wl:")) { e.preventDefault(); api.resolve(wikiTarget(h)).then((r) => onOpenNote(r.path)).catch(() => {}); }
    else if (h && !h.startsWith("#")) { e.preventDefault(); const u = safeUrl(h); if (u) window.open(u, "_blank", "noopener,noreferrer"); } // nur http(s), nie die App selbst navigieren
  };
  const step = (d: -1 | 1) => onIdx(Math.max(0, Math.min(items.length - 1, idx + d)));
  const start = Math.max(0, Math.min(idx - 3, items.length - 8));
  const shown = items.slice(start, start + 8);

  return (
    <section ref={host} className={`np-ov np-vm${red ? " np-vm-red" : ""}`} id="np-vermerk" role="region" aria-label={`Aktenvermerk ${vnr(v.nr)}`} tabIndex={-1} data-vermerk={v.nr} data-status={v.status}
      onKeyDown={(e) => { if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); } else if (e.key === "ArrowRight") { e.preventDefault(); step(1); } }}>
      <header className="np-vh">
        <b className="np-vn">{vnr(v.nr)}</b>
        <span className="np-va">{v.art}</span>
        <h3 className="np-vtl" title={v.titel}>{v.titel}</h3>
        <span className="np-vs" data-status={v.status}>{CHIP[v.status]}</span>
        {items.length > 1 && (
          <nav className="np-vlist" aria-label="Vermerke">
            <button className="np-vb2" onClick={() => step(-1)} disabled={idx === 0} aria-label="Vorheriger Vermerk">‹</button>
            {shown.map((x) => <button key={x.nr} className="np-vt2" aria-current={x.nr === v.nr ? "true" : undefined} onClick={() => onIdx(items.indexOf(x))}>{vnr(x.nr)}</button>)}
            <button className="np-vb2" onClick={() => step(1)} disabled={idx === items.length - 1} aria-label="Nächster Vermerk">›</button>
          </nav>
        )}
        <button className="np-x" onClick={onClose} aria-label="Vermerk einklappen">×</button>
      </header>
      <div className="np-vbody">
        <div className="np-vl" tabIndex={0} aria-label="Inhalt des Vermerks">
          {v.kontext && <p className="np-vk">Kontext: <code>{v.kontext}</code></p>}
          {v.status === "laeuft" && <p className="np-vwait">{v.statusText}</p>}
          {v.status === "fehler" && <p className="np-verr" role="alert"><b>Problem:</b> {v.fehler ?? "Unbekannter Fehler."}</p>}
          {html && <div className="np-vt prose" onClick={onAnswerClick} dangerouslySetInnerHTML={{ __html: html }} />}
          {v.art === "FRAGE" && v.status === "fertig" && !html && q.length === 0 && <p className="np-vno">Keine Quelle gefunden. Ohne Quelle gibt es keine Antwort.</p>}
          {v.zeilen && v.zeilen.length > 0 && <ul className="np-vz">{v.zeilen.map((z, i) => <li key={i}>{z}</li>)}</ul>}
          {v.status !== "laeuft" && v.status !== "fehler" && !html && !v.zeilen?.length && !(v.art === "FRAGE" && v.status === "fertig") && <p className="np-vwait">{v.statusText}</p>}
        </div>
        {v.art === "FRAGE" && (
          <aside className="np-vq" aria-label="Quellen">
            <h4>Pos. · Quelle</h4>
            {q.length === 0 ? <p className="np-vno">{v.status === "laeuft" ? "Quellen folgen …" : "Keine Quelle"}</p> : (
              <ol>{q.map((s, i) => (
                <li key={s.path}><button onClick={() => onOpenNote(s.path)} title={s.path}><b>[{i + 1}]</b><span>{s.title}</span><em>{s.path}</em></button></li>
              ))}</ol>
            )}
          </aside>
        )}
      </div>
      <footer className="np-vf">
        {pending ? (
          <>
            <span className="np-vh2">Nichts wird ohne deine Freigabe geschrieben oder gesendet.</span>
            <button className="np-vok" onClick={onApprove}>Genehmigen · Strg+Enter</button>
            <button className="np-vno2" onClick={onDiscard}>Verwerfen · Esc</button>
          </>
        ) : (
          <>
            <span className="np-vh2">{items.length > 1 ? "Esc klappt ein · ←/→ blättert" : "Esc klappt ein"}{q.length ? " · Klick auf [n] öffnet die Notiz" : ""}</span>
            {v.runId && v.art === "FRAGE" && v.status !== "laeuft" && <button className="np-vlk" onClick={() => onOpenRun(v.runId!)}>Frage öffnen</button>}
            {v.retry && v.status === "fehler" && <button className="np-vok" onClick={() => onRetry(v.nr)}>Wiederholen</button>}
          </>
        )}
      </footer>
    </section>
  );
}
