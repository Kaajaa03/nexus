import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { runsApi } from "../api";
import { pcPost, usePaperclip, type PcOverview } from "./pc";
import { colors, usePal } from "./pal";
import { decay } from "./nachleuchten";
import IssueThread from "./IssueThread";
import Timeline from "./Timeline";
import { age, buildCards, canCreate, counts, filterCards, FILTERS, folderName, LANES, RUN_STATUS, runAgeSeconds, TEMPLATES, workLine, type Card, type Filter, type Lane, type NexusRunLike } from "./auftragsbuch";
import { NOTIFY_KEY, PARALLEL_STEPS, parallelLabel, workApi, workBlock, markGone, type WorkOptions, type WorkPreview } from "./work";
import WorkCrew from "./WorkCrew";
import WorkBox from "./WorkBox";
import WorkChat from "./WorkChat";
import Suggestions from "./Suggestions";
import Agents from "./Agents";
import "./np-work.css";
import "./np-tp.css";
import "./np-quickadd.css";
import { dueLabel, parseQuickAdd, quickPreview, REPEATS, type Repeat } from "./quick-add";
import Steps from "./Steps";
import { dueInfo, orderCards, PRIOS, stepProgress, type Prio } from "./task-order";
import SkillCatalog from "./SkillCatalog";
import { SKILL_DRAFT_KEY, skillJobDraft, skillsApi, type SkillInfo, type SkillMatch } from "./skills";
import { depChip, issueDeps, type DepRef, type Deps } from "./deps";
import type { Task } from "./types";
import { boardAction, stepCard, TYPING_SELECTOR } from "./board-keys";
import { DAILY_LOG_TIP, dailyLogApi, inProject, matchProject, projectsApi, type DailyLogState, type ProjectInfo } from "./projects";
import "./np-projects.css";

type Msg = { ok: boolean; text: string } | null;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const LANES_FOR: Record<Filter, Lane[]> = { alle: ["offen", "arbeit", "pruefen", "erledigt"], agents: ["offen", "arbeit", "pruefen"], blockiert: ["arbeit"], erledigt: ["erledigt"] };
const DONE_MAX = 25;
const localIso = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** Hinweis nach Erledigt einer wiederkehrenden Aufgabe (der Server legt die Folgeaufgabe an). */
const nextNote = (t: { repeat?: string; repeatNext?: string } | null | undefined, was?: string) => (t?.repeat ?? was) && t?.repeatNext ? ` Nächste am ${dueLabel(t.repeatNext)} angelegt.` : "";
function RepeatSelect({ value, onChange, disabled }: { value: Repeat | ""; onChange: (v: Repeat | "") => void; disabled?: boolean }) {
  return <select aria-label="Wiederholen" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Repeat | "")}><option value="">nie</option>{REPEATS.map((r) => <option key={r} value={r}>{r}</option>)}</select>;
}

/**
 * Tab Arbeit: Aufgaben anlegen (Vorschau Agent · Ordner, Vorlagen), Board Offen · Läuft · Prüfen · Erledigt mit Filter und Suche,
 * rechts die Mannschaft (wer arbeitet woran) oder das Detail einer Karte. „Starten“ lässt einen lokalen Claude-Code-Agent die Aufgabe
 * abarbeiten (server/src/work-runner.ts); mit Paperclip kann sie stattdessen an die VM gehen. Erledigt nur mit Nachweis.
 */
export default function Tasks({ onOpenNote, focus = null, onFocused }: { onOpenNote: (p: string, quote?: string) => void; focus?: string | null; onFocused?: () => void }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [protokoll, setProtokoll] = useState<NexusRunLike[]>([]);
  const { ov, reload: reloadPc } = usePaperclip(true);
  const [filter, setFilter] = useState<Filter>("alle");
  const [q, setQ] = useState("");
  const [notify, setNotify] = useState(() => typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem(NOTIFY_KEY) === "1");
  const toggleNotify = async () => {
    if (notify) { localStorage.setItem(NOTIFY_KEY, "0"); setNotify(false); return; }
    const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (p !== "granted") { setMsg({ ok: false, text: "Benachrichtigungen sind im Browser blockiert. In den Website-Einstellungen für NEXUS erlauben." }); return; }
    localStorage.setItem(NOTIFY_KEY, "1"); setNotify(true);
  };
  const [sel, setSel] = useState<string | null>(focus ? `t:${focus}` : null);
  // Aus der Halle („Aufgabe öffnen“): genau diese Aufgabe aufklappen
  useEffect(() => { if (focus) { setSel(`t:${focus}`); onFocused?.(); } }, [focus, onFocused]);
  const [ev, setEv] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [newPrio, setNewPrio] = useState<Prio | null>(null); // null = nicht von Hand gesetzt: Schnell-Anlegen/Standard gilt
  const [newDue, setNewDue] = useState<string | null>(null);
  const [newRepeat, setNewRepeat] = useState<Repeat | "" | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const qa = useMemo(() => parseQuickAdd(title, localIso(now)), [title, now]);
  const [refresh, setRefresh] = useState(0);
  const [opts, setOpts] = useState<WorkOptions | null>(null);
  const [wp, setWp] = useState<WorkPreview | null>(null);
  const [stats, setStats] = useState(false);
  const [skills, setSkills] = useState<SkillInfo[] | null>(null);
  const [catalog, setCatalog] = useState(false);
  const [sk, setSk] = useState<SkillMatch | null | undefined>(undefined); // undefined = prüft noch
  const [busyCard, setBusyCard] = useState<string | null>(null);
  const [dirtyCard, setDirtyCard] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const detailRef = useRef<HTMLElement>(null);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [projFilter, setProjFilter] = useState("");
  const [dailyLog, setDailyLog] = useState<DailyLogState | null>(null);
  const pal = colors(); void usePal();
  useEffect(() => { void projectsApi.list().then(setProjects); void dailyLogApi.get().then(setDailyLog); }, []);
  const toggleDailyLog = async () => {
    if (!dailyLog || !dailyLog.writable) return;
    const next = !dailyLog.on;
    setDailyLog({ ...dailyLog, on: next });
    const r = await dailyLogApi.set(next);
    if (r) setDailyLog(r); else { setDailyLog(dailyLog); setMsg({ ok: false, text: "Daily-Log konnte nicht umgeschaltet werden." }); }
  };

  const load = useCallback(async () => {
    try { setTasks(await runsApi.tasks() as unknown as Task[]); } catch { setTasks((t) => t ?? []); }
    try { setProtokoll(await runsApi.list() as unknown as NexusRunLike[]); } catch { setProtokoll((p) => p); }
    const o = await workApi.options(); if (o) setOpts(o);
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    const iv = setInterval(() => void load(), 4000); // Läufe ändern sich schnell: alle 4 s
    const clock = setInterval(() => setNow(Date.now()), 5000);
    return () => { clearTimeout(t); clearInterval(iv); clearInterval(clock); };
  }, [load]);

  // Vorschau Agent · Ordner für den lokalen Lauf (aus Titel und Beschreibung, entprellt)
  useEffect(() => {
    if (!canCreate(qa.title)) { setWp(null); return; }
    let live = true;
    const t = setTimeout(async () => { const p = await workApi.preview(`${qa.title}\n${desc.trim()}`); if (live) setWp(p); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [qa.title, desc]);
  // Passender Skill (gleiche Logik wie beim Anlegen auf dem Server)
  useEffect(() => {
    if (!canCreate(qa.title)) { setSk(undefined); return; }
    let live = true;
    setSk(undefined);
    const t = setTimeout(async () => { const m = await skillsApi.match(qa.title, desc.trim()); if (live) setSk(m); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [qa.title, desc]);
  useEffect(() => { void skillsApi.list().then(setSkills); }, [catalog]);
  useEffect(() => { setEv(null); }, [sel]);

  const connected = !!ov?.status.connected;
  const cards = useMemo(() => buildCards(tasks ?? [], connected ? ov : null, protokoll), [tasks, ov, connected, protokoll]);
  const projectOf = useMemo(() => new Map((tasks ?? []).map((t) => [t.id, t.project])), [tasks]);
  const shown = useMemo(() => filterCards(cards, filter, q).filter((c) => !projFilter || (c.kind === "task" && !c.issueId && inProject(projectOf.get(c.id), projFilter))), [cards, filter, q, projFilter, projectOf]);
  const projNames = useMemo(() => [...new Set([...projects.map((p) => p.name), ...(tasks ?? []).map((t) => t.project).filter((x): x is string => !!x)])].sort((a, b) => a.localeCompare(b, "de")), [projects, tasks]);
  const projMatch = useMemo(() => (canCreate(qa.title) ? matchProject(`${qa.title} ${desc}`, projects) : null), [qa.title, desc, projects]);
  const cnt = counts(cards);
  const cur = cards.find((c) => c.key === sel) ?? null;
  const curTask = cur?.kind === "task" ? (tasks ?? []).find((t) => t.id === cur.id) ?? null : null;
  // Abhängigkeiten (NEX-75): Eltern-Issue, Blockierer, Teil-Tickets — nur mit verbundener Paperclip-Liste.
  // Lokale Aufgabe: großes Chat-Panel statt Detail (Paperclip-Issues behalten das Detail)
  const chatOpen = !!(cur && curTask && cur.kind === "task" && !cur.issueId);
  const deps = useMemo(() => new Map(cards.map((c) => [c.key, issueDeps(c, cards, connected ? ov?.issues ?? [] : [])])), [cards, ov, connected]);

  const changed = useCallback((m: Msg) => { setMsg(m); setRefresh((n) => n + 1); void load(); void reloadPc(); }, [load, reloadPc]);

  /** Skill-Katalog → Aufgabe mit gesetztem Skill anlegen (ohne Start). */
  const skillTask = async (s: SkillInfo) => {
    try {
      const t = await runsApi.addTask(`Skill „${s.name}“ ausführen`, s.description.slice(0, 300), false, s.name);
      setCatalog(false); setSel(`t:${t.id}`); setMsg({ ok: true, text: `Angelegt: „${t.title}“ mit Skill „${s.name}“. „Starten“ gibt sie einem Agent.` }); void load();
    } catch (e) { setMsg({ ok: false, text: errText(e) }); }
  };
  /** Skill-Katalog → Entwurf in Automationen (nicht gespeichert; Freigabe vor dem Agent). */
  const skillJob = (s: SkillInfo) => {
    try { sessionStorage.setItem(SKILL_DRAFT_KEY, JSON.stringify(skillJobDraft(s.name))); } catch { /* ohne sessionStorage kein Entwurf */ }
    location.hash = "#automationen";
  };
  const applyTemplate = (id: string) => {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setTitle(t.title); setDesc(t.description); setMsg(null);
    requestAnimationFrame(() => { const el = titleRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  };
  const create = async (startNow = false) => {
    if (!canCreate(qa.title)) return;
    try {
      const t = await runsApi.addTask(qa.title, desc.trim(), false, undefined, { prio: newPrio ?? qa.prio ?? "mittel", due: newDue ?? qa.due ?? "", repeat: newRepeat ?? qa.repeat ?? "" });
      setTitle(""); setDesc(""); setNewPrio(null); setNewDue(null); setNewRepeat(null);
      if (!startNow) { setMsg({ ok: true, text: `Angelegt: „${t.title}“. „Starten“ gibt sie ${wp?.agent ?? "einem Agent"}.` }); setSel(`t:${t.id}`); void load(); return; }
      const r = await workApi.start(t.id, {});
      if (r.ok) setMsg({ ok: true, text: `Gestartet: „${t.title}“ → ${r.task.work?.agent ?? "Claude"} in ${folderName(r.task.work?.cwd ?? "")}${r.task.work?.state === "wartet" ? " (wartet auf freien Platz)" : ""}.` });
      else { setMsg({ ok: false, text: `Angelegt, aber nicht gestartet: ${r.error}` }); if (r.dirty) setDirtyCard(t.id); setSel(`t:${t.id}`); }
      void load();
    } catch (e) { setMsg({ ok: false, text: errText(e) }); }
  };
  /** Schnellaktion auf der Karte: Starten (zweistufig bei offenen Änderungen), Abbrechen, Erledigt mit Ergebnis als Nachweis. */
  const quick = async (t: Task, act: "start" | "cancel" | "done") => {
    if (busyCard) return;
    setBusyCard(t.id);
    try {
      if (act === "done") { const r = await runsApi.patchTask(t.id, { status: "erledigt", evidence: (t.work?.result ?? "").trim().slice(0, 2000) || "Agent-Lauf geprüft" }); changed({ ok: true, text: `Erledigt: „${t.title}“ (Ergebnis des Agents als Nachweis).${nextNote(r, t.repeat)}` }); return; }
      const r = act === "cancel" ? await workApi.cancel(t.id) : await workApi.start(t.id, { confirmDirty: dirtyCard === t.id });
      if (r.ok) { setDirtyCard(null); changed(act === "cancel" ? { ok: true, text: `Abgebrochen: „${t.title}“.` } : null); }
      else if (r.dirty) { setDirtyCard(t.id); setMsg({ ok: false, text: `${folderName(t.work?.cwd ?? r.error)}: Ordner hat offene Änderungen. Nochmal „Trotzdem starten“ klicken, wenn das in Ordnung ist.` }); }
      else setMsg({ ok: false, text: r.error });
    } catch (e) { setMsg({ ok: false, text: errText(e) }); }
    finally { setBusyCard(null); }
  };

  const drop = async (lane: Lane) => {
    const t = (tasks ?? []).find((x) => x.id === drag);
    setDrag(null);
    if (!t || t.delegation || lane === "pruefen" || t.work?.state === "läuft" || t.work?.state === "wartet") return;
    const status = lane === "arbeit" ? "in Arbeit" : lane;
    if (status === t.status) return;
    if (status === "erledigt" && !t.evidence?.trim()) { setSel(`t:${t.id}`); requestAnimationFrame(() => setEv("")); return; }
    try { const r = await runsApi.patchTask(t.id, { status }); changed(status === "erledigt" && nextNote(r, t.repeat) ? { ok: true, text: `Erledigt: „${t.title}“.${nextNote(r, t.repeat)}` } : null); } catch (e) { setMsg({ ok: false, text: errText(e) }); }
  };

  /** Schnellaktion der Karte (Button und Taste S nutzen dieselbe Logik). */
  const actOf = (c: Card) => {
    const t = c.kind === "task" && !c.issueId ? (tasks ?? []).find((x) => x.id === c.id) ?? null : null;
    const st = c.work?.state;
    const act: { k: "start" | "cancel" | "done"; label: string } | null = !t ? null
      : c.lane === "offen" ? { k: "start", label: dirtyCard === t.id ? "Trotzdem starten" : st === "fehler" || st === "abgebrochen" ? "Erneut starten" : "Starten" }
      : c.lane === "arbeit" && (st === "läuft" || st === "wartet") ? { k: "cancel", label: "Abbrechen" }
      : c.lane === "pruefen" && st === "fertig" ? { k: "done", label: "Erledigt" } : null;
    return { t, act };
  };
  const cardEl = (c: Card) => {
    const { t, act } = actOf(c);
    return (
      <div key={c.key} className="np-wk-cw" data-lane={c.lane}>
        {cardBtn(c)}
        {act && t && <button className={`np-wk-q k-${act.k}${dirtyCard === t.id ? " sure" : ""}`} disabled={busyCard === t.id || (act.k === "start" && !!workBlock(opts))}
          title={act.k === "start" ? workBlock(opts) ?? undefined : undefined}
          onClick={() => void quick(t, act.k)} aria-label={`${act.label}: ${c.title}`}>{busyCard === t.id ? "…" : act.label}</button>}
      </div>
    );
  };
  const cardBtn = (c: Card) => {
    const g = c.run ? runAgeSeconds(c.run, now) : null;
    const dep = depChip(deps.get(c.key) ?? { parent: null, blockers: [], kids: [] });
    const on = sel === c.key;
    const due = dueInfo(c.due, now);
    const prog = stepProgress(c.steps);
    const local = c.kind === "task" && !c.ident;
    const tk = local ? (tasks ?? []).find((x) => x.id === c.id) : undefined;
    return (
      <button className={`np-ab-card${on ? " sel" : ""}${c.blocked ? " blocked" : ""}`} data-key={c.key} data-lane={c.lane} data-kind={c.kind} aria-pressed={on}
        aria-label={`${c.title}, ${c.status}${c.agent ? `, bei ${c.agent}` : ""}: Details zeigen`}
        onClick={() => setSel((p) => (p === c.key ? null : c.key))}
        draggable={local} onDragStart={local ? () => setDrag(c.id) : undefined} onDragEnd={() => setDrag(null)}>
        <span className="np-ab-rev" title={`Revisionsstand ${c.rev}: ${c.revN} Nachträge`}>{c.rev}</span>
        <span className="np-ab-body">
          <span className="np-ab-tt">{c.title}</span>
          <span className="np-ab-meta">
            <span className="np-ab-st">{c.status}</span>
            <span className="np-ab-ag" title={c.model ? `Werkstoff (Modell): ${c.model}` : c.agent ? "Modell unbekannt" : "lokale Aufgabe"}>{c.ident ? `${c.ident} · ` : ""}{c.agent ?? "Nutzer"}{c.model ? <em> · {c.model}</em> : null}</span>
            <span className="np-ab-age" title={`angelegt ${new Date(c.created || now).toLocaleString("de-DE")}`}>{c.created ? age(c.created, now) : "–"}</span>
            {tk?.skill && <span className="np-sk-chip" title={tk.skillWhy ?? "Skill für den Lauf"}>Skill: {tk.skill}</span>}
            {tk?.project && <span className="np-pj-chip" title={tk.projectWhy ? `Projekt ${tk.project}: ${tk.projectWhy}` : `Projekt ${tk.project}`}>{tk.project}</span>}
            {c.evidence && <span className="np-ab-nw" title={`Nachweis: ${c.evidence}`}>Nachweis</span>}
            {dep && <span className="np-ab-dep" title={`Abhängigkeit: ${dep}`}>{dep}</span>}
            {c.blocked && <span className="np-wk-mark bad">blockiert</span>}
            {c.prio && c.prio !== "mittel" && c.lane !== "erledigt" && <span className="np-tp-prio" data-prio={c.prio} title={`Priorität ${c.prio}`}>{c.prio === "hoch" ? "▲ hoch" : "▽ niedrig"}</span>}
            {c.repeat && <span className="np-qa-rep" title={`Wiederholt sich ${c.repeat}`}>↻ {c.repeat}</span>}
            {due && c.lane !== "erledigt" && <span className="np-tp-due" data-today={due.today} data-overdue={due.overdue} title={`Fällig am ${c.due}`}>{due.text}</span>}
          </span>
          {prog && <span className="np-tp-bar-row"><span className="np-tp-bar" role="img" aria-label={`Fortschritt ${prog.label}`}><i style={{ width: `${Math.round(prog.ratio * 100)}%` }} /></span><span>{prog.label}</span></span>}
          {c.work && <span className="np-wk-cl" data-state={c.work.state} title={c.work.cwd}><b>{folderName(c.work.cwd)}</b> · {workLine(c.work)}</span>}
          {c.run && (
            <span className="np-ab-run" data-run={c.run.status}>
              <i style={{ background: g !== null ? decay(g, pal).color : pal.nl }} aria-hidden="true" />
              Lauf {RUN_STATUS[c.run.status] ?? c.run.status}{g ? ` · vor ${age(now - g * 1000, now)}` : ""}
            </span>
          )}
        </span>
      </button>
    );
  };

  const board = useMemo(() => LANES.filter((l) => LANES_FOR[filter].includes(l.id)).map((l) => {
    const inLane = shown.filter((c) => c.lane === l.id);
    const list = l.id === "erledigt" ? inLane : orderCards(inLane, now);
    return { l, list, vis: l.id === "erledigt" ? list.slice(0, DONE_MAX) : list };
  }), [shown, filter, now]);

  // Board per Tastatur (reine Logik: board-keys.ts). Der Handler liest über kb stets den aktuellen Stand.
  const kb = useRef({ order: [] as string[], sel, cur, curTask, actOf, quick, busyCard, opts, connected, catalog });
  kb.current = { order: board.flatMap((b) => b.vis.map((c) => c.key)), sel, cur, curTask, actOf, quick, busyCard, opts, connected, catalog };
  const fromKey = useRef(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const k = kb.current;
      const inDetail = !!t?.closest(".np-ab-detail");
      if (inDetail && (e.key === "ArrowDown" || e.key === "ArrowUp")) return; // Pfeile scrollen dort
      const a = boardAction(e, { typing: !!t?.closest(TYPING_SELECTOR), dialog: k.catalog || !!document.querySelector("[role=dialog]"), onButton: !!t?.closest("button, a, summary") });
      if (!a) return;
      if (a === "next" || a === "prev") {
        const to = stepCard(k.order, k.sel, a === "next" ? 1 : -1);
        if (!to) return;
        e.preventDefault(); fromKey.current = true; setSel(to);
      } else if (a === "detail") {
        if (!k.sel) return;
        e.preventDefault(); detailRef.current?.focus();
      } else if (a === "done") {
        if (!k.cur || k.cur.lane === "erledigt" || (k.cur.issueId && !k.connected)) return;
        e.preventDefault(); setEv("");
      } else if (a === "start") {
        if (!k.cur) return;
        const { t: tk, act } = k.actOf(k.cur);
        if (!tk || act?.k !== "start" || k.busyCard || workBlock(k.opts)) return;
        e.preventDefault(); void k.quick(tk, "start");
      } else if (a === "search") {
        if (!searchRef.current) return;
        e.preventDefault(); // „f“ = finden; „/“ bleibt app-weit der Befehlszeile
        searchRef.current?.focus(); searchRef.current?.select();
      }
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, []);
  useEffect(() => {
    if (!fromKey.current || !sel) return;
    fromKey.current = false;
    document.querySelector<HTMLElement>(`.np-ab-card[data-key="${CSS.escape(sel)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  if (!tasks) return <div className="tkw np-ab"><p className="lab">Lädt …</p></div>;
  return (
    <div className="tkw np-ab">
      <section className="ag-bar" aria-label="Lage">
        {LANES.map((l) => <div key={l.id} className={l.id === "arbeit" && cnt.arbeit ? "hot" : ""}><b>{cnt[l.id]}</b><span className="lab">{l.label}</span></div>)}
        <div className={cnt.blockiert ? "bad" : ""}><b>{cnt.blockiert}</b><span className="lab">blockiert</span></div>
        <div className="np-wk-par" role="group" aria-label="Agents gleichzeitig">
          <span className="lab">gleichzeitig</span>
          {PARALLEL_STEPS.map((n) => <button key={n} aria-pressed={opts?.maxParallel === n} disabled={!opts} title={n === 0 ? "unbegrenzt" : `höchstens ${n}`}
            onClick={async () => { const v = await workApi.setParallel(n); if (v !== null) setOpts((o) => (o ? { ...o, maxParallel: v } : o)); }}>{parallelLabel(n)}</button>)}
        </div>
        <button type="button" className="np-wk-bell" aria-pressed={notify} title={typeof Notification === "undefined" ? "Dieser Browser kann keine Benachrichtigungen" : notify ? "Meldet fertige und fehlgeschlagene Agent-Läufe als Desktop-Benachrichtigung" : "Desktop-Benachrichtigung, wenn ein Agent fertig ist"}
          disabled={typeof Notification === "undefined"} onClick={() => void toggleNotify()}>{notify ? "Melden: an" : "Melden: aus"}</button>
        <button type="button" className="np-wk-bell np-pj-dl" aria-pressed={!!dailyLog?.on} data-writable={dailyLog ? String(dailyLog.writable) : ""}
          title={!dailyLog ? "Daily-Log-Einstellung nicht erreichbar" : !dailyLog.writable ? "Gesperrt: Vault ist schreibgeschützt. Freischalten mit vaultWrite: true in nexus.config.json (oder NEXUS_VAULT_WRITE=1)." : DAILY_LOG_TIP}
          disabled={!dailyLog || !dailyLog.writable} onClick={() => void toggleDailyLog()}>{dailyLog && !dailyLog.writable ? "Daily-Log: gesperrt" : dailyLog?.on ? "Daily-Log: an" : "Daily-Log: aus"}</button>
        <button type="button" className="np-sk-open" aria-pressed={catalog} aria-expanded={catalog} title="Installierte Skills ansehen, als Aufgabe oder Hintergrund-Job übernehmen" onClick={() => setCatalog((v) => !v)}>Skills{skills ? ` · ${skills.length}` : ""}</button>
        <span className="lab end">{workBlock(opts) ? `${workBlock(opts)} · lokale Agents aus` : `lokal: ${opts?.agents.length ?? "–"} Agents · Modus ${opts?.permissionMode ?? "–"}`} · {ov === null ? "VM prüft …" : connected ? `VM: Paperclip ${ov.status.version ?? ""}` : "VM nicht erreichbar"}</span>
      </section>

      <form className="tk-add np-ab-new np-qa-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <div className="np-ab-row">
          <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Neue Aufgabe … z. B. „Backup prüfen !hoch bis freitag wöchentlich“" aria-label="Neue Aufgabe" maxLength={300} />
          <button className="btn ghost" disabled={!canCreate(qa.title)}>Anlegen</button>
          <button type="button" className="btn" disabled={!canCreate(qa.title) || !!workBlock(opts)} onClick={() => void create(true)}>Anlegen + Starten</button>
        </div>
        {qa.tokens.length > 0 && <p className="np-qa-prev" aria-live="polite">{quickPreview(qa)}</p>}
        <div className="np-tp-fields np-qa-fields">
          <div className="np-ab-tpl" role="group" aria-label="Vorlagen">
            <span className="np-ab-cap">Vorlage</span>
            {TEMPLATES.map((t) => <button type="button" key={t.id} onClick={() => applyTemplate(t.id)}>{t.label}</button>)}
          </div>
          <label>Priorität <select aria-label="Priorität" value={newPrio ?? qa.prio ?? "mittel"} onChange={(e) => setNewPrio(e.target.value as Prio)}>{PRIOS.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
          <label>Fällig <input type="date" aria-label="Fällig am" value={newDue ?? qa.due ?? ""} onChange={(e) => setNewDue(e.target.value)} /></label>
          <label>Wiederholen <RepeatSelect value={newRepeat ?? qa.repeat ?? ""} onChange={setNewRepeat} /></label>
        </div>
        <textarea className="np-qa-desc" rows={1} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Beschreibung (optional): was genau, was nicht anfassen" aria-label="Beschreibung der Aufgabe" maxLength={2000} />
        <div className="np-qa-info">
          <p id="np-ab-route" className="np-ab-route" aria-live="polite" data-agent={wp?.agent ?? ""}>
            {!title.trim() ? "Vorschau: Titel tippen oder Vorlage wählen. Agent und Ordner wählt NEXUS selbst." : !canCreate(qa.title) ? "Titel ergänzen (mind. 3 Zeichen, mehr als der Vorlagen-Anfang)." : !wp ? "Vorschau wird geprüft …" : (
              <>→ <b>{wp.agent ?? "Claude (ohne Agent-Profil)"}</b> in <b title={wp.cwd ?? ""}>{wp.cwd ? folderName(wp.cwd) : "–"}</b><span className="np-ab-dim"> · {wp.agentWhy} · {wp.cwdWhy}</span>{wp.dirty && <em className="np-wk-dirty"> · Ordner hat offene Änderungen</em>}</>
            )}
          </p>
          <p className="np-pj-prev" aria-live="polite" data-project={projMatch?.name ?? ""}>{!canCreate(qa.title) ? "Projekt: wird nach dem Titel gewählt." : projMatch ? <>Projekt: <b>{projMatch.name}</b><span className="np-ab-dim"> · {projMatch.why}</span></> : "Projekt: keins (kein Stichwort passt)."}</p>
          <p className="np-sk-prev" aria-live="polite" data-skill={sk?.name ?? ""}>{!canCreate(qa.title) ? "Passender Skill: wird nach dem Titel gewählt." : sk === undefined ? "Passender Skill: wird geprüft …" : sk ? <>Passender Skill: <b>{sk.name}</b><span className="np-ab-dim"> · {sk.why}</span></> : "Passender Skill: keiner (kein Stichwort passt)."}</p>
          </div>
      </form>
      {msg && <p className={`np-ab-msg${msg.ok ? "" : " err"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}

      <Suggestions reloadKey={refresh} onOpenNote={onOpenNote} onAccepted={(t) => { setMsg({ ok: true, text: `Übernommen: „${t.title}“ liegt in Offen (nicht gestartet).` }); void load(); }} />

      <div className="np-ab-tools">
        <div className="np-ab-filter" role="group" aria-label="Filter">
          {FILTERS.map((f) => <button key={f.id} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
        </div>
        <label className="np-pj-filter">Projekt
          <select aria-label="Nach Projekt filtern" value={projFilter} onChange={(e) => setProjFilter(e.target.value)}>
            <option value="">alle Projekte</option>
            {projNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suchen: Titel, NEX-…, Agent" aria-label="Aufgaben durchsuchen" />
        <span className="np-ab-cap">{shown.length} von {cards.length}</span>
      </div>

      <div className={`np-ab-grid${chatOpen ? " chat" : ""}`}>
        <div className={`np-ab-board n${board.length}`}>
          {board.map(({ l, list, vis }) => {
            return (
              <section key={l.id} className={`np-ab-lane${drag && l.id !== "pruefen" ? " drop" : ""}`} data-lane={l.id} aria-label={l.label}
                onDragOver={(e) => { if (l.id !== "pruefen") e.preventDefault(); }} onDrop={() => void drop(l.id)}>
                <h2>{l.label} <span>{list.length}</span></h2>
                {list.length === 0 && <p className="np-ab-dim">{filter === "blockiert" ? "Nichts blockiert." : q || projFilter || filter !== "alle" ? "Kein Treffer." : l.id === "pruefen" ? "Fertige Läufe landen hier." : "Leer."}</p>}
                {vis.map(cardEl)}
                {list.length > vis.length && <p className="np-ab-dim">+ {list.length - vis.length} ältere (Suche nutzen)</p>}
              </section>
            );
          })}
        </div>
        <aside className="np-ab-detail" aria-label="Aufgabe im Detail" tabIndex={-1} ref={detailRef}>
          {cur ? (() => {
            const detail = (embedded: boolean) => (
              <Detail key={cur.key} card={cur} task={curTask} ov={ov} connected={connected} now={now} refresh={refresh} ev={ev} setEv={setEv} dep={deps.get(cur.key) ?? null} opts={opts} skills={skills} projects={projNames} embedded={embedded}
                onOpenNote={onOpenNote} onChanged={changed} onGoto={(k) => setSel(k)} onClose={() => setSel(null)} onDeleted={() => setSel(null)} />
            );
            return chatOpen && curTask
              ? <WorkChat key={cur.key} task={curTask} opts={opts} now={now} onChanged={changed} onClose={() => setSel(null)}>{detail(true)}</WorkChat>
              : detail(false);
          })() : (
            <WorkCrew tasks={tasks} opts={opts} ov={ov} onSelect={(id) => setSel(`t:${id}`)} onStats={() => setStats(true)} />
          )}
        </aside>
      </div>
      {catalog && <SkillCatalog skills={skills} onClose={() => setCatalog(false)} onTask={skillTask} onJob={skillJob} />}
      {stats && (
        <section className="np-wk-statsec" aria-label="Statistik und Agent-Details">
          <header><h2>STATISTIK & AGENT-DETAILS</h2><button className="btn ghost" onClick={() => setStats(false)}>Schließen</button></header>
          <Agents />
        </section>
      )}
    </div>
  );
}

/** Ein Ticket in der Abhängigkeitsliste: als Karte wählbar (springt ins Detail), sonst nur Status im Klartext. */
function DepItem({ r, onGoto }: { r: DepRef; onGoto: (k: string) => void }) {
  const body = <>
    <b>{r.ident ?? "Ticket"}</b> <span className="np-ab-dim">{r.status ?? "?"}</span>
  </>;
  return r.key
    ? <button className="np-ab-deplink" title={r.title} onClick={() => onGoto(r.key!)}>{body}</button>
    : <span className="np-ab-depdead" title={`${r.title} (nicht mehr im Buch)`}>{body}</span>;
}

/** Detail rechts: Kopf, Herkunft, Nachweis, Verlauf (Nachträge + Paperclip-Thread), Abhängigkeiten, Aktionen über die bestehenden Endpoints. */
function Detail({ card, task, ov, connected, now, refresh, ev, setEv, dep, opts, skills, projects, embedded = false, onOpenNote, onChanged, onGoto, onClose, onDeleted }: {
  card: Card; task: Task | null; ov: PcOverview | null; connected: boolean; now: number; refresh: number; ev: string | null; setEv: (v: string | null) => void; dep: Deps | null; opts: WorkOptions | null; skills: SkillInfo[] | null; projects: string[]; embedded?: boolean;
  onOpenNote: (p: string, quote?: string) => void; onChanged: (m: Msg) => void; onGoto: (k: string) => void; onClose: () => void; onDeleted: () => void;
}) {
  const [text, setText] = useState("");
  const [sure, setSure] = useState<"reject" | "cancel" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const pal = colors();
  const remote = !!card.issueId; // delegiert oder Paperclip-Issue: Paperclip entscheidet
  const can = !remote || connected;
  const done = card.lane === "erledigt";
  const agents = (ov?.agents ?? []).filter((a) => a.status !== "terminated");

  const run = async (f: () => Promise<Msg>) => {
    if (busy) return;
    setBusy(true);
    try { const m = await f(); onChanged(m); if (m?.ok) { setText(""); setSure(null); } }
    catch (e) { onChanged({ ok: false, text: errText(e) }); }
    finally { setBusy(false); }
  };
  const operate = async (body: { status?: string; comment?: string }, ok: string): Promise<Msg> => {
    const r = await pcPost(`/api/paperclip/issues/${card.issueId}/operate`, body);
    return r.ok ? { ok: true, text: ok } : { ok: false, text: String(r.data.error ?? "Fehlgeschlagen.") };
  };
  const twoStep = (k: "reject" | "cancel" | "delete", f: () => Promise<Msg>) => { if (sure !== k) { setSure(k); return; } void run(f); };

  // Kommentieren = wecken: lokale Aufgabe speichert den Nachtrag, delegierte leiten ihn an den Agent weiter (erledigte werden neu geöffnet).
  const comment = () => run(async () => {
    const c = text.trim();
    if (task) { const r = await runsApi.patchTask(task.id, { comment: c }); return { ok: true, text: r.hinweis ?? "Kommentar gespeichert." }; }
    return operate({ comment: c }, "Kommentar an den Agent gesendet.");
  });
  const reject = () => twoStep("reject", async () => {
    const c = text.trim();
    if (remote) return operate({ status: "todo", ...(c ? { comment: `Zurückgewiesen: ${c}` } : {}) }, "Zurück an den Agent: das Issue ist wieder offen.");
    await runsApi.patchTask(task!.id, { status: "offen", ...(c ? { comment: c } : {}) });
    return { ok: true, text: "Zurückgewiesen: die Aufgabe ist wieder offen." };
  });
  const finish = () => run(async () => {
    const e = (ev ?? "").trim();
    if (!e) return { ok: false, text: "Erledigt nur mit Nachweis." };
    if (remote) return operate({ status: "done", comment: `Nachweis: ${e}` }, "Als erledigt gemeldet; die Karte folgt dem Issue mit dem Nachweis.");
    const r = await runsApi.patchTask(task!.id, { status: "erledigt", evidence: e });
    setEv(null);
    return { ok: true, text: `Erledigt mit Nachweis.${nextNote(r, task!.repeat)}` };
  });
  const cancel = () => twoStep("cancel", () => operate({ status: "cancelled", ...(text.trim() ? { comment: text.trim() } : {}) }, "Abgebrochen: der Agent bearbeitet die Aufgabe nicht weiter."));
  const del = () => twoStep("delete", async () => { markGone(task!.id); await runsApi.deleteTask(task!.id); onDeleted(); return { ok: true, text: `Gelöscht: „${task!.title}“.` }; });
  const rename = () => run(async () => { await runsApi.patchTask(task!.id, { title: (edit ?? "").trim() }); setEdit(null); return null; });
  const delegate = async (agentId: string) => {
    const a = agents.find((x) => x.id === agentId);
    if (!a || !task || !confirm(`„${task.title}“ an ${a.name} übergeben? Es entsteht ein Issue in Paperclip; der Agent arbeitet und berichtet im Verlauf.`)) return;
    await run(async () => {
      const r = await fetch(`/api/tasks/${task.id}/delegate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ assigneeAgentId: agentId }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; hinweis?: string };
      return r.ok ? { ok: true, text: `Delegiert an ${a.name}. ${j.hinweis ?? ""}` } : { ok: false, text: j.error ?? "Fehlgeschlagen." };
    });
  };

  const g = card.run ? runAgeSeconds(card.run, now) : null;
  return (
    <div className={embedded ? "np-wc-nb" : "np-ab-d"} data-kind={card.kind}>
      {embedded && edit !== null && (
        <form onSubmit={(e) => { e.preventDefault(); if (edit.trim().length >= 3) void rename(); }} className="np-ab-cf">
          <input autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} aria-label="Aufgabentitel" maxLength={300} />
          <div className="np-ab-acts"><button className="btn" disabled={edit.trim().length < 3 || busy}>Speichern</button><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Abbrechen</button></div>
        </form>
      )}
      {!embedded && <header>
        <span className="np-ab-rev">{card.rev}</span>
        <div>
          <span className="np-ab-cap">{card.ident ?? (card.kind === "task" ? "lokale Aufgabe" : "Paperclip")} · {card.status}</span>
          {edit !== null ? (
            <form onSubmit={(e) => { e.preventDefault(); if (edit.trim().length >= 3) void rename(); }} className="np-ab-cf">
              <input autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} aria-label="Aufgabentitel" maxLength={300} />
              <div className="np-ab-acts"><button className="btn" disabled={edit.trim().length < 3 || busy}>Speichern</button><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Abbrechen</button></div>
            </form>
          ) : <h2>{card.title}</h2>}
        </div>
        <button className="np-x" onClick={onClose} aria-label="Detail schließen">×</button>
      </header>}
      <dl className="np-ab-dl">
        <dt>Agent</dt><dd>{card.agent ? <>{card.agent}{card.model ? <em> · Werkstoff {card.model}</em> : <em> · Modell unbekannt</em>}</> : "Nutzer (lokal)"}</dd>
        {card.run && <><dt>Live-Lauf</dt><dd className="np-ab-run"><i style={{ background: g !== null ? decay(g, pal).color : pal.nl }} aria-hidden="true" />{RUN_STATUS[card.run.status] ?? card.run.status}{g ? ` · vor ${age(now - g * 1000, now)}` : ""}</dd></>}
        <dt>Alter</dt><dd>{card.created ? `${age(card.created, now)} (angelegt ${new Date(card.created).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })})` : "–"}</dd>
        {task?.origin.source && <><dt>Herkunft</dt><dd>{task.origin.source === "vorschlag" ? "Vorschlag" : <button className="tk-src" onClick={() => onOpenNote(task.origin.source, task.origin.quote || undefined)}>{task.origin.source}</button>}</dd></>}
        {task && !card.issueId && <><dt>Skill</dt><dd className="np-sk-row">
          {task.skill && <span className="np-sk-chip" title={task.skillWhy ?? "Skill für den Lauf"}>Skill: {task.skill}</span>}
          <select aria-label="Skill" value={task.skill ?? ""} disabled={busy || done} onChange={(e) => { const v = e.target.value; void run(async () => { await runsApi.patchTask(task.id, { skill: v }); return { ok: true, text: v ? `Skill „${v}“ gesetzt: wird beim nächsten Start dem Auftrag vorangestellt.` : "Skill entfernt." }; }); }}>
            <option value="">keiner</option>
            {task.skill && !(skills ?? []).some((x) => x.name === task.skill) && <option value={task.skill}>{task.skill}</option>}
            {(skills ?? []).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
          </select>
        </dd></>}
        {task && !card.issueId && <><dt>Projekt</dt><dd className="np-pj-row">
          <select aria-label="Projekt" value={task.project ?? ""} title={task.projectWhy ? `Automatisch: ${task.projectWhy}` : undefined} disabled={busy || done} onChange={(e) => { const v = e.target.value; void run(async () => { await runsApi.patchTask(task.id, { project: v || null }); return { ok: true, text: v ? `Projekt: ${v}.` : "Projekt entfernt." }; }); }}>
            <option value="">kein Projekt</option>
            {task.project && !projects.includes(task.project) && <option value={task.project}>{task.project}</option>}
            {projects.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </dd><dt>Priorität</dt><dd className="np-tp-meta">
          <select aria-label="Priorität" value={task.prio ?? "mittel"} disabled={busy || done} onChange={(e) => { const v = e.target.value as Prio; void run(async () => { await runsApi.patchTask(task.id, { prio: v === "mittel" ? null : v }); return { ok: true, text: `Priorität: ${v}.` }; }); }}>
            {PRIOS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </dd><dt>Fällig</dt><dd className="np-tp-meta">
          <input type="date" aria-label="Fällig am" value={task.due ?? ""} disabled={busy || done} onChange={(e) => { const v = e.target.value; void run(async () => { await runsApi.patchTask(task.id, { due: v || null }); return { ok: true, text: v ? `Fällig am ${v}.` : "Fälligkeit entfernt." }; }); }} />
          {dueInfo(task.due, now) && <span className="np-tp-due" data-today={dueInfo(task.due, now)!.today} data-overdue={dueInfo(task.due, now)!.overdue}>{dueInfo(task.due, now)!.text}</span>}
        </dd><dt>Wiederholen</dt><dd className="np-tp-meta">
          <RepeatSelect value={task.repeat ?? ""} disabled={busy || done} onChange={(v) => { void run(async () => { await runsApi.patchTask(task.id, { repeat: v || null }); return { ok: true, text: v ? `Wiederholung: ${v}.` : "Wiederholung entfernt." }; }); }} />
          {task.repeat && task.repeatNext && <span className="np-qa-rep" title="Fälligkeit der nächsten Aufgabe">nächste {dueLabel(task.repeatNext)}</span>}
        </dd></>}
        {task?.description && <><dt>Beschreibung</dt><dd>{task.description}</dd></>}
      </dl>
      {task?.origin.quote && <blockquote className="np-ab-q">{task.origin.quote.slice(0, 300)}</blockquote>}

      {task && !card.issueId && (task.steps?.length || !done) ? <Steps key={task.id} task={task} locked={done} onChanged={onChanged} /> : null}

      {!embedded && (task && !card.issueId && card.lane !== "erledigt" || task?.work) ? <WorkBox task={task!} opts={opts} now={now} onChanged={onChanged} /> : null}

      <h3>Nachweis</h3>
      {card.evidence ? <p className="np-ab-ev">{card.evidence}</p> : <p className="np-ab-dim">Noch kein Nachweis. Erledigt gibt es nur mit Nachweis.</p>}

      <h3>Verlauf</h3>
      <Timeline runs={card.runs} now={now} />
      {(task?.comments?.length ?? 0) > 0 && (
        <ol className="np-ab-notes" aria-label="Nachträge">
          {task!.comments!.slice().reverse().slice(0, 10).map((c, i) => <li key={c.at + "-" + i}><span className="np-ab-who">Nachtrag · {age(c.at, now)}</span><p>{c.text}</p></li>)}
        </ol>
      )}
      {card.issueId && card.ident && (connected
        ? <IssueThread issueId={card.issueId} ident={card.ident} refresh={refresh} />
        : <p className="np-ab-dim">Verlauf von {card.ident} liegt in Paperclip: nicht angebunden.</p>)}
      {!card.issueId && !(task?.comments?.length) && <p className="np-ab-dim">Noch keine Nachträge.</p>}

      {dep && (dep.parent || dep.blockers.length > 0 || dep.kids.length > 0) && (
        <>
          <h3>Abhängigkeiten</h3>
          <div className="np-ab-deps">
            {dep.blockers.length > 0 && (
              <div className="np-ab-deprow" data-kind="blocker">
                <span className="np-ab-cap">Blockiert durch</span>
                <ul>{dep.blockers.map((b) => <li key={b.key ?? b.ident ?? b.title}><DepItem r={b} onGoto={onGoto} /></li>)}</ul>
              </div>
            )}
            {dep.parent && (
              <div className="np-ab-deprow" data-kind="parent">
                <span className="np-ab-cap">Teil von</span>
                <ul><li><DepItem r={dep.parent} onGoto={onGoto} /></li></ul>
              </div>
            )}
            {dep.kids.length > 0 && (
              <div className="np-ab-deprow" data-kind="kids">
                <span className="np-ab-cap">Teil-Tickets · {dep.kids.filter((k) => k.status === "erledigt").length}/{dep.kids.length} erledigt</span>
                <ul>{dep.kids.map((k) => <li key={k.key ?? k.ident ?? k.title}><DepItem r={k} onGoto={onGoto} /></li>)}</ul>
              </div>
            )}
          </div>
        </>
      )}

      <h3>Aktionen</h3>
      {!can && <p className="np-ab-dim">Delegation nicht angebunden: Kommentar, Zurückweisen und Abschluss laufen über Paperclip.</p>}
      {can && (
        <div className="np-ab-cf">
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Kommentar zur Aufgabe"
            placeholder={remote ? "Kommentar an den Agent (weckt ihn), Grund fürs Zurückweisen …" : "Nachtrag, Änderungswunsch, Grund fürs Zurückweisen …"} />
          <div className="np-ab-acts">
            <button className="btn" disabled={!text.trim() || busy} onClick={() => void comment()}>{remote ? "Kommentieren · weckt Agent" : "Kommentieren"}</button>
            {(remote ? !done : card.lane !== "offen") && <button className={`btn ghost${sure === "reject" ? " sure" : ""}`} disabled={busy} onClick={reject} onBlur={() => setSure(null)}>{sure === "reject" ? "Zurückweisen bestätigen" : "Zurückweisen"}</button>}
            {remote && !done && <button className={`btn ghost${sure === "cancel" ? " sure" : ""}`} disabled={busy} onClick={cancel} onBlur={() => setSure(null)}>{sure === "cancel" ? "Abbrechen bestätigen" : "Abbrechen"}</button>}
          </div>
          {!remote && task && (
            <div className="np-ab-acts">
              {!done && <button className="btn ghost" disabled={busy} onClick={() => setEdit(task.title)}>Umbenennen</button>}
              {!done && connected && agents.length > 0 && (
                <select className="np-ab-sel" aria-label="An die VM (Paperclip) geben" value="" disabled={busy || task.work?.state === "läuft" || task.work?.state === "wartet"} onChange={(e) => void delegate(e.target.value)}>
                  <option value="">An VM geben …</option>
                  {agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.status === "paused" ? "pausiert" : a.model ?? a.role})</option>)}
                </select>
              )}
              {!done && !connected && <span className="np-ab-dim">VM (Paperclip) nicht erreichbar</span>}
            </div>
          )}
          {!done && (ev === null ? (
            <div className="np-ab-acts"><button className="btn ghost" disabled={busy} onClick={() => setEv("")}>Erledigt …</button></div>
          ) : (
            <form className="tk-evf np-ab-evf" onSubmit={(e) => { e.preventDefault(); void finish(); }}>
              <textarea autoFocus rows={2} value={ev} onChange={(e) => setEv(e.target.value)} placeholder="Nachweis: was belegt, dass es fertig ist? (Commit, Link, Notiz)" aria-label="Nachweis" />
              <div className="np-ab-acts"><button className="btn" disabled={!ev.trim() || busy}>Erledigt mit Nachweis</button><button type="button" className="btn ghost" onClick={() => setEv(null)}>Abbrechen</button></div>
            </form>
          ))}
          {task && (
            <div className="np-ab-acts end">
              <button className={`np-ab-del${sure === "delete" ? " sure" : ""}`} disabled={busy} onClick={del} onBlur={() => setSure(null)} aria-label={`${task.title} löschen`}>{sure === "delete" ? "Löschen bestätigen" : "Löschen"}</button>
            </div>
          )}
          {sure && <p className="np-ab-dim" role="status">Nochmal klicken bestätigt{sure === "delete" ? " · lässt sich nicht rückgängig machen" : sure === "cancel" || remote ? " · wirkt in Paperclip" : ""}.</p>}
        </div>
      )}
    </div>
  );
}
