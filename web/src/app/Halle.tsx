import { useEffect, useMemo, useRef, useState } from "react";
import "./np-desk.css";
import "./np-nextup.css";
import { api, base } from "./../api";
import PlanSvg from "./PlanSvg";
import RoomPanel, { type RoomNote } from "./RoomPanel";
import { PreviewTip, useNotePreview } from "./NotePreview";
import CommandLine, { type CmdReq } from "./CommandLine";
import DeskNeeds from "./DeskNeeds";
import DeskLive from "./DeskLive";
import type { NavView } from "./cmdline";
import { colors, usePal } from "./pal";
import { decay } from "./nachleuchten";
import { buildLanes } from "./lanes";
import { buildLayout, buildWalls, orderNotes, zonesFromTree, zoneKey, zoneTitle, type Zone } from "./plan";
import { fmtAge, subCounts, taktOf, topSessions, type ExitId, type Live } from "./halle-model";
import { buildStream, matchNotes } from "./streams";
import { briefing, buildCauses, computeFocus, cycle, HYSTERESIS_MS, pickFocus, type FocusKind, type FocusState } from "./focus";
import { buildAussen, type AdoRaw, type GhRaw, type Src } from "./aussen";
import { deskRows } from "./desk";
import { vmRuns, type VmRun } from "./vm-runs";
import type { Approval, AttentionItem, Task } from "./types";

export type Focus = FocusKind;

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const dateShort = (ms: number) => { const d = new Date(ms); return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getFullYear()).slice(2)}`; };
const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
const SRC_TXT: Record<Src, string> = { lade: "lädt", offline: "nicht abrufbar", none: "nicht angebunden", error: "Fehler", ok: "verbunden" };

interface HalleProps {
  onOpenNote?: (path: string) => void;
  /** Claude-CLI bereit (für den KI-Schalter der Befehlszeile) */
  ai?: boolean;
  /** Befehlszeile: Navigation (/halle …), Lauf in der Console öffnen */
  onNav?: (v: NavView) => void; onOpenRun?: (id: string) => void;
  /** Anforderung von außen (Strg+K, /, :): Zeile fokussieren; die Halle reicht sie an die Zeile weiter */
  cmdReq?: CmdReq | null; onCmdReqDone?: () => void;
  /** Ungekürzte Attention-Liste (Freigaben, Fehler, Aufgaben) aus useOverview. */
  attention?: AttentionItem[];
  /** Quittierte Attention-IDs (localStorage `nexus.ack`, gehört App); Esc quittiert den aktuellen Fokus. */
  acked?: string[]; onAck?: (ids: string[]) => void; onUnack?: (ids: string[]) => void;
  onAct?: (a: AttentionItem) => void;
  /** Echte wartende Freigaben (Run-Vorschläge, Paperclip, Automationen, Coach); onChanged lädt die Lage neu. */
  approvals?: Approval[]; onChanged?: () => void;
  /** Veraltete Freigaben (> 24 h, approvals.ts): kein Fokus, nur gruppiert. */
  stale?: Approval[];
  /** Rohantworten von /api/ado/items und /api/github/prs (undefined = lädt, null = Server antwortet nicht): nur noch Verbindungsstatus. */
  ext?: { ado: AdoRaw | null | undefined; gh: GhRaw | null | undefined };
  /** Notiz-Drawer offen: Esc gehört dann ihm. */
  overlayOpen?: boolean;
  /** Attention-Daten sind geladen (sonst kein Fokus, damit „Ruhe“ nicht beim Laden aufblitzt). */
  ready?: boolean;
  /** „Als Nächstes“ (DeskNeeds): alle Aufgaben, Zahl der Vorschläge, Aufgabe in Arbeit öffnen. */
  tasks?: Task[]; nSuggest?: number; onOpenTask?: (id: string) => void;
}

/**
 * Halle = Arbeitstisch (Spec docs/superpowers/specs/2026-12-04-halle-arbeitstisch-design.md):
 * „Braucht dich“ (Freigaben, Fehler, Aufgaben mit Aktionen) · „Läuft jetzt“ (lokale Sessions + VM-Läufe) · „Vault“ (Nachleuchtplan als Karte, zuletzt berührt).
 * Fokus-Logik (focus.ts) unverändert: Klasse np-focus-<x> am Wurzelelement, Esc quittiert, Tab springt über [data-cand].
 */
export default function Halle({ onOpenNote, ai = false, onNav, onOpenRun, cmdReq = null, onCmdReqDone, attention = [], acked = [], onAck, onUnack, onAct, approvals = [], stale = [], onChanged, overlayOpen = false, ready = true, ext = { ado: undefined, gh: undefined }, tasks = [], nSuggest = 0, onOpenTask }: HalleProps) {
  const [d, setD] = useState<Live | null>(null);
  const [err, setErr] = useState(false);
  const fetchedAt = useRef(0);
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [treeErr, setTreeErr] = useState(false);
  const [mtimes, setMtimes] = useState<Map<string, number>>(new Map());
  const [titles, setTitles] = useState<Map<string, string>>(new Map());
  const [vm, setVm] = useState<{ connected: boolean; runs: VmRun[] } | null>(null);
  const [roomSel, setRoomSel] = useState<number | null>(null);
  const [selSession, setSelSession] = useState<string | null>(null);
  const [selSub, setSelSub] = useState<string | null>(null);
  const [exitFilter, setExitFilter] = useState<ExitId | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const [showAcked, setShowAcked] = useState(false);
  const [openReq, setOpenReq] = useState<{ id: string; n: number } | null>(null);
  const [big, setBig] = useState(false);
  const preview = useNotePreview();
  const [, setTick] = useState(0);
  const [plan, setPlan] = useState({ w: 0, h: 0 });
  const [rootW, setRootW] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const planBox = useRef<HTMLDivElement>(null);
  const palKey = usePal();
  const pal = useMemo(() => colors(), [palKey]);
  const reduce = useMemo(reduceMotion, []);

  // Vollbild-Halle (Zweitmonitor): Taste F oder Button; das :fullscreen-CSS skaliert Typo und Abstände hoch.
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void root.current?.requestFullscreen().catch(() => {});
  };

  // Live-Lage: alle 2 s, im verborgenen Tab pausiert, beim Zurückkehren sofort.
  useEffect(() => {
    let live = true;
    const load = async () => { try { const r = await fetch("/api/live"); if (r.ok && live) { setD((await r.json()) as Live); fetchedAt.current = Date.now(); setErr(false); } } catch { if (live) setErr(true); } };
    const t = setTimeout(() => void load(), 0);
    let iv: ReturnType<typeof setInterval> | undefined = setInterval(() => { if (!document.hidden) void load(); }, 2000);
    const vis = () => { if (document.hidden) { if (iv) clearInterval(iv); iv = undefined; } else { void load(); if (!iv) iv = setInterval(() => void load(), 2000); } };
    document.addEventListener("visibilitychange", vis);
    return () => { live = false; clearTimeout(t); if (iv) clearInterval(iv); document.removeEventListener("visibilitychange", vis); };
  }, []);

  // VM (Paperclip): laufende Läufe alle 15 s, nur bei sichtbarem Tab. Keine Antwort = „nicht erreichbar“.
  useEffect(() => {
    let live = true;
    const load = async () => {
      try { const r = await fetch("/api/paperclip/overview"); const j: unknown = r.ok ? await r.json() : null; if (live) setVm(vmRuns(j)); } catch { if (live) setVm({ connected: false, runs: [] }); }
    };
    void load();
    const iv = setInterval(() => { if (!document.hidden) void load(); }, 15000);
    return () => { live = false; clearInterval(iv); };
  }, []);

  // Vault-Struktur (Zonen) und letzte Änderungen: beim Laden und jede Minute.
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const [tree, recent] = await Promise.all([api.tree(), api.recent(400).catch(() => [])]);
        if (!live) return;
        setZones(zonesFromTree(tree)); setTreeErr(false);
        setMtimes(new Map(recent.map((n) => [n.path, n.mtime])));
        setTitles(new Map(recent.map((n) => [n.path, n.title])));
      } catch { if (live) setTreeErr(true); }
    };
    void load();
    const iv = setInterval(() => { if (!document.hidden) void load(); }, 60000);
    return () => { live = false; clearInterval(iv); };
  }, []);

  // Nachleuchten: Neuzeichnen alle 5 s, nur wenn der Tab sichtbar ist.
  useEffect(() => {
    const iv = setInterval(() => { if (!document.hidden) setTick((t) => t + 1); }, 5000);
    return () => clearInterval(iv);
  }, []);

  // Größen: Plan (SVG 1:1 in Pixeln, damit Schrift nie skaliert) und Fensterbreite.
  useEffect(() => {
    const a = planBox.current, b = root.current; if (!a || !b) return;
    const ro = new ResizeObserver(() => {
      const w = Math.floor(a.clientWidth), h = Math.floor(a.clientHeight);
      setPlan((p) => (p.w === w && p.h === h ? p : { w, h }));
      setRootW((x) => (x === innerWidth ? x : innerWidth));
    });
    ro.observe(a); ro.observe(b);
    return () => ro.disconnect();
  }, []);

  const nowMs = d ? Date.now() + (d.now - fetchedAt.current) : Date.now();
  const sessions = d?.sessions ?? [];
  const touches = d?.touches ?? [];
  const top = useMemo(() => topSessions(sessions), [sessions]);
  const wide = rootW >= 1440;
  // Maßketten und Rahmenabstände des Plans nur in der großen Ansicht; als Karte zählt jeder Pixel.
  const planDims = big && wide;
  const touchTs = useMemo(() => new Map(touches.map((t) => [t.path, t.ts])), [touches]);
  const L = useMemo(() => (zones && zones.length && plan.w > 200 && plan.h > 160 ? buildLayout(zones, plan.w, plan.h, planDims, 0, !big) : null), [zones, plan, planDims, big]);
  const aussen = useMemo(() => buildAussen(ext.ado, ext.gh), [ext]);
  const model = useMemo(() => {
    if (!L || !zones) return null;
    const { markers, lanes } = buildLanes(L, top, touches, zones, nowMs);
    const exitYs = L.slots.slice(0, 3).map((s) => s.y);
    const laneYs = lanes.map((l) => l.pts[0][1]);
    return { markers, lanes, walls: buildWalls(L, laneYs, exitYs) };
    // nowMs gehört bewusst nicht dazu: die Fenster-Filterung der Spuren ändert sich nur mit den Live-Daten
  }, [L, zones, top, touches]);

  const subs = useMemo(() => sessions.flatMap((s) => s.subs), [sessions]);
  const kz = { arbeiten: sessions.filter((s) => s.status === "arbeitet").length + (vm?.runs.filter((r) => r.status === "running").length ?? 0), takt: taktOf(sessions), tokens: sessions.reduce((a, s) => a + s.outTokens, 0) };
  // Echte Freigaben; eine eben entschiedene verschwindet sofort, bis die Neuladung sie auch aus der Liste nimmt.
  const open = useMemo(() => approvals.filter((a) => !gone.includes(a.id)), [approvals, gone]);
  const staleOpen = useMemo(() => stale.filter((a) => !gone.includes(a.id)), [stale, gone]);
  useEffect(() => { const all = [...approvals, ...stale]; setGone((g) => (g.some((id) => !all.some((a) => a.id === id)) ? g.filter((id) => all.some((a) => a.id === id)) : g)); }, [approvals, stale]);
  const desk = useMemo(() => deskRows(open, attention, showAcked ? [] : acked), [open, attention, acked, showAcked]);
  const ackedCount = useMemo(() => deskRows([], attention, acked).ackedCount, [attention, acked]);
  useEffect(() => { if (showAcked && ackedCount === 0) setShowAcked(false); }, [showAcked, ackedCount]);
  const connectors = [`ADO ${SRC_TXT[aussen.ado.src]}`, `GitHub ${SRC_TXT[aussen.gh.src]}`];

  // Fokus: Priorität Freigabe > Fehler > arbeitet > Ruhe; nach oben sofort, nach unten erst nach 8 s (focus.ts).
  const causes = useMemo(() => buildCauses(attention, sessions, open), [attention, sessions, open]);
  const loaded = ready && d !== null;
  const [fs, setFs] = useState<FocusState | null>(null);
  useEffect(() => { if (loaded) setFs((p) => computeFocus(causes, acked, p, Date.now())); }, [causes, acked, loaded]);
  useEffect(() => {
    if (!fs || fs.fall === null) return;
    const t = setTimeout(() => setFs((p) => (p ? computeFocus(causes, acked, p, Date.now()) : p)), Math.max(0, fs.fall + HYSTERESIS_MS - Date.now()) + 30);
    return () => clearTimeout(t);
  }, [fs, causes, acked]);
  const fokus: FocusKind | null = loaded && fs ? fs.kind : null;
  // Quittierung einer arbeitenden Session gilt nur für diese Phase: sobald sie nicht mehr arbeitet, wird sie zurückgenommen.
  useEffect(() => {
    if (!d) return;
    const working = new Set(sessions.filter((x) => x.status === "arbeitet").map((x) => `a-${x.id}`));
    const old = acked.filter((i) => i.startsWith("a-") && !working.has(i));
    if (old.length) onUnack?.(old);
  }, [d, sessions, acked, onUnack]);
  const total = zones?.reduce((a, z) => a + z.count, 0) ?? 0;
  const you = touches[0] ?? null;

  const allFiles = useMemo(() => zones?.flatMap((z) => z.files) ?? [], [zones]);
  const stream = useMemo(() => buildStream({ sessions, top, selSession, selSub, exit: exitFilter, nowMs }), [sessions, top, selSession, selSub, exitFilter, nowMs]);
  // Spur des gewählten Subagents: berührte Vault-Notizen, älteste zuerst
  const trace = useMemo(() => {
    const u = selSub ? subs.find((q) => q.id === selSub) : null;
    return u ? matchNotes([...u.events].reverse().map((e) => e.target), allFiles) : null;
  }, [selSub, subs, allFiles]);
  const roomPanel = useMemo(() => {
    if (roomSel === null || !L) return null;
    const r = L.rooms[roomSel]; if (!r) return null;
    const notes: RoomNote[] = orderNotes(r.zone.files, touchTs, mtimes).slice(0, 5).map((f) => ({ path: f, title: titles.get(f) ?? base(f), ts: touchTs.get(f) ?? mtimes.get(f) ?? 0, touched: touchTs.has(f) }));
    const w = Math.min(Math.max(r.w, 280), plan.w - 8), h = 52 + notes.length * 50 + 10;
    return { r, notes, style: { left: Math.max(4, Math.min(r.x, plan.w - w - 4)), top: Math.max(4, Math.min(r.y, plan.h - h - 4)), width: w } };
  }, [roomSel, L, touchTs, mtimes, titles, plan]);
  // Zuletzt berührt: von Claude berührte Notizen (15 min) zuerst, dann jüngste Vault-Änderungen.
  const recent = useMemo(() => {
    const seen = new Set<string>(); const out: { path: string; ts: number; touched: boolean }[] = [];
    for (const t of touches) if (!seen.has(t.path)) { seen.add(t.path); out.push({ path: t.path, ts: t.ts, touched: true }); }
    for (const [p, ts] of [...mtimes].sort((a, b) => b[1] - a[1])) { if (out.length >= 6) break; if (!seen.has(p)) { seen.add(p); out.push({ path: p, ts, touched: false }); } }
    return out.slice(0, 6);
  }, [touches, mtimes]);
  const noteMeta = (path: string) => (touchTs.has(path) ? `berührt vor ${fmtAge((nowMs - touchTs.get(path)!) / 1000)}` : mtimes.has(path) ? `geändert vor ${fmtAge((nowMs - mtimes.get(path)!) / 1000)}` : "");
  const refocus = (sel: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(sel)?.focus());
  const toggleRoom = (idx: number) => { preview.hide(); setRoomSel((p) => (p === idx ? null : idx)); };
  // Freigabe-Tür im Plan: die erste wartende Freigabe in „Braucht dich“ aufklappen.
  const onDoor = () => { const a = open[0]; setBig(false); if (a) setOpenReq((p) => ({ id: a.id, n: (p?.n ?? 0) + 1 })); };
  const toggleSession = (sid: string) => { setSelSub(null); setSelSession((p) => (p === sid ? null : sid)); };
  const toggleSub = (id: string) => { setSelSession(null); setSelSub((p) => (p === id ? null : id)); };
  const closeAll = () => { preview.hide(); setRoomSel(null); setSelSession(null); setSelSub(null); setExitFilter(null); };

  // Tastatur: Esc schließt zuerst Offenes, sonst quittiert es den Fokus; F = Vollbild; Tab springt über die Kandidaten der Zonen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "Escape") {
        if (overlayOpen) return;
        if (document.fullscreenElement) return; // Esc verlässt das Vollbild, die Halle quittiert dabei nichts
        if (t?.closest("input, textarea, select, [contenteditable=true]")) { t.blur(); return; }
        preview.hide();
        if (roomSel !== null) { const z = L?.rooms[roomSel]?.zone; const nm = z && zoneKey(z); setRoomSel(null); if (nm) refocus(`[data-room="${nm}"]`); return; }
        if (selSession || selSub) { setSelSession(null); setSelSub(null); return; }
        if (exitFilter) { setExitFilter(null); return; }
        if (big) { setBig(false); return; }
        const ids = pickFocus(causes, acked).causes.filter((c) => c.kind !== "freigabe").map((c) => c.id);
        if (ids.length) onAck?.(ids);
        setFs(computeFocus(causes, [...acked, ...ids], null, Date.now()));
      } else if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (t?.closest("input, textarea, select, [contenteditable=true]")) return;
        e.preventDefault();
        toggleFull();
      } else if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey && !overlayOpen) {
        const host = root.current; if (!host) return;
        const els = [...host.querySelectorAll<HTMLElement>("[data-cand]")];
        const ae = document.activeElement as HTMLElement | null;
        // Nur der Einstieg (nichts fokussiert) springt zum wichtigsten Kandidaten; danach gilt die normale Tab-Reihenfolge,
        // damit Quittieren, Öffnen, Ereignisstrom usw. in den Zeilen erreichbar bleiben.
        if (!(ae === document.body || ae === null)) return;
        const keys = els.map((x) => x.dataset.cand!);
        const nxt = cycle(keys, null, e.shiftKey ? -1 : 1);
        if (nxt) { e.preventDefault(); els[keys.indexOf(nxt)].focus(); }
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- preview.hide ist stabil, refocus liest nur root
  }, [causes, acked, onAck, overlayOpen, roomSel, selSession, selSub, exitFilter, big, L]);

  // Fokus-Zeile: Ursache + Alter (nur echte Daten; ohne bekanntes Alter kein „seit“).
  const lead = fs?.causes[0];
  const since = lead?.at ? ` · seit ${fmtAge((nowMs - lead.at) / 1000)}` : "";
  const jetzt = !loaded || !fs ? "lädt …"
    : fs.fall !== null ? `${fs.kind === "freigabe" ? "Freigabe" : fs.kind === "fehler" ? "Fehler" : "Agent"} erledigt · Fokus fällt gleich`
    : fs.kind === "freigabe" ? `${plural(fs.causes.length, "Freigabe wartet", "Freigaben warten")} · ${lead!.label}${since}`
    : fs.kind === "fehler" ? `${plural(fs.causes.length, "Fehler", "Fehler")} · ${lead!.label}${since}`
    : fs.kind === "arbeitet" ? `${fs.causes.length === 1 ? "1 Agent arbeitet" : `${fs.causes.length} Agents arbeiten`} · ${lead!.label}${lead!.at ? ` · zuletzt vor ${fmtAge((nowMs - lead!.at) / 1000)}` : ""}`
    : "Ruhe · keine Freigabe, kein Fehler, kein Agent aktiv";
  const focusHint = fokus && fokus !== "ruhe" && fokus !== "freigabe" ? "Esc quittiert · Tab springt" : fokus === "freigabe" ? "Tab springt · Enter entscheidet" : "";
  const dayBrief = useMemo(() => briefing(attention), [attention]);
  const calm = fokus === "ruhe";

  return (
    <div className={`ha np-desk np-focus-${fokus ?? "lade"}${wide ? "" : " np-compact"}${big ? " np-dk-big" : ""}${desk.rows.length === 0 && staleOpen.length === 0 ? " np-dk-quiet" : desk.rows.some((r) => r.kind === "freigabe") ? "" : " np-dk-noap"}`} ref={root}>
      <div className="np-now" role="group" aria-label="Fokus">
        <b>JETZT</b>
        <span className="np-nw" aria-live="polite" title={jetzt}>{jetzt}</span>
        {focusHint && <span className="np-nh">{focusHint}</span>}
        <button className="np-fbtn" onClick={toggleFull} aria-pressed={full} title={full ? "Vollbild verlassen (F)" : "Vollbild-Halle für den Zweitmonitor (F)"}>{full ? "Fenster" : "Vollbild"}</button>
      </div>
      <div className="np-dk">
        <DeskNeeds rows={desk.rows} stale={staleOpen} ackedIds={acked} ackedCount={ackedCount} showAcked={showAcked} onShowAcked={setShowAcked}
          nowMs={nowMs} brief={dayBrief} connectors={connectors} tasks={tasks} nSuggest={nSuggest} onOpenTask={(id) => onOpenTask?.(id)} onGoWork={() => onNav?.("aufgaben")} openFirst={fokus === "freigabe"} openReq={openReq}
          onAct={(a) => onAct?.(a)} onAck={(id) => onAck?.([id])} onUnack={(id) => onUnack?.([id])}
          onDone={(id) => setGone((g) => [...g, id])} onChanged={() => onChanged?.()} />
        <DeskLive sessions={sessions} vm={vm} nowMs={nowMs} palKey={palKey} kz={kz} err={err && !d}
          selSession={selSession} selSub={selSub} stream={stream} onSession={toggleSession} onSub={toggleSub}
          onCloseStream={() => { setSelSession(null); setSelSub(null); setExitFilter(null); }} onAgents={() => onNav?.("agents")} />
        <section className="np-dk-z np-dk-vault" aria-label="Vault">
          <header className="np-dk-h">
            <h2>VAULT</h2>
            <span className="np-dk-kz">{zones ? `${total} Notizen · ${zones.length} Zonen` : ""}</span>
            <button className="np-dk-b" aria-pressed={big} onClick={() => { closeAll(); setBig((v) => !v); }} title={big ? "Plan wieder als Karte (Esc)" : "Plan groß über die mittlere Spalte legen"}>{big ? "Klein" : "Groß"}</button>
          </header>
          <div className="np-planbox" ref={planBox} data-plan>
            {L && model ? (
              <PlanSvg L={L} walls={model.walls} total={total} mtimes={mtimes} touchTs={touchTs} you={you} nowMs={nowMs} lanes={model.lanes} markers={model.markers}
                waiting={open.length} focus={fokus} onDoor={onDoor} cardOpen={false}
                roomSel={roomSel} onRoom={toggleRoom} onBackground={closeAll} exitFilter={exitFilter} onExit={(id) => setExitFilter((p) => (p === id ? null : id))}
                selSession={selSession} onSession={toggleSession} onNote={(pth) => onOpenNote?.(pth)} onNoteHover={preview.show} onNoteLeave={preview.hide} trace={trace} sammel={subCounts(subs)} reduce={reduce} palKey={palKey} />
            ) : (
              <p className="np-plan-msg">{treeErr ? "Vault-Struktur nicht erreichbar. Der Plan braucht /api/tree." : zones && zones.length === 0 ? "Der Vault enthält keine Notizen: kein Plan." : "Plan wird gezeichnet …"}</p>
            )}
            {roomPanel && (
              <RoomPanel name={roomPanel.r.zone.name} title={zoneTitle(roomPanel.r.zone)} count={roomPanel.r.zone.count} notes={roomPanel.notes} nowMs={nowMs} style={roomPanel.style}
                onOpen={(pth) => { preview.hide(); onOpenNote?.(pth); }} onHover={preview.show} onLeave={preview.hide}
                onClose={() => { const nm = zoneKey(roomPanel.r.zone); setRoomSel(null); preview.hide(); refocus(`[data-room="${nm}"]`); }} />
            )}
          </div>
          {!big && (
            <div className="np-dk-rec" aria-label="Zuletzt berührt">
              <h3>ZULETZT</h3>
              {recent.length === 0 ? <p className="np-none">Noch keine Notiz berührt oder geändert.</p> : (
                <ul>
                  {recent.map((n) => {
                    const dc = decay((nowMs - n.ts) / 1000, pal);
                    return (
                      <li key={n.path}>
                        <button onClick={() => { preview.hide(); onOpenNote?.(n.path); }} onPointerEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); preview.show(n.path, r.left, r.top); }} onPointerLeave={preview.hide}
                          title={n.path}>
                          <u style={{ background: n.touched ? dc.color : "var(--l1)" }} />
                          <b>{titles.get(n.path) ?? base(n.path).replace(/\.md$/, "")}</b>
                          <span>{`${n.touched ? "berührt" : "geändert"} vor ${fmtAge((nowMs - n.ts) / 1000)}`}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
      <PreviewTip tip={preview.tip} meta={preview.tip ? noteMeta(preview.tip.path) : ""} />
      <CommandLine ai={ai} calm={calm} dayBrief={dayBrief} date={dateShort(nowMs)} req={cmdReq} onReqDone={() => onCmdReqDone?.()} onNav={(v) => onNav?.(v)}
        onOpenNote={(pth) => onOpenNote?.(pth)} onOpenTask={onOpenTask ? (id) => onOpenTask(id) : undefined} onOpenRun={(id) => onOpenRun?.(id)} onChanged={() => onChanged?.()} overlayOpen={overlayOpen} />
    </div>
  );
}
