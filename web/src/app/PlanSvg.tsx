import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { colors } from "./pal";
import { decay, GLOW_MIN, mixHex } from "./nachleuchten";
import { EXITS, fmtAge, type ExitId, type Touch } from "./halle-model";
import { bands, capNotes, lanePoint, offsetPath, orderNotes, pathStr, roomAt, slotPos, slotsOf, zoneKey, zoneTitle, type Layout, type WallSet } from "./plan";
import type { LaneModel, Marker } from "./lanes";
import type { FocusKind } from "./focus";

type Shape = "sq" | "cb" | "di" | "ci" | "tr" | "tv" | "sd" | "dd" | "cd";
const SHAPES: Shape[] = ["sq", "cb", "di", "ci", "tr", "tv", "sd", "dd", "cd"];
const r1 = (n: number) => Math.round(n * 10) / 10;
const notizen = (n: number) => (n === 1 ? "1 Notiz" : `${n} Notizen`);

export interface PlanProps {
  L: Layout; walls: WallSet; total: number;
  mtimes: Map<string, number>; touchTs: Map<string, number>; you: Touch | null;
  nowMs: number; lanes: LaneModel[]; markers: Marker[];
  waiting: number; sammel: { angekommen: number; unterwegs: number };
  reduce: boolean; palKey: string;
  focus: FocusKind | null;
  onDoor: () => void; cardOpen: boolean;
  /** Interaktionen (Teil B): Raum, Ausgang-Filter, Session, Notiz-Vorschau, Spur eines Subagents. */
  roomSel: number | null; onRoom: (idx: number) => void; onBackground: () => void;
  exitFilter: ExitId | null; onExit: (id: ExitId) => void;
  selSession: string | null; onSession: (sid: string) => void;
  onNote: (path: string) => void; onNoteHover: (path: string, x: number, y: number) => void; onNoteLeave: () => void;
  /** Notizpfade der Spur eines Subagents (älteste zuerst) oder null. */
  trace: string[] | null;
}

/** Symbol einer Notiz (Inventar). Form je Zone; berührte Notizen füllen sich mit der Nachleuchtfarbe. */
function Sym({ k, x, y, hot, color, fill, path, onHover, onLeave, onOpen }: { k: Shape; x: number; y: number; hot: boolean; color: string; fill: string; path: string; onHover: (p: string, x: number, y: number) => void; onLeave: () => void; onOpen: (p: string) => void }) {
  const sp = { className: "np-nm", "data-dr": "n", style: { stroke: hot ? color : "var(--l1)", fill: hot ? fill : "none" } };
  const X = r1(x), Y = r1(y);
  let m: ReactNode; let d = ""; let dot = false;
  switch (k) {
    case "sq": m = <rect {...sp} x={r1(x - 5.5)} y={r1(y - 5.5)} width={11} height={11} />; break;
    case "sd": m = <rect {...sp} x={r1(x - 5.5)} y={r1(y - 5.5)} width={11} height={11} />; d = `M${r1(x - 5.5)} ${r1(y + 5.5)}L${r1(x + 5.5)} ${r1(y - 5.5)}`; break;
    case "di": m = <polygon {...sp} points={`${X},${r1(y - 7)} ${r1(x + 7)},${Y} ${X},${r1(y + 7)} ${r1(x - 7)},${Y}`} />; break;
    case "dd": m = <polygon {...sp} points={`${X},${r1(y - 6.5)} ${r1(x + 6.5)},${Y} ${X},${r1(y + 6.5)} ${r1(x - 6.5)},${Y}`} />; d = `M${r1(x - 1.2)} ${Y}h2.4`; dot = true; break;
    case "tr": m = <polygon {...sp} points={`${X},${r1(y - 6.5)} ${r1(x + 6.5)},${r1(y + 5)} ${r1(x - 6.5)},${r1(y + 5)}`} />; break;
    case "tv": m = <polygon {...sp} points={`${r1(x - 6.5)},${r1(y - 5)} ${r1(x + 6.5)},${r1(y - 5)} ${X},${r1(y + 6.5)}`} />; break;
    case "ci": m = <circle {...sp} cx={X} cy={Y} r={5.5} />; break;
    case "cd": m = <circle {...sp} cx={X} cy={Y} r={6} />; d = `M${r1(x - 1.2)} ${Y}h2.4`; dot = true; break;
    case "cb": m = <circle {...sp} cx={X} cy={Y} r={5.5} />; d = `M${r1(x - 5.5)} ${Y}h11`; break;
  }
  return (
    <g className="np-nt np-hit" data-note={path} onPointerEnter={(e) => onHover(path, e.clientX, e.clientY)} onPointerLeave={onLeave} onClick={() => onOpen(path)}>
      <rect className="np-nhit" x={r1(x - 11)} y={r1(y - 11)} width={22} height={22} fill="transparent" stroke="none" />
      {m}
      {d && <path className={`np-nd${dot ? " np-dot" : ""}`} data-dr="n" d={d} style={{ stroke: hot ? "var(--bg)" : "var(--l1)" }} />}
    </g>
  );
}

function DimH({ x1, x2, y, txt, col, cls }: { x1: number; x2: number; y: number; txt: string; col: string; cls: string }) {
  return (
    <g>
      <path d={`M${x1} ${y}H${x2}`} stroke={col} strokeWidth={1} />
      <path d={`M${x1} ${y}l6 -2.3v4.6zM${x2} ${y}l-6 -2.3v4.6z`} fill={col} />
      <text className={cls} x={r1((x1 + x2) / 2)} y={y - 5} textAnchor="middle">{txt}</text>
    </g>
  );
}
function DimV({ x, y1, y2, txt, col, cls }: { x: number; y1: number; y2: number; txt: string; col: string; cls: string }) {
  return (
    <g>
      <path d={`M${x} ${y1}V${y2}`} stroke={col} strokeWidth={1} />
      <path d={`M${x} ${y1}l-2.3 6h4.6zM${x} ${y2}l-2.3 -6h4.6z`} fill={col} />
      <text className={cls} transform={`translate(${x - 5},${r1((y1 + y2) / 2)}) rotate(-90)`} textAnchor="middle">{txt}</text>
    </g>
  );
}

/** Ausgangsschild (abstraktes Piktogramm nach ISO-7010-Art): Figur, Tür, Zeichen je Werkzeug. */
function Sign({ x, y, kind, on }: { x: number; y: number; kind: ExitId; on: boolean }) {
  return (
    <g className={`np-sg ${on ? "on" : "off"}`} transform={`translate(${x},${y})`}>
      <rect className="np-sgr" data-dr="s" x={1} y={1} width={38} height={38} />
      <circle className="np-sgf" cx={11} cy={9} r={3} />
      <path className="np-sgr" data-dr="s" d="M11 14 8.5 24M10.5 17 17 20M10.5 17 5 19M8.5 24 14 29 12.5 35M8.5 24 4.5 29 3.5 35" />
      <path className="np-sgr" data-dr="s" d="M23 6H36V34H23" />
      {kind === "bash" && <path className="np-sgr" data-dr="s" d="M26 15 30 19 26 23M31 25H35" />}
      {kind === "read" && <path className="np-sgr" data-dr="s" d="M26 14H35M26 19H35M26 24H32" />}
      {kind === "write" && <path className="np-sgr" data-dr="s" d="M28 27 35 13M28 27 27 31 31 29" />}
    </g>
  );
}

/** Gemeinsame Eigenschaften klickbarer Planelemente: Maus, Enter/Leertaste, Fokusring (Klasse np-hit). */
const act = (fn: () => void) => ({
  className: "np-hit", role: "button" as const, tabIndex: 0, onClick: fn,
  onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } },
});

const CHEVRON = "M-3 -4.5L2.5 0L-3 4.5";

/** Pfeilketten der Fluchtwege. Nur die animierte Spur läuft (rAF, Tempo ~ Takt); alle anderen stehen still. */
function Arrows({ lanes, run, palKey, nowMs, exitFilter }: { lanes: LaneModel[]; run: boolean; palKey: string; nowMs: number; exitFilter: ExitId | null }) {
  const host = useRef<SVGGElement>(null);
  const t0 = useRef(typeof performance === "undefined" ? 0 : performance.now());
  const sig = lanes.map((l) => `${l.key}:${l.animated}:${Math.round(l.lenJ)}:${l.pitch}:${l.speed}`).join("|");
  const pal = useMemo(() => colors(), [palKey]);
  const staticPos = (l: LaneModel, k: number) => { const p = lanePoint(l.outer, Math.min(l.lenJ - 1, 8 + k * l.pitch)); return `translate(${r1(p.x)},${r1(p.y)}) rotate(${r1(p.ang)})`; };
  useEffect(() => {
    const anim = lanes.filter((l) => l.animated);
    if (!run || !anim.length || !host.current) return;
    const nodes = new Map<string, SVGPathElement[]>();
    for (const l of anim) nodes.set(l.key, [...host.current.querySelectorAll<SVGPathElement>(`[data-lane="${l.key}"]`)]);
    let raf = 0;
    const frame = (t: number) => {
      if (!document.hidden) {
        const el = (t - t0.current) / 1000;
        for (const l of anim) {
          const arr = nodes.get(l.key) ?? [], P = Math.max(l.pitch, arr.length * l.pitch), off = (el * l.speed) % P;
          arr.forEach((a, k) => { const d = (k * l.pitch + off) % P; const p = lanePoint(l.outer, Math.min(d, l.lenJ - 1)); a.setAttribute("transform", `translate(${r1(p.x)},${r1(p.y)}) rotate(${r1(p.ang)})`); });
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lanes ist über sig abgedeckt: nur Tempo-/Längenänderungen starten die Schleife neu, die Phase t0 bleibt
  }, [sig, run]);
  return (
    <g ref={host} key={run ? "run" : "still"} className="np-arrows" fill="none">
      {lanes.map((l) => {
        const n = Math.max(1, Math.floor(l.lenJ / l.pitch));
        const { color } = decay((nowMs - l.lastTs) / 1000, pal);
        return Array.from({ length: l.animated ? n : Math.max(1, Math.floor(l.lenJ / 30)) }, (_, k) => (
          <path key={`${l.key}-${k}`} data-lane={l.animated ? l.key : undefined} className={`np-ar${l.animated ? "" : " thin"}${exitFilter && l.exit !== exitFilter ? " np-lane-dim" : ""}`} d={CHEVRON}
            transform={l.animated ? staticPos(l, k) : (() => { const p = lanePoint(l.outer, Math.min(l.lenJ - 1, 10 + k * 30)); return `translate(${r1(p.x)},${r1(p.y)}) rotate(${r1(p.ang)})`; })()}
            style={{ stroke: color }} />
        ));
      })}
    </g>
  );
}

const shortPath = (p: string, n = 18) => (p.length <= n ? p : `…${p.slice(-(n - 1))}`);

export default function PlanSvg(P: PlanProps) {
  const { L, walls, total, mtimes, touchTs, you, nowMs, lanes, markers, waiting, sammel, reduce, palKey, focus, onDoor, cardOpen, roomSel, onRoom, onBackground, exitFilter, onExit, selSession, onSession, onNote, onNoteHover, onNoteLeave, trace } = P;
  const pal = useMemo(() => colors(), [palKey]);
  const [hz, setHz] = useState(-1);
  const [plotting, setPlotting] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const started = useRef(false);
  const bnd = useMemo(() => bands(L), [L]);
  const ageOf = (ts: number | undefined) => (ts === undefined ? Infinity : Math.max(0, (nowMs - ts) / 1000));

  // Inventar je Raum: berührte zuerst, dann zuletzt geänderte; Überlauf als „+n“.
  const inv = useMemo(() => L.rooms.map((r) => {
    const files = orderNotes(r.zone.files, touchTs, mtimes);
    const sl = slotsOf(r);
    const { shown, more } = capNotes(files.length, sl.cap);
    return { r, sl, items: files.slice(0, shown).map((f, k) => ({ f, pos: slotPos(sl, k) })), more, moreAt: slotPos(sl, shown) };
  }), [L, touchTs, mtimes]);

  // Spur: Notizpfade -> Positionen im Plan (Inventar-Symbol, sonst Raumecke); Notizen ohne Raum fallen weg.
  const tracePts = useMemo(() => {
    if (!trace?.length) return [] as { x: number; y: number }[];
    const out: { x: number; y: number }[] = [];
    for (const f of trace) {
      let pt: { x: number; y: number } | null = null;
      for (const v of inv) {
        const it = v.items.find((q) => q.f === f);
        if (it) { pt = { x: it.pos[0], y: it.pos[1] }; break; }
        if (v.r.zone.files.includes(f)) pt = { x: v.r.x + 16, y: v.r.y + v.r.head.h + 14 };
      }
      if (pt) out.push(pt);
    }
    return out;
  }, [trace, inv]);

  // Plotter-Aufbau einmalig, sobald es Räume gibt (stroke-dashoffset: Wände, Inventar, Raster; danach die Pfeile).
  useLayoutEffect(() => {
    if (started.current || !L.rooms.length || !svg.current) return;
    started.current = true;
    if (reduce) return;
    const timing: Record<string, [number, number, number]> = { w: [0, 220, 150], n: [300, 200, 330], s: [330, 200, 120], g: [560, 340, 0], f: [300, 200, 150] };
    const groups = new Map<string, SVGGeometryElement[]>();
    svg.current.querySelectorAll<SVGGeometryElement>("[data-dr]").forEach((e) => { const k = e.getAttribute("data-dr")!; (groups.get(k) ?? groups.set(k, []).get(k)!).push(e); });
    for (const [k, els] of groups) {
      const [t0, du, span] = timing[k] ?? [300, 200, 100];
      const step = els.length > 1 ? span / (els.length - 1) : 0;
      els.forEach((e, i) => {
        let len = 0; try { len = e.getTotalLength(); } catch { /* kein Geometrieelement */ }
        if (!len) return;
        e.style.setProperty("--L", String(r1(len))); e.style.setProperty("--du", `${du}ms`); e.style.setProperty("--dl", `${Math.round(t0 + i * step)}ms`);
      });
    }
    setPlotting(true);
  }, [L.rooms.length, reduce]);
  useEffect(() => {
    if (!plotting) return;
    const t = setTimeout(() => setPlotting(false), 1400);
    return () => clearTimeout(t);
  }, [plotting]);

  const H = L.hall, dims = L.dims;
  const exitOn = (id: ExitId) => lanes.some((l) => l.exit === id && ageOf(l.lastTs) < 900);
  const youRoom = you ? inv.find((v) => v.items.some((it) => it.f === you.path)) : undefined;
  const youPos = (() => {
    if (!you) return null;
    const it = youRoom?.items.find((q) => q.f === you.path);
    if (it) return { x: it.pos[0], y: it.pos[1] };
    const v = inv.find((q) => q.r.zone.files.includes(you.path));
    if (v) return { x: v.r.x + 16, y: v.r.y + v.r.head.h + 14 };
    return null;
  })();
  const box = (() => {
    if (!youPos) return null;
    const BW = 154, BH = 66, { x, y } = youPos;
    const heads = L.rooms.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.head.h }));
    const cands: number[][] = [];
    for (const dy of [12, 44, 80, 112, -12 - BH, -44 - BH]) for (const dx of [20, -20 - BW, -BW / 2]) cands.push([x + dx, y + dy]);
    const inside = (c: number[]) => c[0] >= H.x + 2 && c[0] + BW <= L.gangX - 2 && c[1] >= H.y + 2 && c[1] + BH <= H.y + H.h - 2;
    const obst = [...heads, ...markers.map((m) => ({ x: m.x - 12, y: m.y - 12, w: 24, h: 24 }))];
    const hit = (c: number[]) => obst.some((h) => c[0] < h.x + h.w && c[0] + BW > h.x && c[1] < h.y + h.h && c[1] + BH > h.y);
    const c = cands.find((q) => inside(q) && !hit(q)) ?? cands.find(inside) ?? [Math.min(Math.max(H.x + 2, x + 20), L.gangX - BW - 2), Math.min(Math.max(H.y + 2, y + 12), H.y + H.h - BH - 2)];
    return { x: c[0], y: c[1], w: BW, h: BH };
  })();

  // Legende (eine Zeile): x läuft mit der Textlänge
  const legend: { w: number; node: (x: number, y: number) => ReactNode; t: string }[] = [
    { t: "frisch berührt", w: 0, node: (x, y) => <rect x={x} y={y - 10} width={11} height={11} style={{ fill: "var(--lit)", stroke: "var(--lit)" }} strokeWidth={1.2} /> },
    { t: "ruhig", w: 0, node: (x, y) => <rect x={x} y={y - 10} width={11} height={11} fill="none" stroke="var(--l1)" strokeWidth={1.2} /> },
    { t: "Sie sind hier", w: 0, node: (x, y) => <g stroke="var(--tx)" strokeWidth={1.3} fill="none"><circle cx={x + 5.5} cy={y - 4.5} r={4.4} /><path d={`M${x - 1} ${y - 4.5}h2.4M${x + 9.6} ${y - 4.5}h2.4M${x + 5.5} ${y - 11.5}v2.4M${x + 5.5} ${y + 2.5}v2.4`} /></g> },
    { t: "Fluchtweg", w: 0, node: (x, y) => <path d={`M${x} ${y - 9}l5 4.5-5 4.5M${x + 7} ${y - 9}l5 4.5-5 4.5`} stroke="var(--sig)" strokeWidth={1.6} fill="none" /> },
    ...(waiting > 0 ? [{ t: "Tür verriegelt, Freigabe wartet", w: 0, node: (x: number, y: number) => <rect x={x} y={y - 11} width={6} height={13} fill="var(--red)" /> }] : []),
  ];
  let lx = H.x;
  const legendEls = legend.map((it) => { const x = lx; lx += 19 + it.t.length * 6.5 + 24; return <g key={it.t}>{it.node(x, L.legendY)}<text className="np-lg" x={x + 19} y={L.legendY}>{it.t}</text></g>; });

  const sw = L.scaleY, swX = H.x + 232;
  const ex = (id: string) => L.slots.find((s) => s.id === id)!.y;
  const signX = L.wallX + 24;
  const hovered = hz >= 0 ? L.rooms[hz] : null;

  return (
    <svg ref={svg} className={`np-plan-svg${plotting ? " np-plotting" : ""}${exitFilter ? " np-filtering" : ""}`} width={L.w} height={L.h} viewBox={`0 0 ${L.w} ${L.h}`} role="img"
      aria-label={`Grundriss Halle: ${total} Vault-Notizen in ${L.rooms.length} Zonen${you ? `, zuletzt berührt ${you.path}` : ", keine Notiz berührt"}${lanes.length ? `, ${lanes.length} Fluchtwege zu den Ausgängen BASH, READ und WRITE` : ""}${waiting ? `; Freigabe wartet` : ""}`}
      onPointerMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); const i = roomAt(L, e.clientX - b.left, e.clientY - b.top); if (i !== hz) setHz(i); }}
      onPointerLeave={() => setHz(-1)} onClick={(e) => { if (e.target === e.currentTarget) onBackground(); }}>
      {/* Raster */}
      <path className="np-gr" data-dr="g" fill="none" stroke="var(--l0)" strokeWidth={0.5}
        d={(() => { let d = ""; for (let x = H.x; x <= H.x + H.w; x += 20) d += `M${x} ${H.y}V${H.y + H.h}`; for (let y = H.y; y <= H.y + H.h; y += 20) d += `M${H.x} ${y}H${H.x + H.w}`; return d; })()} />
      {/* Räume: Fläche + innere Leuchtkante (Nachleuchten der jüngsten Berührung) */}
      <g className="np-dimg">
        {L.rooms.map((r) => {
          const ts = r.zone.files.reduce((m, f) => Math.max(m, touchTs.get(f) ?? 0), 0) || undefined;
          const d = decay(ageOf(ts), pal);
          return (
            <g key={r.idx} {...act(() => onRoom(r.idx))} className={`np-hit np-room${roomSel === r.idx ? " sel" : ""}`} data-room={zoneKey(r.zone)} aria-expanded={roomSel === r.idx} aria-label={`Raum ${zoneTitle(r.zone)}, ${notizen(r.zone.count)}. Zuletzt berührte Notizen zeigen`}>
              <title>{`${zoneTitle(r.zone)}: ${notizen(r.zone.count)}`}</title>
              <rect className="np-rf" x={r.x} y={r.y} width={r.w} height={r.h} style={{ fill: mixHex(pal.f1, pal.lit, 0.2 * d.f) }} />
              <rect className="np-ri" data-glow={d.f > GLOW_MIN ? d.f.toFixed(2) : undefined} x={r.x + 4} y={r.y + 4} width={r.w - 8} height={r.h - 8} fill="none"
                style={{ stroke: d.f > 0.02 ? d.color : "none", strokeWidth: d.f > 0.6 ? 2.5 : 1.5 }} />
            </g>
          );
        })}
      </g>
      {/* Wände und Türen */}
      <g className="np-dimg" fill="none" strokeLinecap="butt">
        {walls.walls.map((w, i) => <path key={i} className={`np-wl${w.outer ? " ow" : ""}`} data-dr="w" d={w.d} />)}
      </g>
      <g className="np-dimg" fill="none">{walls.doors.map((d, i) => <path key={i} className="np-fu" data-dr="f" d={d} />)}</g>
      {/* Fluchtweg-Schienen */}
      <g fill="none">
        {lanes.map((l) => {
          const age = ageOf(l.lastTs), col = decay(age, pal);
          return l.animated ? (
            <g key={l.key} className={`np-lane${exitFilter && l.exit !== exitFilter ? " np-lane-dim" : ""}${selSession === l.sid ? " np-lane-sel" : ""}`}>
              <path className="np-lh np-hit" d={pathStr(l.pts)} onClick={() => onSession(l.sid)} fill="none" stroke="transparent" strokeWidth={14} />
              {l.inner.length > 1 && <path className="np-ln off" d={pathStr(l.inner)} style={{ stroke: "var(--sig)", strokeWidth: 1, opacity: 0.75 }} />}
              <path className="np-ln" d={pathStr(offsetPath(l.outer, -5.5))} /><path className="np-ln" d={pathStr(offsetPath(l.outer, 5.5))} />
              <path className="np-je" d={`M${L.jx} ${l.pts[l.pts.length - 1][1] - 5.5}V${l.pts[l.pts.length - 1][1] + 5.5}`} style={{ stroke: col.color }} />
            </g>
          ) : (
            <g key={l.key} className={`np-lane thin${exitFilter && l.exit !== exitFilter ? " np-lane-dim" : ""}${selSession === l.sid ? " np-lane-sel" : ""}`}><path className="np-lh np-hit" d={pathStr(l.pts)} onClick={() => onSession(l.sid)} fill="none" stroke="transparent" strokeWidth={14} /><path className="np-ln off" d={pathStr(l.pts)} /></g>
          );
        })}
        {EXITS.map((e) => { const y = ex(e.id), on = exitOn(e.id); return <path key={e.id} className={`np-ln${on ? "" : " off"}`} d={`M${L.wallX + 4} ${y}H${L.wallX + 18}M${L.wallX + 14} ${y - 4}l4 4-4 4`} />; })}
      </g>
      {/* Inventar */}
      <g className="np-dimg">
        {inv.map((v) => v.items.map((it) => {
          const d = decay(ageOf(touchTs.get(it.f)), pal), hot = d.f > GLOW_MIN;
          return <Sym key={it.f} k={SHAPES[v.r.idx % SHAPES.length]} x={it.pos[0]} y={it.pos[1]} hot={hot} color={d.color} fill={mixHex(pal.f1, pal.lit, d.f)} path={it.f} onHover={onNoteHover} onLeave={onNoteLeave} onOpen={onNote} />;
        }))}
        {inv.map((v) => v.more > 0 && v.sl.cap > 0 && <text key={`m${v.r.idx}`} className="np-sm" x={v.moreAt[0]} y={v.moreAt[1] + 4} textAnchor="middle" style={{ fill: "var(--tx2)" }}>{`+${v.more}`}</text>)}
      </g>
      <Arrows lanes={lanes} run={!reduce && focus === "arbeitet"} palKey={palKey} nowMs={nowMs} exitFilter={exitFilter} />
      {/* Jetzt-Kante */}
      <g className="np-tx0">
        <path d={`M${L.jx} ${H.y - 6}V${H.y + H.h + 6}`} fill="none" stroke="var(--tx)" strokeWidth={0.75} />
        <path d={(() => { let d = ""; for (let y = H.y + 10; y <= H.y + H.h; y += 20) d += `M${L.jx - 3} ${y}h6`; return d; })()} stroke="var(--tx)" strokeWidth={0.75} fill="none" />
        <text className="np-dvb" x={L.jx} y={H.y - 10} textAnchor="middle" style={{ letterSpacing: ".18em" }}>JETZT</text>
      </g>
      {/* Ausgänge */}
      <g fill="none">
        {EXITS.map((e) => {
          const on = exitOn(e.id), sel = exitFilter === e.id, y = ex(e.id);
          return (
            <g key={e.id} {...act(() => onExit(e.id))} className={`np-hit np-exb${sel ? " sel" : ""}`} data-exit={e.id} aria-pressed={sel}
              aria-label={`Ausgang ${e.label}: nur dieses Werkzeug der letzten 15 Minuten zeigen`}>
              <rect className="np-exh" x={signX - 8} y={y - 24} width={104} height={62} fill="transparent" stroke="none" />
              {sel && <rect className="np-exsel" x={signX + 1} y={y - 19} width={38} height={38} fill="var(--lit)" stroke="none" />}
              <Sign x={signX} y={y - 20} kind={e.id} on={on || sel} />
              <text className={`np-ex ${on || sel ? "on" : "off"}`} x={signX + 20} y={y + 33}>{e.label}</text>
            </g>
          );
        })}
        {/* Kein data-cand: der Tab-Zyklus der Halle läuft über die Zeilen von „Braucht dich“ und „Läuft jetzt“. */}
        <g {...act(onDoor)} aria-expanded={cardOpen}
          aria-label={waiting > 0 ? `Freigabe-Tür: ${waiting === 1 ? "1 Freigabe wartet" : `${waiting} Freigaben warten`}. In „Braucht dich“ entscheiden` : "Freigabe-Tür geschlossen, keine Freigabe wartet"}>
          <rect className="np-exh" x={L.wallX - 8} y={ex("write") - 22} width={20} height={44} fill="transparent" stroke="none" />
          {waiting > 0
            ? <rect className="np-door" x={L.wallX - 3} y={ex("write") - 18} width={7} height={36} fill="var(--red)" stroke="none" />
            : <rect x={L.wallX - 2.5} y={ex("write") - 18} width={6} height={36} fill="none" stroke="var(--l2)" strokeWidth={1.5} />}
        </g>
        {waiting > 0 && focus === "freigabe" && (
          <g className="np-fa" fill="var(--red)" stroke="none">
            <rect x={L.jx - 130} y={ex("write") + 14} width={L.wallX - 8 - (L.jx - 130)} height={2.4} />
            <path d={`M${L.wallX - 8} ${ex("write") + 7.2}l9 8.2-9 8.2z`} />
          </g>
        )}
        {/* Sammelplatz */}
        <g className="np-sg off" transform={`translate(${signX},${ex("sammel") - 24})`}>
          <rect className="np-sgr" data-dr="s" x={1} y={1} width={38} height={38} />
          <path className="np-sgf" d="M20 4 15 11H25ZM20 36 15 29H25ZM5 20 12 15V25ZM35 20 28 15V25Z" />
          <circle className="np-sgf" cx={20} cy={20} r={2.6} />
        </g>
        {waiting > 0 ? (
          <g className="np-door np-hit" onClick={onDoor} transform={`translate(${signX},${ex("tuer") - 20})`} stroke="none">
            <rect width={36} height={36} fill="var(--red)" />
            <rect x={9} y={17} width={18} height={12} fill="var(--bg)" />
            <path d="M12.5 17V13a5.5 5.5 0 0 1 11 0V17" fill="none" stroke="var(--bg)" strokeWidth={2.6} />
            <rect x={17} y={21} width={2} height={5} fill="var(--red)" />
          </g>
        ) : (
          <g className="np-hit" onClick={onDoor} transform={`translate(${signX},${ex("tuer") - 20})`} opacity={0.6}>
            <rect x={1} y={1} width={34} height={34} fill="none" stroke="var(--l2)" strokeWidth={1.5} />
            <rect x={9} y={17} width={18} height={12} fill="none" stroke="var(--l2)" strokeWidth={1.5} />
            <path d="M12.5 17V13a5.5 5.5 0 0 1 11 0V17" fill="none" stroke="var(--l2)" strokeWidth={1.5} />
          </g>
        )}
        {/* Nordpfeil (oben rechts im Rand) */}
        <g opacity={0.85}>
          <path d={`M${signX + 12} ${H.y - 4}V${H.y - 22}`} stroke="var(--tx2)" strokeWidth={1.2} />
          <path d={`M${signX + 12} ${H.y - 30}l-5 12 5-3zM${signX + 12} ${H.y - 30}l5 12-5-3z`} fill="var(--tx2)" stroke="none" />
        </g>
      </g>
      {/* Beschriftung rechts */}
      <g>
        <text className="np-ex off np-small" x={signX + 20} y={ex("sammel") + 36}>SAMMELPLATZ</text>
        <text className="np-lg np-mid" x={signX + 20} y={ex("sammel") + 52}>{`${sammel.angekommen} angekommen`}</text>
        <text className="np-lg np-mid" x={signX + 20} y={ex("sammel") + 67}>{`${sammel.unterwegs} unterwegs`}</text>
        {waiting > 0
          ? <><text className="np-ex" x={signX + 20} y={ex("tuer") + 34} style={{ fill: "var(--red)" }}>FREIGABE</text><text className="np-lg np-mid" x={signX + 20} y={ex("tuer") + 49} style={{ fill: "var(--red)" }}>{`${waiting} wartet`}</text></>
          : <><text className="np-ex off" x={signX + 20} y={ex("tuer") + 34}>FREIGABE</text><text className="np-lg np-mid" x={signX + 20} y={ex("tuer") + 49}>keine offen</text></>}
        <text className="np-ex off" x={signX + 28} y={H.y - 12} style={{ textAnchor: "start" }}>N</text>
      </g>
      {/* Raumnamen und Notizanzahl */}
      <g>
        {L.rooms.map((r) => {
          const ts = r.zone.files.reduce((m, f) => Math.max(m, touchTs.get(f) ?? 0), 0) || undefined;
          const hot = decay(ageOf(ts), pal).f > GLOW_MIN;
          const st = { fill: hot ? "var(--tx)" : "var(--tx2)" };
          return (
            <g key={r.idx} className="np-tx0">
              <text className="np-rn" x={r.x + 9} y={r.y + 25} style={{ ...st, fontSize: r.head.px }}>{r.head.abbr && <title>{zoneTitle(r.zone)}</title>}{r.head.name}</text>
              <text className="np-cn" x={r.head.two ? r.x + 9 : r.x + r.w - 9} y={r.head.two ? r.y + 51 : r.y + 26} textAnchor={r.head.two ? "start" : "end"} style={st}>{r.zone.count}</text>
            </g>
          );
        })}
      </g>
      {/* Maßketten (nur ab 1440 px) */}
      {dims && (
        <g className="np-ch np-tx0">
          {bnd.cols.map((b, i) => <path key={`c${i}`} d={`M${b.a} ${H.y - 30}V${H.y - 4}`} stroke="var(--l1)" strokeWidth={0.5} fill="none" />)}
          <path d={`M${bnd.cols[bnd.cols.length - 1].b} ${H.y - 30}V${H.y - 4}`} stroke="var(--l1)" strokeWidth={0.5} fill="none" />
          {bnd.cols.map((b, i) => <DimH key={`h${i}`} x1={b.a} x2={b.b} y={H.y - 14} txt={`n ${b.n}`} col="var(--l1)" cls="np-dv" />)}
          {bnd.rows.map((b, i) => <path key={`r${i}`} d={`M${H.x - 30} ${b.a}H${H.x - 4}`} stroke="var(--l1)" strokeWidth={0.5} fill="none" />)}
          <path d={`M${H.x - 30} ${bnd.rows[bnd.rows.length - 1].b}H${H.x - 4}`} stroke="var(--l1)" strokeWidth={0.5} fill="none" />
          {bnd.rows.map((b, i) => <DimV key={`v${i}`} x={H.x - 14} y1={b.a} y2={b.b} txt={`n ${b.n}`} col="var(--l1)" cls="np-dv" />)}
          {hovered ? (
            <g data-hz={zoneKey(hovered.zone)}>
              <path d={`M${hovered.x} ${H.y - 34}V${H.y}M${hovered.x + hovered.w} ${H.y - 34}V${H.y}M${H.x - 28} ${hovered.y}H${H.x}M${H.x - 28} ${hovered.y + hovered.h}H${H.x}`} stroke="var(--tx)" strokeWidth={0.5} strokeDasharray="3 2" fill="none" />
              <DimH x1={hovered.x} x2={hovered.x + hovered.w} y={H.y - 34} txt={`${hovered.zone.name.toUpperCase()} · ${notizen(hovered.zone.count)}`} col="var(--tx)" cls="np-dvb" />
              <DimV x={H.x - 28} y1={hovered.y} y2={hovered.y + hovered.h} txt={notizen(hovered.zone.count)} col="var(--tx)" cls="np-dvb" />
            </g>
          ) : <DimH x1={H.x} x2={H.x + H.w} y={H.y - 34} txt={`Σ ${notizen(total)} · ${L.rooms.length} Zonen`} col="var(--l2)" cls="np-dv" />}
        </g>
      )}
      {/* Legende + Nachleucht-Skala (nicht in der Karte: dort zählt jeder Pixel Höhe) */}
      {!L.mini && <g className="np-tx0">
        {legendEls}
        <text className="np-dvb" x={H.x} y={sw} style={{ fontSize: 14, letterSpacing: ".1em" }}>NACHLEUCHTEN · 15 MIN</text>
        {Array.from({ length: 15 }, (_, k) => <rect key={k} className="np-sw" x={swX + k * 14} y={sw - 11} width={13} height={12} style={{ fill: decay(k * 60 + 30, pal).color }} />)}
        <path d={`M${swX} ${sw + 3}v4M${swX + 70} ${sw + 3}v4M${swX + 140} ${sw + 3}v4M${swX + 210} ${sw + 3}v4`} stroke="var(--l2)" strokeWidth={0.75} fill="none" />
        <text className="np-sm" x={swX} y={sw + 20}>0</text>
        <text className="np-sm" x={swX + 70} y={sw + 20} textAnchor="middle">5</text>
        <text className="np-sm" x={swX + 140} y={sw + 20} textAnchor="middle">10</text>
        <text className="np-sm" x={swX + 210} y={sw + 20} textAnchor="end">15 min</text>
      </g>}
      {/* Spur eines Subagents (nur Vault-Notizen; Reihenfolge = zeitlich) */}
      {tracePts.length > 0 && (
        <g className="np-trace" fill="none" stroke="var(--lit)" strokeWidth={2} data-trace={tracePts.length}>
          {tracePts.length > 1 && <path d={tracePts.map((q, i) => `${i ? "L" : "M"}${r1(q.x)} ${r1(q.y)}`).join("")} strokeDasharray="6 3" />}
          {tracePts.map((q, i) => (
            <g key={i}>
              <rect x={r1(q.x - 12)} y={r1(q.y - 12)} width={24} height={24} />
              <text x={r1(q.x + 14)} y={r1(q.y - 8)} stroke="none" style={{ font: "700 12px var(--mono)", fill: "var(--lit)" }}>{i + 1}</text>
            </g>
          ))}
        </g>
      )}
      {/* Sie sind hier */}
      {you && youPos && box && (
        <g className="np-you">
          <circle cx={r1(youPos.x)} cy={r1(youPos.y)} r={11} fill="none" stroke="var(--tx)" strokeWidth={1.6} />
          <path d={`M${r1(youPos.x - 17)} ${r1(youPos.y)}h4M${r1(youPos.x + 13)} ${r1(youPos.y)}h4M${r1(youPos.x)} ${r1(youPos.y - 17)}v4M${r1(youPos.x)} ${r1(youPos.y + 13)}v4`} stroke="var(--tx)" strokeWidth={1.6} fill="none" />
          <path d={(() => { const px = Math.min(Math.max(youPos.x, box.x), box.x + box.w), py = Math.min(Math.max(youPos.y, box.y), box.y + box.h), dx = px - youPos.x, dy = py - youPos.y, n = Math.hypot(dx, dy) || 1; return `M${r1(youPos.x + (dx / n) * 11)} ${r1(youPos.y + (dy / n) * 11)}L${r1(px)} ${r1(py)}`; })()} stroke="var(--tx)" strokeWidth={1.2} fill="none" />
          <rect x={box.x} y={box.y} width={box.w} height={box.h} style={{ fill: "var(--f2)", stroke: "var(--tx)" }} strokeWidth={1.2} />
          <text x={box.x + 8} y={box.y + 20} style={{ font: "800 18px var(--disp)", letterSpacing: ".1em", fill: "var(--tx)" }}>SIE SIND HIER</text>
          <text className="np-sm" x={box.x + 8} y={box.y + 38} style={{ fill: "var(--tx)" }}><title>{you.path}</title>{shortPath(you.path)}</text>
          <text className="np-sm" x={box.x + 8} y={box.y + 55} style={{ fill: "var(--tx2)" }}>{`berührt · vor ${fmtAge(ageOf(you.ts))}`}</text>
        </g>
      )}
      {/* Marker der Sessions (Bezug zu Detail A/B/C) */}
      <g>
        {markers.map((m) => (
          <g key={m.sid} {...act(() => onSession(m.sid))} className={`np-mk np-hit${selSession === m.sid ? " sel" : ""}`} data-mk={m.label} aria-pressed={selSession === m.sid} aria-label={`Session ${m.label}: Ereignisstrom zeigen`}>
            <circle cx={r1(m.x)} cy={r1(m.y)} r={9} style={{ fill: "var(--bg)", stroke: m.label === "A" ? "var(--tx)" : "var(--l2)" }} strokeWidth={1.5} />
            <text x={r1(m.x)} y={r1(m.y + 4.8)} textAnchor="middle" style={{ font: "800 14px var(--disp)", fill: m.label === "A" ? "var(--tx)" : "var(--tx2)" }}>{m.label}</text>
          </g>
        ))}
      </g>
    </svg>
  );
}

