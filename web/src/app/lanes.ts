// Fluchtwege aus echten Sessions: Marker (A/B/C) im Raum der zuletzt berührten Notiz, Pfeilketten zu den Ausgängen BASH / READ / WRITE.
import { arrowRhythm, laneLength, routeLane, zoneIndexOf, type Layout, type Pt, type Zone } from "./plan";
import { exitOf, sessionTakt, type ExitId, type Session, type Touch } from "./halle-model";

export interface Marker { sid: string; label: string; x: number; y: number; room: number; corner: boolean }
export interface LaneModel {
  key: string; sid: string; label: string; exit: ExitId; pts: Pt[]; inner: Pt[]; outer: Pt[]; len: number; lenJ: number;
  animated: boolean; lastTs: number; pitch: number; speed: number;
}

const LABELS = ["A", "B", "C"];
const WINDOW_MS = 15 * 60_000;

/** `sessions` sind die Top-3 (A, B, C). Nur die erste, falls sie arbeitet, ist animiert. */
export function buildLanes(L: Layout, sessions: Session[], touches: Touch[], zones: Zone[], nowMs: number): { markers: Marker[]; lanes: LaneModel[] } {
  const markers: Marker[] = [];
  const perRoom = new Map<number, number>();
  sessions.forEach((s, i) => {
    const t = touches.find((x) => x.by === s.project);
    const room = t ? zoneIndexOf(t.path, zones) : -1;
    let x: number, y: number;
    if (room >= 0 && L.rooms[room]) {
      const r = L.rooms[room], k = perRoom.get(room) ?? 0; perRoom.set(room, k + 1);
      x = r.x + r.w - 20;
      y = Math.min(r.y + r.h - 16, Math.max(r.y + r.head.h + 12, r.y + r.h * 0.55 + k * 24));
    } else { x = L.gangX + 22; y = L.hall.y + 28 + i * 26; }
    markers.push({ sid: s.id, label: LABELS[i] ?? "?", x, y, room: room >= 0 ? room : -1, corner: room < 0 });
  });
  const exitY = (id: ExitId) => L.slots.find((s) => s.id === id)!.y;
  const specs: { s: Session; i: number; exit: ExitId; ts: number }[] = [];
  sessions.forEach((s, i) => {
    const last = new Map<ExitId, number>();
    for (const e of s.events) { const ex = exitOf(e.tool); if (ex && nowMs - e.ts < WINDOW_MS && !last.has(ex)) last.set(ex, e.ts); }
    for (const [exit, ts] of last) specs.push({ s, i, exit, ts });
  });
  const order: ExitId[] = ["bash", "read", "write"];
  specs.sort((a, b) => order.indexOf(a.exit) - order.indexOf(b.exit) || a.i - b.i);
  const n = specs.length;
  const gap = n > 1 ? Math.min(9, Math.max(4, (L.jx - 14 - (L.gangX + 12)) / (n - 1))) : 0;
  const lanes: LaneModel[] = [];
  specs.forEach((sp, k) => {
    const m = markers[sp.i];
    const kinds = specs.filter((q) => q.i === sp.i);
    const idx = kinds.indexOf(sp);
    const oy = m.y + (idx - (kinds.length - 1) / 2) * 12;
    const origin: Pt = [m.x + 9, oy];
    const pts = routeLane(origin, exitY(sp.exit), L.gangX + 12 + k * gap, L.wallX + 2);
    const len = laneLength(pts);
    // Im Raum nur dünne Leitlinie; Doppelschiene und Pfeile laufen im Gang (freie Fläche) bis zur Jetzt-Kante
    const inner: Pt[] = origin[0] < L.gangX ? [origin, [L.gangX, oy]] : [];
    const outer = routeLane([Math.max(origin[0], L.gangX), oy], exitY(sp.exit), L.gangX + 12 + k * gap, L.wallX + 2);
    const takt = sessionTakt(sp.s);
    const { pitch, speed } = arrowRhythm(takt);
    lanes.push({ key: `${sp.s.id}-${sp.exit}`, sid: sp.s.id, label: m.label, exit: sp.exit, pts, inner, outer, len, lenJ: Math.max(0, laneLength(outer) - (L.wallX + 2 - L.jx)), animated: sp.i === 0 && sp.s.status === "arbeitet", lastTs: sp.ts, pitch, speed });
  });
  return { markers, lanes };
}
