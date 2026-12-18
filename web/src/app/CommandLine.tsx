import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseQuickAdd, todayIso } from "./quick-add";
import { api, runsApi } from "../api";
import { pcPost } from "./pc";
import type { Run, RunRow } from "./../api";
import Vermerk, { type VermerkData } from "./Vermerk";
import { buildFahrplan, STATUS_LABEL, type AutoLiteFp, type AutoRunLiteFp } from "./fahrplan";
import {
  agentToken, ASK_MIN, autoNeedsConfirm, autoWrites, CMD_MAX, ghost, listFor, MARK, modeOf, noteStem, parseCommand, preview, pushHistory, readHistory, resolveAgent, resolveAuto, stepHistory,
  type AgentLite, type AutoLite, type Ctx, type NavView, type NoteLite, type Sug, type TaskLite,
} from "./cmdline";

/** Anforderung von außen (App): Zeile fokussieren, optional mit Vorschlagsliste (Strg+K) oder vorbelegtem „/“ (:). */
export interface CmdReq { list: boolean; slash?: boolean }

interface Props {
  calm: boolean; dayBrief: string; date: string;
  /** Claude-CLI bereit: dann gilt der KI-Schalter der Console (localStorage nexus.ai) auch hier */
  ai: boolean;
  req: CmdReq | null; onReqDone: () => void;
  onNav: (v: NavView) => void; onOpenNote: (path: string) => void; onOpenTask?: (id: string) => void; onOpenRun: (id: string) => void;
  /** nach einer Aktion (Aufgabe, Delegation, Automation, Lauf): Lage in der App neu laden */
  onChanged: () => void;
  /** Notiz-Drawer offen: Esc und Strg+Enter gehören dann ihm */
  overlayOpen: boolean;
}

const HIST = "nexus.cmdhist";
const NRKEY = "nexus.vermerk";
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ohne Speicher gilt der Verlauf nur bis zum Neuladen */ } },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface AutoRunLite { status: string; error?: string; logs: { type: string; status: string; detail: string }[] }
const LOG: Record<string, string> = { ok: "OK", failed: "FEHLER", waiting: "WARTET", rejected: "ABGELEHNT" };

/** Eine Run-Momentaufnahme als Vermerk-Inhalt. Antwort nur mit Quellen: ohne Quelle kein Text. */
function fromRun(r: Run): Partial<VermerkData> {
  const quellen = (r.sources ?? []).map((s) => ({ path: s.path, title: s.title }));
  const base = { runId: r.id, quellen, retry: false };
  if (r.status === "running") return { ...base, status: "laeuft", statusText: `LÄUFT · ${r.steps.find((s) => s.status === "active")?.label ?? "…"}` };
  if (r.status === "failed") return { ...base, status: "fehler", statusText: "FEHLER", fehler: r.error ?? "Der Lauf ist fehlgeschlagen.", retry: true };
  if (r.status === "cancelled") return { ...base, status: "verworfen", statusText: "ABGEBROCHEN" };
  const md = quellen.length && r.result ? r.result : undefined;
  if (r.status === "waiting") {
    const n = (r.proposals ?? []).filter((p) => !p.taskId).length;
    return { ...base, status: "wartet", statusText: `ZUR FREIGABE · ${n} ${n === 1 ? "Vorschlag" : "Vorschläge"}`, md, zeilen: ["Die Vorschläge zu dieser Antwort warten in der roten Tür auf deine Freigabe."] };
  }
  const v = r.verification;
  return { ...base, status: "fertig", statusText: `FERTIG · ${quellen.length} ${quellen.length === 1 ? "Quelle" : "Quellen"}${v ? ` · ${v.verified} Zitate geprüft${v.failed ? `, ${v.failed} nicht belegt` : ""}` : ""}`, md };
}

/**
 * Befehlszeile = Kommando-Zentrum der Halle. Präfix bestimmt den Modus (cmdline.ts), die Marke wechselt Form/Farbe.
 * Ergebnisse stehen als Aktenvermerk über der Befehlszeile. Schreibendes und nach außen Wirkendes (/neu, @agent) läuft nur nach Bestätigung
 * (Enter oder Strg+Enter, Esc verwirft). Kein Shell-Modus: „!“ führt nichts aus.
 */
export default function CommandLine({ calm, dayBrief, date, ai, req, onReqDone, onNav, onOpenNote, onOpenTask, onOpenRun, onChanged, overlayOpen }: Props) {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const [caretEnd, setCaretEnd] = useState(true);
  const [forced, setForced] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [sel, setSel] = useState(0);
  const [notes, setNotes] = useState<NoteLite[]>([]);
  const [agents, setAgents] = useState<AgentLite[] | null>(null);
  const [pc, setPc] = useState<"ok" | "offline" | "unknown">("unknown");
  const [tasks, setTasks] = useState<TaskLite[]>([]);
  const [autos, setAutos] = useState<AutoLite[] | null>(null);
  const [vs, setVs] = useState<VermerkData[]>([]);
  const [vSel, setVSel] = useState<number | null>(null);
  const [vOpen, setVOpen] = useState(false);
  const [pending, setPending] = useState<{ nr: number; verb: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const nrRef = useRef(Number(store.get(NRKEY) ?? 0) || 0);
  const actions = useRef(new Map<number, { approve?: () => Promise<void>; retry?: () => void; raw?: string }>());
  const hist = useRef<string[]>(readHistory(store.get(HIST)));
  const hpos = useRef(hist.current.length);
  const draft = useRef("");
  const pcAt = useRef(0);
  const pcRef = useRef<"ok" | "offline" | "unknown">("unknown");
  const auAt = useRef(0);
  /** Enter läuft gerade (z. B. während `await loadAgents`): weitere Enter-Drücke werden ignoriert */
  const busy = useRef(false);

  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const cmd = useMemo(() => parseCommand(value), [value]);
  const mode = modeOf(cmd);
  const useAi = ai && store.get("nexus.ai") === "1";
  const ctx: Ctx = useMemo(() => ({ agents, paperclip: pc, automations: autos, notes, tasks: onOpenTask ? tasks : undefined, ai: useAi, selNote: null }), [agents, pc, autos, notes, tasks, onOpenTask, useAi]);
  const sugs = useMemo(() => listFor(value, ctx, forced), [value, ctx, forced]);
  const listVisible = focused && !pending && !dismissed && sugs.length > 0;
  const idx = Math.max(0, Math.min(sel, sugs.length - 1));
  const selSug = listVisible ? sugs[idx] : undefined;
  const selNote = cmd.kind === "note" ? (selSug?.note ? notes.find((n) => n.path === selSug.note) ?? null : null) : null;
  const pv = useMemo(() => preview(value, { ...ctx, selNote }), [value, ctx, selNote]);
  const gh = focused && caretEnd && !pending ? ghost(value, ctx) : "";

  // aktueller Stand für die globalen Tastaturhandler
  const shownNr = vs.find((v) => v.nr === vSel)?.nr ?? vs[vs.length - 1]?.nr ?? null;
  const st = useRef({ pending, vOpen, shownNr, listVisible, overlayOpen, count: vs.length });
  st.current = { pending, vOpen, shownNr, listVisible, overlayOpen, count: vs.length };

  // ── Daten (nur echte Quellen, ehrlich bei „nicht erreichbar“) ───────────────────────────
  const loadAgents = useCallback(async (force = false): Promise<{ pc: "ok" | "offline"; agents: AgentLite[] | null } | null> => {
    if (!force && Date.now() - pcAt.current < (pcRef.current === "offline" ? 5000 : 30000)) return null;
    pcAt.current = Date.now();
    try {
      const r = await fetch("/api/paperclip/overview");
      const j = r.ok ? ((await r.json()) as { status?: { connected?: boolean }; agents?: { id: string; name: string; role?: string; status?: string }[] }) : null;
      if (j?.status?.connected) {
        const list = (j.agents ?? []).filter((a) => a.status !== "terminated").map((a) => ({ id: a.id, name: a.name, role: a.role, status: a.status }));
        pcRef.current = "ok";
        if (alive.current) { setAgents(list); setPc("ok"); }
        return { pc: "ok", agents: list };
      }
    } catch { /* wie nicht erreichbar */ }
    pcRef.current = "offline";
    if (alive.current) { setAgents(null); setPc("offline"); }
    return { pc: "offline", agents: null };
  }, []);
  const loadAutos = useCallback(async (force = false): Promise<AutoLite[] | null> => {
    if (!force && Date.now() - auAt.current < 30000) return null;
    auAt.current = Date.now();
    try {
      const r = await fetch("/api/automations");
      const j = r.ok ? ((await r.json()) as { items?: { id: string; name: string; enabled?: boolean; trigger?: { type?: string }; steps?: { type: string; title?: string; path?: string; agent?: string }[] }[] }) : null;
      if (j) { const list = (j.items ?? []).map((a) => ({ id: a.id, name: a.name, enabled: a.enabled, manual: a.trigger?.type === "manual", steps: Array.isArray(a.steps) ? a.steps.map((x) => ({ type: x.type, title: x.title, path: x.path, agent: x.agent })) : undefined })); if (alive.current) setAutos(list); return list; }
    } catch { /* bleibt unbekannt */ }
    return null;
  }, []);

  // Fahrplan-Band (NEX-53): heutige Automationen und Läufe als Abfahrtstafel unter dem HEUTE-Briefing.
  // Alle 30 s, nur im sichtbaren Tab; null = Server nicht erreichbar (ehrlich benannt, kein Fake-Takt).
  const [fp, setFp] = useState<{ autos: AutoLiteFp[] | null; aRuns: AutoRunLiteFp[] | null; runs: RunRow[] | null }>({ autos: null, aRuns: null, runs: null });
  const loadFp = useCallback(async () => {
    const [a, r] = await Promise.all([
      fetch("/api/automations").then((x) => (x.ok ? (x.json() as Promise<{ items?: AutoLiteFp[]; runs?: AutoRunLiteFp[] }>) : null)).catch(() => null),
      fetch("/api/runs").then((x) => (x.ok ? (x.json() as Promise<RunRow[]>) : null)).catch(() => null),
    ]);
    if (!alive.current) return;
    setFp({ autos: a?.items ?? null, aRuns: a?.runs ?? null, runs: Array.isArray(r) ? r : null });
  }, []);
  useEffect(() => {
    void loadFp();
    const iv = setInterval(() => { if (!document.hidden) void loadFp(); }, 30000);
    return () => clearInterval(iv);
  }, [loadFp]);
  const fpEntries = useMemo(() => buildFahrplan(fp.autos, fp.aRuns, fp.runs, Date.now()), [fp]);

  // Notiztreffer: `#…` und die Strg+K-Liste (Suche über /api/search, leer = zuletzt geändert)
  const noteQ = cmd.kind === "note" ? cmd.query : forced && cmd.kind === "ask" && cmd.text.length >= 2 ? cmd.text : null;
  useEffect(() => {
    const q = noteQ;
    if (q === null) { setNotes((p) => (p.length ? [] : p)); return; }
    let live = true;
    const t = setTimeout(() => {
      // Volltextsuche; ein Name oder Pfad, der eine Notiz genau trifft (/api/resolve), steht davor. Leer = zuletzt geändert.
      const lite = (n: { path: string; title: string }): NoteLite => ({ path: n.path, title: n.title });
      const p: Promise<NoteLite[]> = q === ""
        ? api.recent(6).then((r) => r.map(lite))
        : Promise.all([
          api.search(q).then((h) => h.slice(0, 6).map(lite)).catch(() => [] as NoteLite[]),
          api.resolve(q).then((r) => (r.path ? [{ path: r.path, title: noteStem(r.path).split("/").pop()! }] : [])).catch(() => [] as NoteLite[]),
        ]).then(([f, r]) => [...r, ...f.filter((n) => !r.some((x) => x.path === n.path))].slice(0, 6));
      p.then((r) => live && setNotes(r)).catch(() => live && setNotes([]));
    }, q === "" ? 0 : 120);
    return () => { live = false; clearTimeout(t); };
  }, [noteQ]);
  // Aufgabentreffer: nur Strg+K-Freitext ab 2 Zeichen; Liste holen (30 s Cache), Auswahl macht taskHits
  const taskAt = useRef(0);
  const wantTasks = !!onOpenTask && forced && cmd.kind === "ask" && cmd.text.length >= 2;
  useEffect(() => {
    if (!wantTasks || Date.now() - taskAt.current < 30000) return;
    taskAt.current = Date.now();
    runsApi.tasks().then((r) => { if (alive.current) setTasks((r as TaskLite[]).map((t) => ({ id: t.id, title: t.title, status: t.status, prio: t.prio, due: t.due }))); }).catch(() => { taskAt.current = 0; });
  }, [wantTasks]);
  useEffect(() => { if (cmd.kind === "agent") void loadAgents(); else if (cmd.kind === "auto") void loadAutos(); }, [cmd.kind, loadAgents, loadAutos]);
  useEffect(() => { setSel(0); }, [value, forced]);
  useEffect(() => { if (listVisible) document.getElementById(`np-o-${idx}`)?.scrollIntoView({ block: "nearest" }); }, [idx, listVisible]);

  // ── Anforderung von außen: Strg+K (Liste), `/` und `:` ───────────────────────────────────
  useEffect(() => {
    if (!req) return;
    const el = input.current; el?.focus();
    if (req.list) setForced((f) => (f && document.activeElement === el && focused ? false : true)); else setForced(false);
    if (req.slash) setValue((v) => v || "/");
    setDismissed(false);
    onReqDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur auf neue Anforderungen reagieren
  }, [req]);

  // ── Vermerke ────────────────────────────────────────────────────────────────────────────
  const patch = useCallback((nr: number, p: Partial<VermerkData>) => { if (alive.current) setVs((a) => a.map((v) => (v.nr === nr ? { ...v, ...p } : v))); }, []);
  const addVermerk = (d: Omit<VermerkData, "nr">): number => {
    const nr = ++nrRef.current; store.set(NRKEY, String(nr));
    setVs((a) => { const n = [...a, { ...d, nr }].slice(-12); for (const k of actions.current.keys()) if (!n.some((v) => v.nr === k)) actions.current.delete(k); return n; });
    setVSel(nr); setVOpen(true);
    return nr;
  };
  const remember = (raw: string) => { hist.current = pushHistory(hist.current, raw); store.set(HIST, JSON.stringify(hist.current)); hpos.current = hist.current.length; };

  const startAsk = (text: string, ctxPath?: string) => {
    const nr = addVermerk({ art: "FRAGE", titel: text, status: "laeuft", statusText: useAi ? "LÄUFT · mit KI" : "LÄUFT", kontext: ctxPath, quellen: [] });
    const go = async () => {
      patch(nr, { status: "laeuft", statusText: "LÄUFT", fehler: undefined, md: undefined, quellen: [], zeilen: undefined, retry: false });
      try {
        const r = await post("/api/runs", { request: text, contextPath: ctxPath ?? null, executor: useAi ? "claude-cli" : "vault-research" });
        const j = (await r.json().catch(() => ({}))) as Run & { error?: string };
        if (!j.id) throw new Error(j.error ?? `Fehler ${r.status}`);
        let run: Run = j; patch(nr, fromRun(run));
        for (let i = 0; i < 450 && run.status === "running" && alive.current; i++) {
          await sleep(400);
          const g = await fetch(`/api/runs/${run.id}`);
          if (!g.ok) throw new Error(`Fehler ${g.status}`);
          run = (await g.json()) as Run; patch(nr, fromRun(run));
        }
        if (run.status === "running" && alive.current) throw new Error("Die Recherche dauert zu lange.");
        if (alive.current) onChanged();
      } catch (e) { patch(nr, { status: "fehler", statusText: "FEHLER", fehler: errText(e), retry: true }); }
    };
    actions.current.set(nr, { retry: () => void go() });
    void go();
  };

  /** Bestätigung anfordern: Vermerk „ZUR FREIGABE“ + Bestätigungszeile; ausgeführt wird erst nach Enter/Strg+Enter. */
  /** Eine noch offene Bestätigung sauber verwerfen (Vermerk bleibt als „verworfen“ stehen), bevor eine neue beginnt. */
  const dropPending = (except?: number) => {
    const p = st.current.pending;
    if (p && p.nr !== except) { patch(p.nr, { status: "verworfen", statusText: "VERWORFEN · nichts wurde geändert", retry: false }); st.current.pending = null; }
  };
  const askConfirm = (d: Omit<VermerkData, "nr" | "status" | "statusText">, verb: string, raw: string, approve: (nr: number) => Promise<void>) => {
    dropPending();
    const nr = addVermerk({ ...d, status: "freigabe", statusText: "ZUR FREIGABE" });
    const rePend = () => { dropPending(nr); patch(nr, { status: "freigabe", statusText: "ZUR FREIGABE", fehler: undefined, retry: false }); setValue(raw); setPending({ nr, verb }); setVSel(nr); setVOpen(true); };
    actions.current.set(nr, { approve: () => approve(nr), retry: rePend, raw });
    setPending({ nr, verb });
  };

  const askTask = (rawTitle: string, raw: string) => { const q = parseQuickAdd(rawTitle, todayIso()); const title = q.title; return askConfirm({
    art: "AUFGABE", titel: `/neu ${title}`,
    zeilen: [`Legt eine Aufgabe an: „${title}“`, ...(q.tokens.length ? [`Erkannt: ${q.tokens.join(" · ")}`] : []), "Schreibt in die Aufgabenliste von NEXUS (zuständig zunächst: Nutzer).", "Danach verteilt NEXUS sie automatisch an einen passenden Paperclip-Agent (Schlüsselwort-Routing), sofern Paperclip erreichbar ist."],
  }, "anlegen", raw, async (nr) => {
    try {
      const r = await post("/api/tasks", { title, source: "", ...(q.prio ? { prio: q.prio } : {}), ...(q.due ? { due: q.due } : {}), ...(q.repeat ? { repeat: q.repeat } : {}) });
      const j = (await r.json().catch(() => ({}))) as { title?: string; hinweis?: string; error?: string };
      if (!r.ok) throw new Error(j.error ?? `Fehler ${r.status}`);
      patch(nr, { status: "fertig", statusText: "ANGELEGT", zeilen: [`Aufgabe angelegt: „${j.title ?? title}“.`, ...(j.hinweis ? [j.hinweis] : [])], fehler: undefined, retry: false });
      if (alive.current) onChanged();
    } catch (e) { patch(nr, { status: "fehler", statusText: "FEHLER", fehler: errText(e), zeilen: undefined, retry: true }); }
  }); };

  const askDelegate = (agent: AgentLite, order: string, raw: string) => askConfirm({
    art: "DELEGATION", titel: `@${agentToken(agent.name)} ${order}`,
    zeilen: [`Delegiert an: ${agent.name}${agent.role ? ` (${agent.role})` : ""}`, `Auftrag: ${order}`, "Wirkt nach außen: legt in Paperclip ein Issue für diesen Agent an.", ...(agent.status === "paused" ? ["Der Agent ist pausiert: der Auftrag liegt dort, bis er aktiviert wird."] : [])],
  }, `delegieren an ${agent.name}`, raw, async (nr) => {
    const title = order.length > 120 ? `${order.slice(0, 117)}…` : order;
    const r = await pcPost("/api/paperclip/issues", { title, description: `${order}\n\n(Aus der NEXUS-Befehlszeile.)`, assigneeAgentId: agent.id });
    const issue = r.data.issue as { identifier?: string } | undefined;
    if (r.ok) patch(nr, { status: "fertig", statusText: "DELEGIERT", zeilen: [`Issue ${issue?.identifier ?? ""} an ${agent.name} delegiert.`.replace("  ", " "), ...(agent.status === "paused" ? ["Der Agent ist pausiert: erst aktivieren, dann läuft der Auftrag."] : [])], fehler: undefined, retry: false });
    else patch(nr, { status: "fehler", statusText: "FEHLER", fehler: String((r.data as { error?: string }).error ?? "Paperclip hat die Aufgabe nicht angenommen."), zeilen: undefined, retry: true });
    if (r.ok && alive.current) onChanged();
  });

  /** Startet die Automation. Mit `nr` (nach Bestätigung) läuft sie im bereits offenen Vermerk, sonst in einem neuen. */
  const startAuto = (a: AutoLite, again?: () => void, nr0?: number) => {
    const nr = nr0 ?? addVermerk({ art: "AUTOMATION", titel: `>${a.name}`, status: "laeuft", statusText: "LÄUFT · Automation wird ausgeführt …" });
    const go = async () => {
      patch(nr, { status: "laeuft", statusText: "LÄUFT · Automation wird ausgeführt …", fehler: undefined, zeilen: undefined, retry: false });
      try {
        const r = await post(`/api/automations/${a.id}/run`, {});
        const j = (await r.json().catch(() => ({}))) as AutoRunLite & { error?: string };
        if (!r.ok) throw new Error(j.error ?? `Fehler ${r.status}`);
        const zeilen = (j.logs ?? []).map((l) => `${LOG[l.status] ?? l.status} · ${l.type}: ${l.detail}`);
        if (j.status === "waiting") patch(nr, { status: "wartet", statusText: "ZUR FREIGABE · Automation wartet", zeilen: [...zeilen, "Entscheidung in der roten Tür (Genehmigen / Ablehnen). Bis dahin wird nichts geschrieben."] });
        else if (j.status === "failed") patch(nr, { status: "fehler", statusText: "FEHLER", fehler: j.error ?? j.logs?.[j.logs.length - 1]?.detail ?? "Die Automation ist fehlgeschlagen.", zeilen, retry: true });
        else if (j.status === "rejected") patch(nr, { status: "verworfen", statusText: "ABGELEHNT", zeilen });
        else patch(nr, { status: "fertig", statusText: `FERTIG · ${zeilen.length} ${zeilen.length === 1 ? "Schritt" : "Schritte"}`, zeilen });
        if (alive.current) onChanged();
      } catch (e) { patch(nr, { status: "fehler", statusText: "FEHLER", fehler: errText(e), retry: true }); }
    };
    actions.current.set(nr, { retry: again ?? (() => void go()) });
    void go();
  };

  /** `>automation`: schreibt irgendein Schritt (Aufgabe, Notiz, Agent-Auftrag), erst Vorschau und Bestätigung; rein lesende laufen direkt. */
  const launchAuto = (a: AutoLite) => {
    const raw = `>${a.name}`;
    if (!autoNeedsConfirm(a)) { startAuto(a); return; }
    const w = autoWrites(a);
    askConfirm({
      art: "AUTOMATION", titel: raw,
      zeilen: [`Startet die Automation „${a.name}“.`, ...(w === null ? ["Ihre Schritte sind nicht bekannt: sie kann schreiben."] : w.map((x) => x[0].toUpperCase() + x.slice(1) + ".")), "Ein Freigabe-Schritt der Automation selbst bleibt zusätzlich bestehen."],
    }, `starten: ${a.name}`, raw, async (nr) => { startAuto(a, () => launchAuto(a), nr); });
  };

  const resolveNote = async (query: string): Promise<NoteLite | null> => {
    const q = query.trim().toLowerCase().replace(/\.md$/, "");
    const exact = notes.find((n) => noteStem(n.path).toLowerCase() === q || n.title.toLowerCase() === q);
    if (exact) return exact;
    try { const r = await api.resolve(query.trim()); if (r.path) return { path: r.path, title: noteStem(r.path).split("/").pop()! }; } catch { /* nächster Weg */ }
    try { const h = await api.search(query.trim()); if (h[0]) return { path: h[0].path, title: h[0].title }; } catch { /* nichts gefunden */ }
    return notes[0] ?? null;
  };

  /** Enter: führt die Eingabe gemäß ihres Modus aus (ein Lauf zur Zeit). Schreibendes nur über askConfirm. */
  const runCommand = async (raw: string) => {
    if (busy.current) return;
    busy.current = true;
    try { await runCommandNow(raw.slice(0, CMD_MAX)); } finally { busy.current = false; }
  };
  const runCommandNow = async (raw: string) => {
    const c = parseCommand(raw);
    switch (c.kind) {
      case "empty": case "shell": return; // `!` führt nichts aus; die Vorschau nennt den Grund
      case "ask":
        if (c.text.length < ASK_MIN) return;
        remember(raw); setValue(""); setForced(false); startAsk(c.text); return;
      case "nav":
        if (!c.view) return;
        remember(raw); setValue(""); setForced(false); input.current?.blur(); onNav(c.view); return;
      case "neu":
        if (c.title.length < ASK_MIN || parseQuickAdd(c.title, todayIso()).title.length < ASK_MIN) return;
        remember(raw); setForced(false); askTask(c.title, raw); return;
      case "agent": {
        if (!c.name || !c.order) return;
        const r = await loadAgents(true);
        if (!alive.current) return;
        if (!r || r.pc === "offline" || !r.agents) {
          remember(raw);
          const nr = addVermerk({ art: "DELEGATION", titel: raw.trim(), status: "fehler", statusText: "FEHLER", fehler: "Paperclip nicht erreichbar. Es wurde nichts delegiert.", retry: true });
          actions.current.set(nr, { retry: () => void runCommand(raw) });
          return;
        }
        const m = resolveAgent(c.name, r.agents);
        if (!m.agent) return; // Vorschau nennt unbekannt/mehrdeutig
        remember(raw); setForced(false); askDelegate(m.agent, c.order, raw); return;
      }
      case "note": {
        if (c.question === null) {
          const pick = selSug?.note ?? (c.query ? (await resolveNote(c.query))?.path : notes[0]?.path);
          if (pick) { remember(raw); setValue(""); onOpenNote(pick); }
          return;
        }
        if (!c.query || c.question.length < ASK_MIN) return;
        const n = await resolveNote(c.query);
        remember(raw); setValue(""); setForced(false);
        if (!n) { addVermerk({ art: "FRAGE", titel: c.question, status: "fehler", statusText: "FEHLER", fehler: `Keine Notiz zu „${c.query}“ gefunden.` }); return; }
        startAsk(c.question, n.path); return;
      }
      case "auto": {
        if (!c.query) return;
        const list = (await loadAutos(true)) ?? autos ?? [];
        const m = resolveAuto(c.query, list);
        if (!m.auto) return;
        remember(raw); setForced(false);
        if (autoNeedsConfirm(m.auto)) launchAuto(m.auto); else { setValue(""); launchAuto(m.auto); }
        return;
      }
    }
  };

  const pick = (s: Sug, direct = false) => {
    if (s.nav) { if (s.fill) remember(s.fill); setValue(""); setForced(false); input.current?.blur(); onNav(s.nav); return; }
    if (s.task) { onOpenTask?.(s.task); setValue(""); setForced(false); input.current?.blur(); return; }
    if (s.note) { onOpenNote(s.note); setValue(""); setForced(false); return; }
    if (s.ask) { void runCommand(value); return; }
    if (s.auto) {
      const a = autos?.find((x) => x.id === s.auto);
      if (a && (direct || value.trim().toLowerCase() === `>${a.name}`.toLowerCase())) { remember(`>${a.name}`); setValue(autoNeedsConfirm(a) ? `>${a.name}` : ""); setForced(false); launchAuto(a); return; }
    }
    if (s.fill !== undefined) { setValue(s.fill); setForced(false); setDismissed(false); input.current?.focus(); }
  };

  const approve = () => {
    const p = st.current.pending; if (!p) return;
    if (st.current.shownNr !== p.nr || !st.current.vOpen) { setVSel(p.nr); setVOpen(true); return; } // erst anzeigen, nie unsichtbar genehmigen
    setPending(null); setValue("");
    patch(p.nr, { status: "laeuft", statusText: "WIRD AUSGEFÜHRT …" });
    void actions.current.get(p.nr)?.approve?.();
  };
  const discard = () => {
    const p = st.current.pending; if (!p) return;
    setPending(null);
    patch(p.nr, { status: "verworfen", statusText: "VERWORFEN · nichts wurde geändert" });
  };
  const stepV = (d: -1 | 1) => { const i = vs.findIndex((v) => v.nr === shownNr); const n = vs[Math.max(0, Math.min(vs.length - 1, i + d))]; if (n) setVSel(n.nr); };

  // Esc (Bestätigung > Liste > Vermerk) und Strg+Enter: im Capture, damit die Halle dieselben Tasten nicht zusätzlich auswertet
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = st.current; if (s.overlayOpen) return;
      if (e.key === "Escape") {
        if (s.pending) { e.preventDefault(); e.stopPropagation(); discard(); }
        else if (s.listVisible) { e.preventDefault(); e.stopPropagation(); setForced(false); setDismissed(true); }
        else if (s.vOpen && s.count) { e.preventDefault(); e.stopPropagation(); setVOpen(false); }
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && s.pending) {
        e.preventDefault(); e.stopPropagation(); approve();
      }
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- liest nur st/Refs; discard/approve sind über st aktuell
  }, []);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (pending) approve(); else if (listVisible && sugs[idx]) pick(sugs[idx]); else void runCommand(value);
      return;
    }
    if (pending) return;
    if (listVisible && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setSel(Math.max(0, Math.min(sugs.length - 1, idx + (e.key === "ArrowDown" ? 1 : -1)))); return; }
    if (e.key === "Tab" && !e.shiftKey) {
      const s = listVisible ? sugs[idx] : undefined;
      if (s && s.fill !== undefined && !s.ask) { e.preventDefault(); setValue(s.fill); setForced(false); return; }
      if (gh) { e.preventDefault(); setValue(value + gh); return; }
    }
    if (!listVisible && (e.key === "ArrowUp" || e.key === "ArrowDown") && hist.current.length) {
      e.preventDefault();
      const h = hist.current;
      if (hpos.current >= h.length) draft.current = value;
      hpos.current = stepHistory(h.length, hpos.current, e.key === "ArrowUp" ? -1 : 1);
      setValue(hpos.current >= h.length ? draft.current : h[hpos.current]);
      return;
    }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && value === "" && vOpen && vs.length > 1) { e.preventDefault(); stepV(e.key === "ArrowLeft" ? -1 : 1); }
  };

  const caret = (el: HTMLInputElement) => setCaretEnd(el.selectionStart === el.value.length && el.selectionEnd === el.value.length);
  const shownIdx = Math.max(0, vs.findIndex((v) => v.nr === shownNr));
  const showBrief = calm && !value && !pending;
  const phText = "Frage an dein Vault · /befehl · @agent · #notiz · >automation";

  return (
    <div className={`np-cmd${pending ? " np-pend" : ""}`} data-mode={pending ? "confirm" : mode}>
      <div><span className="np-cap">Befehl</span></div>
      <div className="np-cbox">
        <label className="np-in" data-mode={mode}>
          <b className="np-pm" aria-hidden="true" data-mode={mode}>{MARK[mode]}</b>
          {calm && !value && <i className="np-cur" aria-hidden="true" />}
          <span className="np-fld">
            <input ref={input} data-cmdline="" value={value} readOnly={!!pending} aria-readonly={!!pending} maxLength={CMD_MAX}
              role="combobox" aria-expanded={listVisible} aria-controls="np-sug" aria-autocomplete="list" aria-describedby="np-pv" aria-activedescendant={listVisible ? `np-o-${idx}` : undefined}
              onChange={(e) => { setValue(e.target.value); setDismissed(false); hpos.current = hist.current.length; caret(e.target); }}
              onKeyDown={onKeyDown} onSelect={(e) => caret(e.currentTarget)}
              onFocus={() => { setFocused(true); void loadAutos(); void loadAgents(); }}
              onBlur={() => { setFocused(false); setForced(false); }}
              placeholder={phText} aria-label="Befehlszeile: Frage an dein Vault, Befehl oder Suche" autoComplete="off" spellCheck={false} />
            <span className="np-gh" aria-hidden="true"><i>{value}</i>{gh}</span>
          </span>
        </label>
        {pending ? (
          <p className="np-pv np-conf" id="np-pv" role="status"><b>ZUR FREIGABE</b><span>Enter = {pending.verb} · Esc = abbrechen</span><em>Strg+Enter genehmigt</em></p>
        ) : showBrief ? (
          <>
            <p className="np-pv np-brief" id="np-pv"><b>HEUTE</b><span title={dayBrief}>{dayBrief}</span></p>
            <div className="np-fp" role="list" aria-label="Fahrplan heute">
              {fp.autos === null && fp.runs === null ? (
                <span className="np-fp-e np-fp-leer">Fahrplan nicht erreichbar</span>
              ) : fpEntries.length === 0 ? (
                <span className="np-fp-e np-fp-leer">nichts geplant</span>
              ) : fpEntries.map((e) => (
                <span key={e.id} role="listitem" className={`np-fp-e np-fp-${e.status}`} title={`${STATUS_LABEL[e.status]}${e.time ? ` · ${e.time}` : ""}${e.note ? ` · ${e.note}` : ""} · ${e.name}`}>
                  <b>{e.time || "–"}</b>
                  <span className="np-fp-n">{e.name}</span>
                  <em>{STATUS_LABEL[e.status]}{e.note ? ` · ${e.note}` : ""}</em>
                </span>
              ))}
            </div>
          </>
        ) : (
          <p className={`np-pv np-t-${pv.tone}`} id="np-pv" aria-live="polite"><span title={pv.text}>{pv.text}</span></p>
        )}
      </div>
      {vs.length > 0 && (
        <div><button className="np-vtog" aria-expanded={vOpen} aria-controls="np-vermerk" onClick={() => setVOpen((o) => !o)}>Vermerke <b>{vs.length}</b></button></div>
      )}
      <div><kbd className="np-kb">Strg+K</kbd></div>
      <div><span className="np-cap">Datum</span><span className="np-v">{date}</span></div>

      {listVisible ? (
        <div className="np-ov np-sug" id="np-sug">
          <header className="np-sugh"><b>Vorschläge</b><span>↑/↓ wählen · Enter {selSug?.fill !== undefined && !selSug.nav && !selSug.note && !selSug.task && !selSug.ask ? "setzt ein" : "führt aus"} · Tab setzt ein · Esc schließt</span></header>
          <ul role="listbox" aria-label="Vorschläge">
            {sugs.map((s, i) => (
              <li key={s.key} id={`np-o-${i}`} role="option" aria-selected={i === idx} className={i === idx ? "sel" : ""}
                onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setSel(i)} onClick={() => pick(s, true)}>
                <b>{s.label}</b><span>{s.hint}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : vOpen && vs.length > 0 ? (
        <Vermerk items={vs} idx={shownIdx} onIdx={(i) => setVSel(vs[i]?.nr ?? null)} onClose={() => setVOpen(false)} onOpenNote={onOpenNote} onOpenRun={onOpenRun}
          pendingNr={pending?.nr ?? null} onApprove={approve} onDiscard={discard}
          onRetry={(nr) => actions.current.get(nr)?.retry?.()} />
      ) : null}
    </div>
  );
}
