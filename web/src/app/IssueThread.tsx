import { useCallback, useEffect, useRef, useState } from "react";
import { getIssue, pcPost, type PcComment } from "./pc";
import { age } from "./auftragsbuch";

/**
 * Verlauf eines Paperclip-Issues (Kommentare von Nutzer und Agent), neueste zuerst. Gemeinsamer Baustein für
 * Auftragsbuch und Agents. `compose` zeigt ein Kommentarfeld (POST /api/paperclip/issues/:id/operate, weckt den Agent);
 * `refresh` lädt neu, wenn sich der Wert ändert (z. B. nach einer Aktion im Detail-Panel).
 */
export default function IssueThread({ issueId, ident, compose = false, refresh = 0, max = 20, onMsg }: {
  issueId: string; ident: string; compose?: boolean; refresh?: number; max?: number; onMsg?: (msg: string) => void;
}) {
  const [comments, setComments] = useState<PcComment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef(issueId);
  current.current = issueId;
  const load = useCallback(async () => {
    const r = await getIssue(issueId);
    if (current.current !== issueId) return; // späte Antwort eines früheren Issues
    setFailed(!r);
    setComments(r?.comments ?? []);
  }, [issueId]);
  useEffect(() => { setComments(null); setText(""); }, [issueId]);
  useEffect(() => { void load(); }, [load, refresh]);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const r = await pcPost(`/api/paperclip/issues/${issueId}/operate`, { comment: text.trim() });
    setBusy(false);
    onMsg?.(r.ok ? "Kommentar an den Agent gesendet." : String(r.data.error ?? "Fehlgeschlagen."));
    if (r.ok) { setText(""); void load(); }
  };

  const now = Date.now();
  return (
    <div className="np-ab-thread" aria-label={`Verlauf ${ident}`}>
      {comments === null && <p className="np-ab-dim">Verlauf lädt …</p>}
      {failed && <p className="np-ab-dim">Verlauf von {ident} nicht abrufbar (Paperclip nicht erreichbar).</p>}
      {comments?.length === 0 && !failed && <p className="np-ab-dim">Noch keine Kommentare im Issue.</p>}
      {comments && comments.length > 0 && (
        <ol>
          {comments.slice().reverse().slice(0, max).map((c) => (
            <li key={c.id}>
              <span className="np-ab-who">{c.author} · {c.at ? age(Date.parse(c.at), now) : "–"}</span>
              <p>{c.body.slice(0, 1500)}{c.body.length > 1500 ? " …" : ""}</p>
            </li>
          ))}
        </ol>
      )}
      {compose && (
        <form className="np-ab-cf" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ergänzung oder Änderungswunsch an den Agent …" aria-label={`Kommentar zu ${ident}`} />
          <button className="btn ghost" disabled={!text.trim() || busy}>Kommentar senden</button>
        </form>
      )}
    </div>
  );
}
