import { useCallback, useEffect, useState } from "react";
import Roll from "./Roll";
import { colors, usePal } from "./pal";
import { mixHex } from "./nachleuchten";
import { runsApi } from "../api";
import { isInternalTool, mcpName } from "./halle-model";
import "./np-coach-skel.css";

interface Tip { id: string; title: string; severity: "hoch" | "mittel" | "niedrig"; evidence: string[]; why: string; action: string; draft?: string; savingUsd?: number }
interface CoachDraft { id: string; createdAt: number; tipId: string; tipTitle: string; name: string; relPath: string; absPath: string; status: "wartet" | "abgelegt" | "abgelehnt" | "konflikt"; auto: boolean; decidedAt?: number; result?: string }
interface DraftsResp { items: CoachDraft[]; auto: boolean; skillsDir: string }
interface Report {
  generatedAt: string; windowDays: number; scanned: { files: number; bytes: number };
  totals: { sessions: number; prompts: number; outTokens: number; inTokens: number; cacheShare: number; costUsd?: number | null };
  byModel: { model: string; out: number; share: number; costUsd?: number | null }[]; perDay: { day: string; out: number }[];
  tools: { name: string; count: number }[]; skills: { used: { name: string; count: number }[]; unused: string[] }; tips: Tip[]; good?: string[];
}
const CACHE_KEY = "nexus.coach.report";
const readCache = (): { r: Report; at: number } | null => {
  try { const j = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? "null") as { r: Report; at: number } | null; return j && j.r && Array.isArray(j.r.tips) ? j : null; } catch { return null; }
};
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} Mio` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const mb = (n: number) => `${Math.round(n / 1e6)} MB`;

/** Coach: wertet deine echten Claude-Code-Transkripte lokal aus. Nur Vorschläge (Stufe 1), jeder mit Belegen und Begründung. */
export default function Coach() {
  const [cached] = useState(readCache);
  const [r, setR] = useState<Report | null>(cached?.r ?? null);
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftsResp | null>(null);
  const [draftMsg, setDraftMsg] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [tasked, setTasked] = useState<Set<string>>(new Set());
  const [taskMsg, setTaskMsg] = useState<string | null>(null);
  usePal(); // Stempelfarbe folgt der Palette

  const load = useCallback(async (force: boolean) => {
    setBusy(true); setErr(null);
    try {
      const url = force ? "/api/coach/refresh" : "/api/coach";
      const x = await fetch(url, force ? { method: "POST" } : undefined);
      if (!x.ok) throw new Error(String(x.status));
      const rep = (await x.json()) as Report;
      setR(rep); setFresh(true);
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ r: rep, at: Date.now() })); } catch { /* Speicher voll: egal */ }
    } catch (e) { if (!readCache()) setErr(`Auswertung fehlgeschlagen (${String(e)})`); }
    setBusy(false);
  }, []);
  useEffect(() => { void load(false); }, [load]);

  const loadDrafts = useCallback(async () => {
    try {
      const x = await fetch("/api/coach/drafts");
      if (x.ok) setDrafts((await x.json()) as DraftsResp);
    } catch { /* Entwürfe sind optional */ }
  }, []);
  useEffect(() => { void loadDrafts(); }, [loadDrafts]);

  const ablegen = async (tipId: string) => {
    setWorking(tipId); setDraftMsg(null);
    try {
      const x = await fetch("/api/coach/drafts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tipId }) });
      const j = await x.json() as { error?: string; status?: CoachDraft["status"]; auto?: boolean };
      if (!x.ok) { setDraftMsg(j.error ?? `Fehler ${x.status}`); }
      else if (j.status === "abgelegt") setDraftMsg("Entwurf wurde abgelegt (Neuanlage, Stufe 3).");
      else setDraftMsg("Entwurf wartet unten auf deine Freigabe.");
      await loadDrafts();
    } catch (e) { setDraftMsg(`Ablegen fehlgeschlagen (${String(e)})`); }
    setWorking(null);
  };

  const decide = async (id: string, approve: boolean) => {
    setWorking(id); setDraftMsg(null);
    try {
      const x = await fetch(`/api/coach/drafts/${id}/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve }) });
      const j = await x.json() as { error?: string; status?: CoachDraft["status"] };
      if (!x.ok) setDraftMsg(j.error ?? `Fehler ${x.status}`);
      else setDraftMsg(j.status === "abgelegt" ? "Entwurf wurde geschrieben." : j.status === "konflikt" ? "Konflikt: Zieldatei hat sich geändert." : j.status === "abgelehnt" ? "Entwurf abgelehnt." : "Noch offen.");
      await loadDrafts();
    } catch (e) { setDraftMsg(`Entscheidung fehlgeschlagen (${String(e)})`); }
    setWorking(null);
  };

  const asTask = async (t: Tip) => {
    if (tasked.has(t.id)) return;
    setWorking(`task:${t.id}`); setTaskMsg(null);
    try {
      await runsApi.addTask(t.title, `${t.why}

${t.action}`, false);
      setTasked((s) => new Set(s).add(t.id));
      setTaskMsg("Aufgabe angelegt");
    } catch (e) { setTaskMsg(`Anlegen fehlgeschlagen (${String(e)})`); }
    setWorking(null);
  };

  const copy = async (id: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(null), 1800); } catch { setCopied("fehler"); } };

  if (!r) return (
    <div className="co co-sk" aria-busy={!err}>
      <p className="lab co-sk-status" role="status" aria-live="polite">{err ?? "Coach wertet deine Transkripte aus …"}</p>
      {err && <p className="lab dim">Standard: ~/.claude/projects. Anderer Ort: transcriptsDir in nexus.config.json.</p>}
      {!err && (
        <div aria-hidden="true">
          <div className="ag-bar co-sk-bar">{Array.from({ length: 6 }, (_, i) => <div key={i}><b className="co-sk-b" /><span className="co-sk-l" /></div>)}</div>
          <div className="co-grid">
            <div className="co-sk-tips">{[0, 1, 2].map((i) => <div key={i} className="co-sk-card"><span className="co-sk-l co-sk-w40" /><span className="co-sk-l co-sk-w80" /><span className="co-sk-l co-sk-w60" /></div>)}</div>
            <div className="co-sk-side">{[0, 1, 2].map((i) => <div key={i} className="co-sk-card"><span className="co-sk-l co-sk-w60" /><span className="co-sk-l co-sk-w80" /></div>)}</div>
          </div>
        </div>
      )}
    </div>
  );
  const days = r.perDay.slice(-30);
  const maxDay = Math.max(1, ...days.map((d) => d.out));
  // Prüfstempel: Alter der Auswertung (generatedAt) bestimmt die Farbe, flach von frisch (--lit) nach abgeklungen (--nl) über 7 Tage
  const ageD = Math.max(0, (Date.now() - Date.parse(r.generatedAt)) / 86400000);
  const stampCol = Number.isFinite(ageD) ? mixHex(colors().nl, colors().lit, Math.max(0, 1 - ageD / 7)) : colors().nl;
  const gen = new Date(r.generatedAt);
  const stampDate = Number.isNaN(gen.getTime()) ? "" : `${String(gen.getDate()).padStart(2, "0")}.${String(gen.getMonth() + 1).padStart(2, "0")}.`;
  const opus = r.byModel.find((m) => m.model === "Opus")?.share ?? 0;

  const stale = busy && !fresh && cached != null;
  return (
    <div className="co">
      {stale && <p className="lab dim co-sk-stale" role="status" aria-live="polite">Stand von {new Date(cached.at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}, aktualisiert …</p>}
      <section className="ag-bar" aria-label="Kennzahlen">
        <div><b><Roll value={r.totals.sessions} /></b><span className="lab">Sessions</span></div>
        <div><b><Roll value={r.totals.prompts} /></b><span className="lab">Prompts</span></div>
        <div><b>{short(r.totals.outTokens)}</b><span className="lab">Tokens raus</span></div>
        <div><b>{Math.round(r.totals.cacheShare * 100)}%</b><span className="lab">Cache-Treffer</span></div>
        <div><b>{r.totals.costUsd == null ? "–" : `$${r.totals.costUsd.toFixed(2)}`}</b><span className="lab">{r.totals.costUsd == null ? "Kosten: Preise fehlen" : "≈ API-Gegenwert"}</span></div>
        <div className={opus >= 0.25 ? "hot" : ""}><b>{Math.round(opus * 100)}%</b><span className="lab">Opus-Anteil</span></div>
        <span className="lab end">{r.windowDays} Tage · {r.scanned.files} Dateien · {mb(r.scanned.bytes)} lokal gelesen</span>
      </section>

      <div className="co-grid">
        <section className="co-tips" aria-label="Tipps">
          <div className="co-head"><h2 className="lab">Tipps · {r.tips.length}</h2><button className="btn ghost" onClick={() => void load(true)} disabled={busy}>{busy ? "Analysiert …" : "Neu auswerten"}</button></div>
          {r.tips.length === 0 && <p className="lab dim">Keine Auffälligkeiten in den letzten {r.windowDays} Tagen.</p>}
          {r.tips.map((t) => (
            <article key={t.id} className={`co-tip sv-${t.severity}${open === t.id ? " open" : ""}`}>
              <button className="co-tip-h" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
                <i className="lamp" aria-hidden /><span className="lab">{t.severity}</span><b>{t.title}</b>
                <span className="np-stamp" style={{ borderColor: stampCol }} title={`Belegt durch die Auswertung vom ${gen.toLocaleString("de-DE")}; der Stempel klingt über 7 Tage ab`}>GEPRÜFT{stampDate ? ` ${stampDate}` : ""}</span>
              </button>
              {t.savingUsd != null && t.savingUsd >= 0.5 && <p className="co-saving">≈ ${t.savingUsd.toFixed(2)} / 30 Tage sparbar</p>}
              <ul className="co-ev">{t.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
              {open === t.id && (
                <div className="co-why">
                  <p><span className="lab">Warum</span>{t.why}</p>
                  <p><span className="lab">Vorschlag</span>{t.action}</p>
                  <div className="co-draft-actions">
                    <button className="btn ghost" disabled={tasked.has(t.id) || working === `task:${t.id}`} onClick={() => void asTask(t)}>{tasked.has(t.id) ? "Aufgabe angelegt" : "Als Aufgabe"}</button>
                    {tasked.has(t.id) && <a className="btn ghost" href="#aufgaben">Zu den Aufgaben</a>}
                    {taskMsg && <span className="lab dim" role="status">{taskMsg}</span>}
                  </div>
                  {t.draft && (<>
                    <pre>{t.draft}</pre>
                    <div className="co-draft-actions">
                      <button className="btn ghost" onClick={() => void copy(t.id, t.draft!)}>{copied === t.id ? "Kopiert" : "Entwurf kopieren"}</button>
                      <button className="btn ghost" disabled={working === t.id} onClick={() => void ablegen(t.id)}>{working === t.id ? "Lege an …" : drafts?.auto ? "Automatisch ablegen (Stufe 3)" : "Mit Freigabe ablegen"}</button>
                    </div>
                  </>)}
                </div>
              )}
            </article>
          ))}
          {(r.good?.length ?? 0) > 0 && (
            <div className="co-good"><h2 className="lab">Das läuft schon gut</h2><ul>{r.good!.map((g, i) => <li key={i}>{g}</li>)}</ul></div>
          )}
          <div className="co-drafts">
            <h2 className="lab">Entwürfe · {drafts?.items.length ?? 0}</h2>
            {draftMsg && <p className="lab dim co-draft-msg">{draftMsg}</p>}
            {drafts && drafts.items.length === 0 && <p className="lab dim">Noch keine Entwürfe abgelegt. Tipp aufklappen und „Mit Freigabe ablegen“ wählen.</p>}
            {drafts?.items.map((d) => (
              <div key={d.id} className={`co-draft st-${d.status}`}>
                <i className="lamp" aria-hidden />
                <div>
                  <b>{d.tipTitle}</b>
                  <span className="mono co-draft-path">{d.relPath}{d.auto ? " · Stufe 3" : ""}</span>
                  {d.result && <span className="lab dim co-draft-result">{d.result}</span>}
                </div>
                {d.status === "wartet" && (
                  <div className="co-draft-actions">
                    <button className="btn ghost" disabled={working === d.id} onClick={() => void decide(d.id, true)}>{working === d.id ? "…" : "Freigeben"}</button>
                    <button className="btn ghost" disabled={working === d.id} onClick={() => void decide(d.id, false)}>Ablehnen</button>
                  </div>
                )}
              </div>
            ))}
            {drafts && <p className="lab dim">Ziel: {drafts.skillsDir} · Stufe 3 (automatische Neuanlage) {drafts.auto ? "ist eingeschaltet" : "ist aus (coachAutoDraft in nexus.config.json)"}.</p>}
          </div>
          <p className="lab dim co-note">Stufe 1: Vorschläge mit Belegen. Stufe 2: Ablegen nur nach deiner Freigabe, Überschreiben nur mit mtime-Check und Backup. Stufe 3: automatische Neuanlage risikoloser Entwürfe, nur wenn du es mit coachAutoDraft einschaltest.</p>
        </section>

        <aside className="co-side">
          <h2 className="lab">Antwort-Tokens pro Tag</h2>
          <svg className="co-bars" viewBox={`0 0 ${Math.max(days.length, 1) * 10} 60`} preserveAspectRatio="none" role="img" aria-label="Tokens pro Tag">
            {days.map((d, i) => <rect key={d.day} x={i * 10 + 1} width="8" y={60 - (d.out / maxDay) * 58} height={(d.out / maxDay) * 58} fill="var(--sig)"><title>{d.day}: {short(d.out)}</title></rect>)}
          </svg>
          <h2 className="lab">Modelle</h2>
          {r.byModel.map((m) => (
            <div className="co-m" key={m.model}><span>{m.model}</span><div><i style={{ width: `${Math.max(2, m.share * 100)}%` }} /></div><span className="mono">{Math.round(m.share * 100)}%{m.costUsd != null ? ` · $${m.costUsd.toFixed(2)}` : ""}</span></div>
          ))}
          <h2 className="lab">Werkzeuge</h2>
          <ul className="co-list">{r.tools.filter((t) => !isInternalTool(t.name)).slice(0, 8).map((t) => <li key={t.name}><span>{mcpName(t.name)}</span><span className="mono">{t.count}</span></li>)}</ul>
          <h2 className="lab">Skills</h2>
          <ul className="co-list">{r.skills.used.slice(0, 8).map((s) => <li key={s.name}><span>{s.name}</span><span className="mono">{s.count}×</span></li>)}</ul>
          {r.skills.unused.length > 0 && <p className="lab dim co-un">Nie genutzt: {r.skills.unused.join(", ")}</p>}
        </aside>
      </div>
    </div>
  );
}
