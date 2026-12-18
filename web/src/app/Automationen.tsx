import { useCallback, useEffect, useState } from "react";
import { usePaperclip } from "./pc";
import { AUTO_TEMPLATES, type AutoTemplate } from "./auto-templates";
import AutoCanvas from "./AutoCanvas";
import AutomationenN8n from "./AutomationenN8n";
import AutomationenStart from "./AutomationenStart";
import { SKILL_DRAFT_KEY } from "./skills";
import { COND_LABEL, STEP_LABEL, type CanvasNode } from "./auto-flow";

export type Trigger = { type: "manual" } | { type: "interval"; everyMinutes: number } | { type: "daily"; at: string } | { type: "webhook" };
type StepType = "ask" | "task" | "approve" | "note" | "issue" | "work" | "condition";
type CondType = "notizGefunden" | "antwortEnthält" | "letzterSchrittFehlgeschlagen";
type Cond = { type: CondType; path?: string; text?: string };
interface Step { type: StepType; question?: string; title?: string; path?: string; template?: string; agent?: string; description?: string; message?: string; cwd?: string; retries?: number; wenn?: Cond; dann?: Step[]; sonst?: Step[] }
export interface Auto { id: string; name: string; enabled: boolean; trigger: Trigger; steps: Step[]; created: number; updated: number; hookUrl?: string }
interface Log { type: StepType; status: "ok" | "failed" | "waiting" | "rejected"; detail: string; t: number }
export interface WorkOpts { agents: { name: string }[]; folders: string[]; exe: boolean; loggedIn: boolean | null }
export interface RunRec { id: string; automationId: string; name: string; status: "running" | "waiting" | "done" | "failed" | "rejected"; started: number; finished?: number; logs: Log[]; error?: string; via?: string }

export const STATUS: Record<RunRec["status"], string> = { running: "läuft", waiting: "wartet auf Freigabe", done: "fertig", failed: "fehlgeschlagen", rejected: "abgelehnt" };
export const time = (n: number) => new Date(n).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const triggerText = (t: Trigger) => (t.type === "manual" ? "manuell" : t.type === "interval" ? `alle ${t.everyMinutes} min` : t.type === "webhook" ? "Webhook" : `täglich ${t.at}`);
const blank = (): Auto => ({ id: "", name: "Neue Automation", enabled: false, trigger: { type: "manual" }, steps: [{ type: "ask", question: "" }], created: 0, updated: 0 });
const fromTemplate = (t: AutoTemplate): Auto => ({ ...blank(), name: t.name, trigger: t.trigger, steps: structuredClone(t.steps) });

async function api<T>(method: string, url: string, body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  try {
    const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as T & { error?: string } };
  } catch (e) { return { ok: false, data: { error: String(e) } as T & { error?: string } }; }
}

/** Automationen: Abläufe aus echten Bausteinen, mit Bedingungs-Schritt (Dann/Sonst-Zweige, eine Ebene). Schreibende Schritte brauchen eine Freigabe davor. */
export default function Automationen() {
  const [items, setItems] = useState<Auto[]>([]);
  const [runs, setRuns] = useState<RunRec[]>([]);
  const [writable, setWritable] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<Auto | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [hook, setHook] = useState<string | null>(null); // Webhook-URL mit Secret: nur direkt nach dem Anlegen sichtbar
  const [selStep, setSelStep] = useState<number | null>(null); // per Canvas-Klick gewählter Schritt
  const [busy, setBusy] = useState(false);
  const [quelle, setQuelle] = useState<"nexus" | "n8n">("nexus");
  const { ov: pc } = usePaperclip(true);
  const [wopt, setWopt] = useState<WorkOpts | null>(null);
  useEffect(() => { void api<WorkOpts>("GET", "/api/work/options").then((r) => { if (r.ok) setWopt(r.data); }); }, []);

  // Entwurf aus dem Skill-Katalog (Arbeit): einmal lesen, nie automatisch speichern
  useEffect(() => {
    let raw: string | null = null;
    try { raw = sessionStorage.getItem(SKILL_DRAFT_KEY); sessionStorage.removeItem(SKILL_DRAFT_KEY); } catch { /* kein sessionStorage */ }
    if (!raw) return;
    try {
      const d = JSON.parse(raw) as Partial<Auto>;
      if (!d || typeof d.name !== "string" || !Array.isArray(d.steps)) return;
      setSel(null); setDraft({ ...blank(), name: d.name, enabled: false, trigger: d.trigger ?? blank().trigger, steps: d.steps as Step[] });
      setMsg("Entwurf aus dem Skill-Katalog geladen. Prüfen und speichern; es läuft erst nach deiner Freigabe.");
    } catch { /* kaputter Entwurf: ignorieren */ }
  }, []);

  const load = useCallback(async () => {
    const r = await api<{ items: Auto[]; runs: RunRec[]; writable: boolean }>("GET", "/api/automations");
    if (r.ok) { setItems(r.data.items); setRuns(r.data.runs); setWritable(r.data.writable); }
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); const iv = setInterval(() => void load(), 4000); return () => { clearTimeout(t); clearInterval(iv); }; }, [load]);

  const choose = (a: Auto) => { setSel(a.id); setDraft(structuredClone(a)); setMsg(null); setHook(null); setSelStep(null); };
  const patchStep = (i: number, p: Partial<Step>) => setDraft((d) => d && { ...d, steps: d.steps.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  const move = (i: number, dir: -1 | 1) => setDraft((d) => { if (!d) return d; const s = [...d.steps]; const j = i + dir; if (j < 0 || j >= s.length) return d; [s[i], s[j]] = [s[j], s[i]]; return { ...d, steps: s }; });
  const blankStep = (t: StepType): Step => (t === "approve" ? { type: t, message: "" } : t === "note" ? { type: t, path: "Briefings/{{date}}.md", template: "{{answer}}" } : t === "condition" ? { type: t, wenn: { type: "antwortEnthält", text: "" }, dann: [], sonst: [] } : { type: t });
  const addStep = (t: StepType) => setDraft((d) => d && { ...d, steps: [...d.steps, blankStep(t)] });
  const patchWenn = (i: number, p: Partial<Cond>) => setDraft((d) => d && { ...d, steps: d.steps.map((s, k) => (k === i && s.wenn ? { ...s, wenn: { ...s.wenn, ...p } } : s)) });
  const setWennType = (i: number, t: CondType) => patchStep(i, { wenn: t === "notizGefunden" ? { type: t, path: "" } : t === "antwortEnthält" ? { type: t, text: "" } : { type: t } });
  const patchBranch = (i: number, zw: "dann" | "sonst", j: number, p: Partial<Step>) => setDraft((d) => d && { ...d, steps: d.steps.map((s, k) => (k === i ? { ...s, [zw]: (s[zw] ?? []).map((b, m) => (m === j ? { ...b, ...p } : b)) } : s)) });
  const rmBranch = (i: number, zw: "dann" | "sonst", j: number) => setDraft((d) => d && { ...d, steps: d.steps.map((s, k) => (k === i ? { ...s, [zw]: (s[zw] ?? []).filter((_, m) => m !== j) } : s)) });
  const addBranchStep = (i: number, zw: "dann" | "sonst", t: "ask" | "task" | "note" | "issue" | "work") => setDraft((d) => d && { ...d, steps: d.steps.map((s, k) => (k === i ? { ...s, [zw]: [...(s[zw] ?? []), blankStep(t)] } : s)) });

  const save = async (): Promise<Auto | null> => {
    if (!draft) return null;
    const r = await api<Auto>("PUT", "/api/automations", draft);
    if (!r.ok) { setMsg(r.data.error ?? "Speichern fehlgeschlagen."); return null; }
    setSel(r.data.id); setDraft(structuredClone(r.data)); setHook(r.data.hookUrl ?? null); setMsg("Gespeichert."); void load();
    return r.data;
  };
  const run = async () => {
    setBusy(true);
    const saved = await save();
    if (saved) {
      const r = await api<RunRec>("POST", `/api/automations/${saved.id}/run`, { ignoreOff: true }); // ausdrücklicher Testlauf im Editor
      setMsg(r.ok ? `Lauf ${STATUS[r.data.status]}.` : r.data.error ?? "Lauf fehlgeschlagen.");
    }
    setBusy(false); void load();
  };
  const runAuto = async (a: Auto): Promise<string> => {
    const r = await api<RunRec>("POST", `/api/automations/${a.id}/run`, { ignoreOff: true });
    void load();
    return r.ok ? `${a.name}: Lauf ${STATUS[r.data.status]}.` : r.data.error ?? "Lauf fehlgeschlagen.";
  };
  const useTemplate = (t: AutoTemplate) => { setSel(null); setDraft(fromTemplate(t)); setMsg("Vorlage geladen. Prüfen und speichern."); setHook(null); setSelStep(null); };
  const del = async () => {
    if (!draft?.id || !confirm(`Automation „${draft.name}“ löschen? Der Verlauf bleibt erhalten.`)) return;
    await api("DELETE", `/api/automations/${draft.id}`);
    setSel(null); setDraft(null); setHook(null); void load();
  };
  const copyHook = async () => {
    if (!hook) return;
    try { await navigator.clipboard.writeText(`${location.origin}${hook}`); setMsg("Webhook-URL kopiert."); }
    catch { setMsg("Kopieren blockiert — URL im Feld markieren und von Hand kopieren."); }
  };
  const decide = async (id: string, approve: boolean) => {
    const r = await api<RunRec>("POST", `/api/automations/runs/${id}/decide`, { approve });
    setMsg(r.ok ? (approve ? "Freigegeben." : "Abgelehnt.") : r.data.error ?? "Fehlgeschlagen.");
    void load();
  };

  // Nicht angebundene oder inaktive Schritte: Leitung und Baustein gestrichelt, mit ehrlichem Grund
  const deadWhy = (s: Step): string | null => (s.type === "note" && !writable ? "nicht angebunden: Vault ist schreibgeschützt" : s.type === "issue" && pc && !pc.status.connected ? "nicht angebunden: Paperclip nicht erreichbar" : s.type === "work" && wopt && (!wopt.exe || wopt.loggedIn === false) ? `nicht angebunden: Claude CLI ${!wopt.exe ? "fehlt (claudeExe in nexus.config.json)" : "ist nicht angemeldet"}` : null);
  const canvasOff = (n: CanvasNode): boolean => {
    if (!draft || !n.step) return false;
    return !!deadWhy(n.step) || (!draft.enabled && draft.trigger.type !== "manual");
  };
  const focusStep = (n: CanvasNode) => {
    const i = n.main ?? n.cond;
    if (i === undefined) return;
    setSelStep(i);
    document.getElementById(`au-f${i}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  const lastOf = (id: string) => runs.find((r) => r.automationId === id);
  const shown = runs.filter((r) => !draft?.id || r.automationId === draft.id);

  return (
    <div className="au">
      <section className="ag-bar" aria-label="Lage">
        <div><b>{items.length}</b><span className="lab">Automationen</span></div>
        <div><b>{items.filter((a) => a.enabled && (a.trigger.type === "interval" || a.trigger.type === "daily")).length}</b><span className="lab">mit Zeitplan aktiv</span></div>
        <div className={runs.some((r) => r.status === "waiting") ? "hot" : ""}><b>{runs.filter((r) => r.status === "waiting").length}</b><span className="lab">warten auf Freigabe</span></div>
        <div className={runs.some((r) => r.status === "failed") ? "bad" : ""}><b>{runs.filter((r) => r.status === "failed").length}</b><span className="lab">fehlgeschlagen</span></div>
        <span className="lab end">Zeitplan wird alle 30 s geprüft, solange NEXUS läuft</span>
      </section>
      <div className="au-grid">
        <nav className="au-list" aria-label="Automationen">
          <div className="au-switch" role="group" aria-label="Automationen-Quelle">
            <button aria-pressed={quelle === "nexus"} onClick={() => setQuelle("nexus")}>NEXUS</button>
            <button aria-pressed={quelle === "n8n"} onClick={() => setQuelle("n8n")}>n8n</button>
          </div>
          {quelle === "n8n" ? <p className="lab dim">Workflows und Ausführungen deiner lokalen n8n-Instanz. n8n legt höchstens Aufgaben an; Agents startest du in Arbeit.</p> : <>
          <div className="co-head"><h2 className="lab">Automationen</h2></div>
          <div className="row">
            <button className="btn ghost" onClick={() => { setSel(null); setDraft(blank()); setMsg(null); setHook(null); setSelStep(null); }}>Neu</button>
          </div>
          <h2 className="lab">Vorlagen</h2>
          <ul className="au-tpl">
            {AUTO_TEMPLATES.map((t) => (
              <li key={t.id}><button onClick={() => useTemplate(t)}><b>{t.name}</b><span>{t.blurb}</span></button></li>
            ))}
          </ul>
          {items.length === 0 && <p className="lab dim">Noch keine. Starte mit der Vorlage.</p>}
          <ul>
            {items.map((a) => {
              const l = lastOf(a.id);
              return (
                <li key={a.id}><button className={`au-item${sel === a.id ? " cur" : ""}`} onClick={() => choose(a)}>
                  <b>{a.name}</b><span className="mono">{triggerText(a.trigger)}{a.enabled ? "" : " · aus"}</span>
                  <span className="mono">{l ? `${time(l.started)} · ${STATUS[l.status]}` : "noch nie gelaufen"}</span>
                </button></li>
              );
            })}
          </ul>
          </>}
        </nav>

        {quelle === "n8n" && <section className="au-edit au-n8n-main" aria-label="n8n"><AutomationenN8n /></section>}
        {quelle === "nexus" && <>
        <section className="au-edit">
          {!draft && <AutomationenStart items={items} runs={runs} wopt={wopt} onOpen={choose} onTemplate={useTemplate} onRun={runAuto} />}
          {draft && (
            <>
              <div className="au-head">
                <input className="au-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="Name" />
                <label className="au-sw"><input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /><span className="lab">Zeitplan aktiv</span></label>
              </div>
              <AutoCanvas
                key={draft.id || "neu"}
                steps={draft.steps}
                trigSum={triggerText(draft.trigger)}
                offFor={canvasOff}
                sel={selStep}
                onSelect={focusStep}
                onReorder={(steps) => setDraft((d) => d && { ...d, steps })}
              />
              <div className={`au-node trig${!draft.enabled && draft.trigger.type !== "manual" ? " off" : ""}`}>
                <span className="lab">Auslöser</span>
                <select value={draft.trigger.type} aria-label="Auslöser" onChange={(e) => setDraft({ ...draft, trigger: e.target.value === "interval" ? { type: "interval", everyMinutes: 60 } : e.target.value === "daily" ? { type: "daily", at: "08:30" } : e.target.value === "webhook" ? { type: "webhook" } : { type: "manual" } })}>
                  <option value="manual">Manuell</option><option value="interval">Intervall</option><option value="daily">Täglich</option><option value="webhook">Webhook</option>
                </select>
                {draft.trigger.type === "interval" && <label className="lab">alle <input type="number" min={5} value={draft.trigger.everyMinutes} onChange={(e) => setDraft({ ...draft, trigger: { type: "interval", everyMinutes: Number(e.target.value) } })} aria-label="Minuten" /> Minuten</label>}
                {draft.trigger.type === "daily" && <label className="lab">um <input type="time" value={draft.trigger.at} onChange={(e) => setDraft({ ...draft, trigger: { type: "daily", at: e.target.value } })} aria-label="Uhrzeit" /></label>}
                {draft.trigger.type === "webhook" && (hook ? (
                  <div className="au-hook">
                    <input readOnly value={`${location.origin}${hook}`} aria-label="Webhook-URL" onFocus={(e) => e.currentTarget.select()} />
                    <button className="btn ghost" onClick={() => void copyHook()}>Kopieren</button>
                    <span className="lab dim">Das Geheimnis steht in der URL und wird nur jetzt angezeigt. Rate-Limit: 1 Auslösung je 5 s; alles Schreibende bleibt hinter dem Freigabe-Schritt.</span>
                  </div>
                ) : <span className="lab dim">Webhook-URL mit Geheimnis wird beim Speichern einmal erzeugt und angezeigt.</span>)}
              </div>
              {draft.steps.map((s, i) => (
                <div key={i} id={`au-f${i}`} className={`au-step${deadWhy(s) || (!draft.enabled && draft.trigger.type !== "manual") ? " off" : ""}${selStep === i ? " cur" : ""}`}>
                  <i className="au-wire" aria-hidden />
                  <div className={`au-node ${s.type}${deadWhy(s) ? " off" : ""}`}>
                    <div className="au-nh"><span className="lab">{i + 1} · {STEP_LABEL[s.type]}</span>
                      <span className="au-tools"><button onClick={() => move(i, -1)} aria-label="nach oben">↑</button><button onClick={() => move(i, 1)} aria-label="nach unten">↓</button><button onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, k) => k !== i) })} aria-label="Schritt entfernen">×</button></span></div>
                    {deadWhy(s) && <span className="lab np-dead">{deadWhy(s)}</span>}
                    {s.type === "ask" && <input value={s.question ?? ""} onChange={(e) => patchStep(i, { question: e.target.value })} placeholder="Frage an dein Vault, z. B. Was ist bei Paperclip offen?" aria-label="Frage" />}
                    {s.type === "task" && <input value={s.title ?? ""} onChange={(e) => patchStep(i, { title: e.target.value })} placeholder="Titel, z. B. Nachfassen {{date}}" aria-label="Titel" />}
                    {s.type === "approve" && <input value={s.message ?? ""} onChange={(e) => patchStep(i, { message: e.target.value })} placeholder="Was soll freigegeben werden?" aria-label="Freigabetext" />}
                    {s.type === "note" && (<>
                      <input value={s.path ?? ""} onChange={(e) => patchStep(i, { path: e.target.value })} placeholder="Pfad im Vault, endet auf .md" aria-label="Pfad" />
                      <textarea rows={3} value={s.template ?? ""} onChange={(e) => patchStep(i, { template: e.target.value })} aria-label="Inhalt" />
                      <span className="lab dim">Legt eine neue Notiz an und überschreibt nie. {writable ? "" : "Vault ist schreibgeschützt: der Schritt schlägt fehl (vaultWrite)."}</span>
                    </>)}
                    {s.type === "issue" && (<>
                      <input value={s.agent ?? ""} onChange={(e) => patchStep(i, { agent: e.target.value })} placeholder="Agent-Name, z. B. Researcher" aria-label="Agent" />
                      <input value={s.title ?? ""} onChange={(e) => patchStep(i, { title: e.target.value })} placeholder="Titel des Auftrags" aria-label="Titel" />
                      <textarea rows={2} value={s.description ?? ""} onChange={(e) => patchStep(i, { description: e.target.value })} placeholder="Beschreibung, {{answer}} fügt die Antwort ein" aria-label="Beschreibung" />
                    </>)}
                    {s.type === "work" && (<>
                      <input value={s.title ?? ""} onChange={(e) => patchStep(i, { title: e.target.value })} placeholder="Titel der Aufgabe, z. B. Tagesauftrag {{date}}" aria-label="Titel" />
                      <textarea rows={2} value={s.description ?? ""} onChange={(e) => patchStep(i, { description: e.target.value })} placeholder="Beschreibung, {{answer}} fügt die Antwort ein" aria-label="Beschreibung" />
                      <label className="lab">Agent <select value={s.agent ?? ""} onChange={(e) => patchStep(i, { agent: e.target.value })} aria-label="Agent">
                        <option value="">automatisch</option>
                        {(wopt?.agents ?? []).map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
                        {s.agent && !(wopt?.agents ?? []).some((a) => a.name === s.agent) && <option value={s.agent}>{s.agent}</option>}
                      </select></label>
                      <label className="lab">Ordner <select value={s.cwd ?? ""} onChange={(e) => patchStep(i, { cwd: e.target.value })} aria-label="Ordner">
                        <option value="">automatisch</option>
                        {(wopt?.folders ?? []).map((f) => <option key={f} value={f}>{f}</option>)}
                        {s.cwd && !(wopt?.folders ?? []).includes(s.cwd) && <option value={s.cwd}>{s.cwd}</option>}
                      </select></label>
                      <span className="lab dim">Legt eine Aufgabe im Tab Arbeit an und startet sofort einen lokalen Agent. Ordner mit offenen Änderungen werden nicht benutzt: die Aufgabe wartet dann in Arbeit.</span>
                    </>)}
                    {s.type === "condition" && (<>
                      <label className="lab">Wenn <select value={s.wenn?.type ?? "antwortEnthält"} aria-label="Bedingungstyp" onChange={(e) => setWennType(i, e.target.value as CondType)}>
                        {(Object.keys(COND_LABEL) as CondType[]).map((t) => <option key={t} value={t}>{COND_LABEL[t]}</option>)}
                      </select></label>
                      {s.wenn?.type === "notizGefunden" && <input value={s.wenn.path ?? ""} onChange={(e) => patchWenn(i, { path: e.target.value })} placeholder="Pfad im Vault, endet auf .md" aria-label="Bedingungspfad" />}
                      {s.wenn?.type === "antwortEnthält" && <input value={s.wenn.text ?? ""} onChange={(e) => patchWenn(i, { text: e.target.value })} placeholder="Text, den die Antwort enthalten soll" aria-label="Bedingungstext" />}
                      {s.wenn?.type === "letzterSchrittFehlgeschlagen" && <span className="lab dim">Nimmt den Dann-Zweig, wenn der Schritt direkt davor fehlgeschlagen ist.</span>}
                      <div className="au-zweige">
                        {(["dann", "sonst"] as const).map((zw) => (
                          <div key={zw} className="au-zweig">
                            <span className="lab">{zw === "dann" ? "Dann" : "Sonst"}</span>
                            {(s[zw] ?? []).map((b, j) => (
                              <div key={j} className="au-bstep">
                                <span className="lab">{STEP_LABEL[b.type]}</span>
                                <button onClick={() => rmBranch(i, zw, j)} aria-label="Zweigschritt entfernen">×</button>
                                {b.type === "ask" && <input value={b.question ?? ""} onChange={(e) => patchBranch(i, zw, j, { question: e.target.value })} placeholder="Frage" aria-label={`Zweig ${zw} Frage`} />}
                                {(b.type === "task" || b.type === "issue" || b.type === "work") && <input value={b.title ?? ""} onChange={(e) => patchBranch(i, zw, j, { title: e.target.value })} placeholder={b.type === "issue" ? "Titel des Auftrags" : b.type === "work" ? "Titel der Aufgabe (Agent und Ordner automatisch)" : "Titel"} aria-label={`Zweig ${zw} Titel`} />}
                                {b.type === "note" && <input value={b.path ?? ""} onChange={(e) => patchBranch(i, zw, j, { path: e.target.value })} placeholder="Pfad, endet auf .md" aria-label={`Zweig ${zw} Pfad`} />}
                              </div>
                            ))}
                            <select value="" aria-label={`Zweig ${zw} Schritt hinzufügen`} onChange={(e) => { if (e.target.value) addBranchStep(i, zw, e.target.value as "ask" | "task" | "note" | "issue" | "work"); }}>
                              <option value="">+ Schritt …</option>
                              <option value="ask">Frage ans Vault</option><option value="task">Aufgabe anlegen</option><option value="note">Notiz schreiben</option><option value="issue">Agent beauftragen</option><option value="work">Lokaler Agent</option>
                            </select>
                          </div>
                        ))}
                      </div>
                      <span className="lab dim">Zweige sind eine Ebene tief (keine Bedingungen, keine Freigabe-Schritte darin). Schreibende Schritte brauchen weiterhin einen Freigabe-Schritt davor; beide Zweige laufen wieder in den Hauptablauf.</span>
                    </>)}
                    {s.type !== "approve" && s.type !== "condition" && <label className="lab au-re">Wiederholungen bei Fehler <input type="number" min={0} max={3} value={s.retries ?? 0} onChange={(e) => patchStep(i, { retries: Number(e.target.value) })} aria-label="Wiederholungen" /></label>}
                  </div>
                </div>
              ))}
              <div className="au-add">
                <select value="" aria-label="Schritt hinzufügen" onChange={(e) => { if (e.target.value) addStep(e.target.value as StepType); }}>
                  <option value="">+ Schritt hinzufügen …</option>
                  {(Object.keys(STEP_LABEL) as StepType[]).map((t) => <option key={t} value={t}>{STEP_LABEL[t]}</option>)}
                </select>
              </div>
              <div className="row au-act">
                <button className="btn" onClick={() => void save()}>Speichern</button>
                <button className="btn ghost" disabled={busy} onClick={() => void run()}>{busy ? "Läuft …" : "Jetzt ausführen"}</button>
                {draft.id && <button className="btn ghost" onClick={() => void del()}>Löschen</button>}
              </div>
              {msg && <p className="lab ag-msg" role="status">{msg}</p>}
            </>
          )}
        </section>

        <aside className="au-hist" aria-label="Verlauf">
          <h2 className="lab">Verlauf</h2>
          {shown.length === 0 && <p className="lab dim">Noch keine Läufe.</p>}
          {shown.map((r) => (
            <article key={r.id} className={`au-run st-${r.status}`}>
              <header><b>{r.name}</b><span className="lab">{STATUS[r.status]}{r.via === "webhook" ? " · per Webhook ausgelöst" : ""} · {time(r.started)}</span></header>
              <ol>{r.logs.map((l, i) => <li key={i} className={`l-${l.status}`}><span className="lab">{STEP_LABEL[l.type]}</span><span>{l.detail}</span></li>)}</ol>
              {r.status === "waiting" && <div className="row"><button className="btn" onClick={() => void decide(r.id, true)}>Freigeben</button><button className="btn ghost" onClick={() => void decide(r.id, false)}>Ablehnen</button></div>}
              {r.error && <p className="bad lab">{r.error}</p>}
            </article>
          ))}
        </aside>
        </>}
      </div>
    </div>
  );
}
