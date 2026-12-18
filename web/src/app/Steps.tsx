// Tab Arbeit: Schritte einer Aufgabe. Checkliste mit Fortschritt, „In Schritte zerlegen“ (Vorschlag vom Server, bearbeitbar, erst „Übernehmen“ speichert),
// je Schritt „Als Aufgabe“ (Unteraufgabe, kein automatischer Start). Server: POST /api/tasks/:id/plan, PATCH steps.
import { useState } from "react";
import { runsApi } from "../api";
import { stepProgress } from "./task-order";
import type { Task, TaskStep } from "./types";

type Msg = { ok: boolean; text: string } | null;
const MAX = 20;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export default function Steps({ task, locked, onChanged }: { task: Task; locked: boolean; onChanged: (m: Msg) => void }) {
  const steps = task.steps ?? [];
  const prog = stepProgress(steps);
  const [prop, setProp] = useState<{ steps: TaskStep[]; source: "claude" | "lokal" } | null>(null);
  const [add, setAdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const guard = async (f: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setErr(null);
    try { await f(); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const plan = () => guard(async () => { const r = await runsApi.planTask(task.id); setProp({ steps: r.steps.map((s) => ({ ...s, done: false })), source: r.source }); });
  const apply = () => guard(async () => {
    const list = (prop?.steps ?? []).map((s) => ({ ...s, title: s.title.trim() })).filter((s) => s.title);
    if (!list.length) throw new Error("Mindestens ein Schritt nötig.");
    await runsApi.patchTask(task.id, { steps: list });
    setProp(null);
    onChanged({ ok: true, text: `${list.length} Schritte gespeichert.` });
  });
  const toggle = (s: TaskStep) => guard(async () => {
    await runsApi.patchTask(task.id, { steps: steps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) });
    onChanged(null);
  });
  const asTask = (s: TaskStep) => guard(async () => {
    const t = await runsApi.addTask(s.title, `Teilschritt von „${task.title}“`, false, undefined, { parentId: task.id });
    await runsApi.patchTask(task.id, { steps: steps.map((x) => (x.id === s.id ? { ...x, taskId: t.id } : x)) });
    onChanged({ ok: true, text: `Unteraufgabe angelegt: „${t.title}“ (nicht gestartet).` });
  });
  const edit = (id: string, f: (s: TaskStep) => TaskStep | null) => setProp((p) => p && { ...p, steps: p.steps.flatMap((s) => (s.id === id ? f(s) ?? [] : [s])) });
  const addDraft = () => {
    const t = add.trim();
    if (!t || (prop?.steps.length ?? 0) >= MAX) return;
    setProp((p) => p && { ...p, steps: [...p.steps, { id: newId(), title: t.slice(0, 200), done: false }] });
    setAdd("");
  };

  return (
    <section className="np-tp-steps" aria-label="Schritte">
      <h3>Schritte{prog && <span className="np-tp-cnt" aria-label={`${prog.done} von ${prog.total} erledigt`}> {prog.label}</span>}</h3>
      {prog && <span className="np-tp-bar" role="img" aria-label={`Fortschritt ${prog.label}`}><i style={{ width: `${Math.round(prog.ratio * 100)}%` }} /></span>}
      {steps.length > 0 && (
        <ul className="np-tp-list">
          {steps.map((s) => (
            <li key={s.id} data-done={s.done}>
              <label><input type="checkbox" checked={s.done} disabled={busy || locked} onChange={() => void toggle(s)} aria-label={`Schritt erledigt: ${s.title}`} /> <span>{s.title}</span></label>
              {s.taskId ? <span className="np-tp-link" title="Als Unteraufgabe angelegt">Aufgabe</span>
                : !locked && <button type="button" className="np-tp-mini" disabled={busy} onClick={() => void asTask(s)} aria-label={`Als Aufgabe anlegen: ${s.title}`}>Als Aufgabe</button>}
            </li>
          ))}
        </ul>
      )}
      {!prop && !locked && <div className="np-ab-acts"><button type="button" className="btn ghost" disabled={busy} onClick={() => void plan()}>{busy ? "Zerlege …" : "In Schritte zerlegen"}</button></div>}
      {prop && (
        <div className="np-tp-prop" role="group" aria-label="Vorschlag für Schritte">
          <p className="np-ab-dim">{prop.source === "claude" ? "Vorschlag von Claude" : "Lokaler Vorschlag (ohne KI)"} · noch nicht gespeichert{steps.length ? " · ersetzt die bisherigen Schritte" : ""}</p>
          <ol>
            {prop.steps.map((s, i) => (
              <li key={s.id}>
                <input value={s.title} maxLength={200} aria-label={`Schritt ${i + 1}`} onChange={(e) => edit(s.id, (x) => ({ ...x, title: e.target.value }))} />
                <button type="button" className="np-tp-mini" onClick={() => edit(s.id, () => null)} aria-label={`Schritt ${i + 1} löschen`}>×</button>
              </li>
            ))}
          </ol>
          <div className="np-tp-addrow">
            <input value={add} maxLength={200} placeholder="Schritt hinzufügen …" aria-label="Schritt hinzufügen" onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addDraft(); } }} />
            <button type="button" className="btn ghost" disabled={!add.trim() || prop.steps.length >= MAX} onClick={addDraft}>Hinzufügen</button>
          </div>
          <div className="np-ab-acts">
            <button type="button" className="btn" disabled={busy || !prop.steps.some((s) => s.title.trim())} onClick={() => void apply()}>Übernehmen</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { setProp(null); setErr(null); }}>Verwerfen</button>
          </div>
        </div>
      )}
      {err && <p className="np-ab-msg err" role="alert">{err}</p>}
    </section>
  );
}
