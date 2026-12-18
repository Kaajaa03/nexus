import { useState } from "react";
import "./np-auto-start.css";
import { AUTO_TEMPLATES, type AutoTemplate } from "./auto-templates";
import { STEP_LABEL } from "./auto-flow";
import { tplNeedsClaude, tplStepTypes } from "./auto-start-model";
import { STATUS, time, triggerText, type Auto, type RunRec, type WorkOpts } from "./Automationen";

interface Props {
  items: Auto[];
  runs: RunRec[];
  wopt: WorkOpts | null;
  onOpen: (a: Auto) => void;
  onTemplate: (t: AutoTemplate) => void;
  onRun: (a: Auto) => Promise<string>;
}

/** Übersicht rechts, solange keine Automation offen ist: eigene Automationen und Vorlagen. */
export default function AutomationenStart({ items, runs, wopt, onOpen, onTemplate, onRun }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (a: Auto) => { setBusy(a.id); setMsg(await onRun(a)); setBusy(null); };
  return (
    <section className="au-st" aria-label="Automationen-Übersicht">
      {items.length === 0 && <p className="au-st-lead">Noch keine Automation. Öffne eine Vorlage, prüfe sie und speichere sie.</p>}
      {items.length > 0 && (
        <>
          <h2 className="lab">Deine Automationen</h2>
          <ul className="au-st-list">
            {items.map((a) => {
              const l = runs.find((r) => r.automationId === a.id);
              const wait = l?.status === "waiting";
              return (
                <li key={a.id} className={`au-st-row${wait ? " wait" : ""}`}>
                  <div className="au-st-main">
                    <b>{a.name}</b>
                    <span className="mono">{triggerText(a.trigger)} · {a.enabled ? "an" : "aus"}</span>
                    <span className="mono">{l ? `${time(l.started)} · ${STATUS[l.status]}` : "noch nie gelaufen"}</span>
                    {wait && <span className="au-st-wait">wartet auf Freigabe</span>}
                  </div>
                  <div className="au-st-act">
                    <button className="btn ghost" onClick={() => onOpen(a)} aria-label={`${a.name} öffnen`}>Öffnen</button>
                    {!wait && <button className="btn ghost" disabled={busy === a.id} onClick={() => void run(a)} aria-label={`${a.name} jetzt ausführen`}>{busy === a.id ? "Läuft …" : "Jetzt ausführen"}</button>}
                  </div>
                </li>
              );
            })}
          </ul>
          {msg && <p className="lab" role="status">{msg}</p>}
        </>
      )}
      <h2 className="lab">Vorlagen</h2>
      <div className="au-st-grid">
        {AUTO_TEMPLATES.map((t) => {
          const needs = tplNeedsClaude(t, wopt);
          return (
            <article key={t.id} className={`au-st-card${needs ? " dead" : ""}`}>
              <b>{t.name}</b>
              <p>{t.blurb}</p>
              <span className="mono">Auslöser: {triggerText(t.trigger)}</span>
              <ul className="au-st-chips" aria-label="Schritte">
                {tplStepTypes(t.steps).map((s) => <li key={s}>{STEP_LABEL[s]}</li>)}
              </ul>
              {needs && <span className="lab np-dead">braucht angemeldete Claude CLI</span>}
              <button className="btn ghost" onClick={() => onTemplate(t)} aria-label={`Vorlage ${t.name} öffnen`}>Vorlage öffnen</button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
