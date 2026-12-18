// Geometrie des Nachleuchtplans: Zonen aus dem Vault-Baum, deterministische Squarified-Treemap, Wände mit Türlücken,
// Maßketten-Bänder, Inventar-Slots und Fluchtweg-Routen. Rein und ohne DOM (getestet in server/src/plan.test.ts).

export interface TreeLike { name: string; path: string; type: "dir" | "file"; children?: TreeLike[] }
/** `path` = voller Ordnerpfad (Tooltip); `id` ist eindeutig (Ordnerpfad, "" = Wurzel, OTHER_ID = Sonstige). */
export interface Zone { id: string; name: string; count: number; files: string[]; other?: boolean; root?: boolean; path?: string }
export interface Rect { x: number; y: number; w: number; h: number }
export type Pt = [number, number];

export const OTHER_ID = "\u0000sonstige";

const collect = (n: TreeLike, out: string[]) => { if (n.type === "file") out.push(n.path); else n.children?.forEach((c) => collect(c, out)); };

/** Zielgröße der Raumaufteilung: weniger Zonen oder eine zu große Zone werden nach Unterordnern geteilt. */
export const MIN_ZONES = 7;
export const MAX_SHARE = 0.4;

interface Cand { zone: Zone; node?: TreeLike }
const dirCand = (n: TreeLike): Cand | null => {
  const files: string[] = []; collect(n, files);
  return files.length ? { zone: { id: n.path, name: n.name, path: n.path, count: files.length, files }, node: n } : null;
};
const subDirs = (n: TreeLike): Cand[] => (n.children ?? []).filter((c) => c.type === "dir").map(dirCand).filter((c): c is Cand => !!c);
const canSplit = (c: Cand) => !!c.node && subDirs(c.node).length > 0;
const bySize = (a: Cand, b: Cand) => b.zone.count - a.zone.count || a.zone.name.localeCompare(b.zone.name, "de") || (a.zone.id < b.zone.id ? -1 : 1);

/**
 * Zonen = Räume. Start: Top-Ordner (Wurzel-Dateien als „Wurzel“). Bei weniger als MIN_ZONES Zonen oder einer Zone über MAX_SHARE aller Notizen
 * wird die größte teilbare Zone nach ihren Unterordnern aufgeteilt (rekursiv, solange nicht ~10 Zonen erreicht sind); ihre direkten Dateien bleiben
 * als kleine Restzone unter dem Ordnernamen. Höchstens `max` größte Zonen, der Rest wird zu „Sonstige“ (nur wenn es mehr als max+1 gibt).
 */
export function zonesFromTree(tree: TreeLike[], max = 9): Zone[] {
  let cs: Cand[] = [];
  const rootFiles: string[] = [];
  for (const n of tree) {
    if (n.type === "file") { rootFiles.push(n.path); continue; }
    const c = dirCand(n); if (c) cs.push(c);
  }
  if (rootFiles.length) cs.push({ zone: { id: "", name: "Wurzel", count: rootFiles.length, files: rootFiles, root: true } });
  const total = cs.reduce((a, c) => a + c.zone.count, 0);
  for (;;) {
    cs.sort(bySize);
    if (!cs.length || cs.length >= max + 1) break;
    const big = cs[0];
    const target = big.zone.count > total * MAX_SHARE && canSplit(big) ? big : cs.length < MIN_ZONES ? cs.find(canSplit) : undefined;
    if (!target) break;
    const direct = (target.node!.children ?? []).filter((c) => c.type === "file").map((c) => c.path);
    const parts = subDirs(target.node!);
    if (direct.length) parts.push({ zone: { id: target.zone.id, name: target.zone.name, path: target.zone.path, count: direct.length, files: direct } });
    cs = [...cs.filter((c) => c !== target), ...parts];
  }
  const zs = cs.map((c) => c.zone);
  if (zs.length <= max + 1) return zs;
  const keep = zs.slice(0, max);
  const files = zs.slice(max).flatMap((z) => z.files);
  keep.push({ id: OTHER_ID, name: "Sonstige", count: files.length, files, other: true });
  return keep;
}

/** Eindeutiger Schlüssel einer Zone für data-room (Name allein ist bei gleichnamigen Unterordnern nicht eindeutig). */
export const zoneKey = (z: Zone) => (z.other || !z.id ? z.name : z.id);
/** Beschriftung für Tooltips: voller Ordnerpfad. */
export const zoneTitle = (z: Zone) => (z.path && z.path !== z.name ? z.path : z.name);

const dirname = (f: string) => { const i = f.lastIndexOf("/"); return i < 0 ? "" : f.slice(0, i); };
const idxCache = new WeakMap<Zone[], { file: Map<string, number>; dir: Map<string, number> }>();
const indexOfZones = (zones: Zone[]) => {
  const hit = idxCache.get(zones); if (hit) return hit;
  const m = { file: new Map<string, number>(), dir: new Map<string, number>() };
  zones.forEach((z, k) => z.files.forEach((f) => { if (!m.file.has(f)) m.file.set(f, k); }));
  zones.forEach((z, k) => z.files.forEach((f) => { const d = dirname(f); if (d && !m.dir.has(d)) m.dir.set(d, k); })); // direkter Ordner zuerst
  zones.forEach((z, k) => z.files.forEach((f) => { for (let d = dirname(f); d; d = dirname(d)) if (!m.dir.has(d)) m.dir.set(d, k); }));
  idxCache.set(zones, m);
  return m;
};

/** Index der Zone zu einem Notizpfad (-1, wenn keine passt). Findet auch Notizen in „Sonstige“ (z. B. Wurzel); unbekannte Pfade über den nächsten bekannten Ordner. */
export function zoneIndexOf(path: string, zones: Zone[]): number {
  const m = indexOfZones(zones);
  const k = m.file.get(path);
  if (k !== undefined) return k;
  for (let d = dirname(path); d; d = dirname(d)) { const j = m.dir.get(d); if (j !== undefined) return j; }
  return -1;
}

// ── Treemap ───────────────────────────────────────────────────────────────
const worst = (sum: number, max: number, min: number, side: number) => Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));

/** Squarified Treemap (Bruls et al.): Rechtecke in Eingabereihenfolge, Flächen ∝ Gewicht, ganzzahlige gemeinsame Kanten. */
export function squarify(weights: number[], r: Rect): Rect[] {
  const n = weights.length;
  if (!n) return [];
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const order = weights.map((_, i) => i).sort((a, b) => weights[b] - weights[a] || a - b);
  const area = order.map((i) => (weights[i] / total) * r.w * r.h);
  const raw: { x: number; y: number; w: number; h: number }[] = new Array(n);
  let x = r.x, y = r.y, w = r.w, h = r.h, i = 0;
  while (i < n) {
    const side = Math.min(w, h);
    let sum = area[i], j = i + 1, cur = worst(sum, area[i], area[i], side);
    while (j < n) {
      const s2 = sum + area[j], c2 = worst(s2, area[i], area[j], side);
      if (c2 > cur) break;
      sum = s2; cur = c2; j++;
    }
    if (w >= h) { // Zeile = Spalte links
      const t = sum / h; let yy = y;
      for (let k = i; k < j; k++) { const hh = area[k] / t; raw[order[k]] = { x, y: yy, w: t, h: hh }; yy += hh; }
      x += t; w -= t;
    } else { // Zeile oben
      const t = sum / w; let xx = x;
      for (let k = i; k < j; k++) { const ww = area[k] / t; raw[order[k]] = { x: xx, y, w: ww, h: t }; xx += ww; }
      y += t; h -= t;
    }
    i = j;
  }
  return raw.map((q) => { const x0 = Math.round(q.x), y0 = Math.round(q.y), x1 = Math.round(q.x + q.w), y1 = Math.round(q.y + q.h); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; });
}

// ── Layout ────────────────────────────────────────────────────────────────
export interface RoomHead { two: boolean; h: number; name: string; /** Schriftgröße des Raumnamens in px (20 bis 12) */ px: number; /** Kürzel statt Name (Vollname steht im title) */ abbr: boolean }
export interface Room extends Rect { idx: number; zone: Zone; head: RoomHead }
export interface ExitSlot { id: "bash" | "read" | "write" | "tuer" | "sammel"; y: number }
export interface Layout {
  w: number; h: number; dims: boolean;
  /** Plan als Karte: ohne Legende und Nachleucht-Skala. */
  mini: boolean;
  hall: Rect; tree: Rect; gangX: number; wallX: number; jx: number;
  /** Fläche des Außenraums (Azure DevOps / GitHub) rechts neben den Ausgängen; null ohne Platz oder ohne `ext`. */
  aussen: Rect | null;
  rooms: Room[]; slots: ExitSlot[]; legendY: number; scaleY: number;
}

const NAME_PX = 9.9; // Näherung für Big Shoulders Stencil 20 px (konservativ, inkl. Sperrung)
const COUNT_PX = 12; // Ziffern 24 px

export const MIN_NAME_PX = 12;
/**
 * Raumkopf: Name (20 px) und Notizanzahl (24 px) in einer Zeile, wenn es passt, sonst untereinander.
 * Passt der Name auch dann nicht, schrumpft die Schrift bis 12 px; erst darunter folgt ein Kürzel mit Punkt (nie „…“), der Vollname steht im title.
 */
export function roomHead(name: string, count: number, w: number): RoomHead {
  const up = name.toUpperCase();
  const cw = String(count).length * COUNT_PX + 6;
  const avail = w - 18;
  const per = (px: number) => (NAME_PX * px) / 20;
  if (up.length * per(20) + cw + 6 <= avail) return { two: false, h: 36, name: up, px: 20, abbr: false };
  for (let px = 20; px >= MIN_NAME_PX; px--) if (up.length * per(px) <= avail) return { two: true, h: 58, name: up, px, abbr: false };
  const fit = Math.max(2, Math.floor(avail / per(MIN_NAME_PX)));
  return up.length > fit ? { two: true, h: 58, name: `${up.slice(0, Math.max(1, fit - 1))}.`, px: MIN_NAME_PX, abbr: true } : { two: true, h: 58, name: up, px: MIN_NAME_PX, abbr: false };
}

/** Reihenfolge der Notizen einer Zone: zuletzt von einer Session berührt, dann zuletzt geändert, dann alphabetisch. */
export const orderNotes = (files: string[], touchTs: Map<string, number>, mtimes: Map<string, number>) =>
  [...files].sort((a, b) => (touchTs.get(b) ?? 0) - (touchTs.get(a) ?? 0) || (mtimes.get(b) ?? 0) - (mtimes.get(a) ?? 0) || a.localeCompare(b, "de"));

/** Mindestanteil der Fläche je Raum (damit auch kleine Zonen lesbar bleiben), Rest proportional zur Notizanzahl. */
export const MIN_SHARE = 0.045;

/** `ext` = Breite (px) für den Außenraum rechts neben den Ausgängen; die Treemap wird dafür schmaler (0 = kein Außenraum).
 *  `mini` = Plan als Karte (Halle-Arbeitstisch): ohne Legende/Skala darunter, Ausgänge rücken zusammen, damit der Sammelplatz in die Höhe passt. */
export function buildLayout(zones: Zone[], w: number, h: number, dims: boolean, ext = 0, mini = false): Layout {
  const ml = dims ? 52 : 10, mt = dims ? 60 : 30, exitsW = 104, bottom = mini ? 14 : 68;
  const wallX = Math.max(ml + 200, w - exitsW - ext);
  const hall: Rect = { x: ml, y: mt, w: wallX - ml, h: Math.max(120, h - mt - bottom) };
  const gang = Math.round(Math.min(150, Math.max(96, hall.w * 0.17)));
  const tree: Rect = { x: hall.x, y: hall.y, w: hall.w - gang, h: hall.h };
  const total = zones.reduce((a, z) => a + z.count, 0) || 1;
  const rects = squarify(zones.map((z) => Math.max(z.count, total * MIN_SHARE)), tree);
  const rooms: Room[] = zones.map((z, idx) => ({ idx, zone: z, ...rects[idx], head: roomHead(z.name, z.count, rects[idx].w) }));
  // Ausgänge untereinander: BASH, READ, WRITE, (Freigabe-Tür), Sammelplatz; der Abstand wächst mit der Hallenhöhe
  const names: ExitSlot["id"][] = ["bash", "read", "write", "tuer", "sammel"];
  // Mini: der Sammelplatz braucht ~97 px unter seinem Slot (Schild + drei Zeilen), also höchstens (Höhe - 97) / 4.
  const pitch = mini ? Math.min(82, Math.max(40, (hall.h - 97) / 4)) : Math.min(82, Math.max(58, hall.h * 0.17));
  const slots = names.map((id, i) => ({ id, y: Math.round(hall.y + 34 + i * pitch + (id === "sammel" ? 10 : 0)) }));
  const ax = wallX + exitsW + 6;
  const aussen: Rect | null = ext > 0 && w - ax - 4 >= 110 ? { x: ax, y: hall.y, w: w - ax - 4, h: hall.h } : null;
  return { w, h, dims, mini, hall, tree, gangX: tree.x + tree.w, wallX, jx: wallX - 38, aussen, rooms, slots, legendY: hall.y + hall.h + 20, scaleY: hall.y + hall.h + 44 };
}

// ── Wände und Türen ───────────────────────────────────────────────────────
export interface Wall { d: string; outer: boolean }
export interface WallSet { walls: Wall[]; doors: string[] }
type Iv = [number, number];

const mergeIv = (ivs: Iv[]): Iv[] => {
  const s = [...ivs].sort((a, b) => a[0] - b[0]); const out: Iv[] = [];
  for (const iv of s) { const l = out[out.length - 1]; if (l && iv[0] <= l[1]) l[1] = Math.max(l[1], iv[1]); else out.push([iv[0], iv[1]]); }
  return out;
};
const subtract = (ivs: Iv[], cuts: Iv[]): Iv[] => {
  let seg = ivs;
  for (const c of cuts) {
    const out: Iv[] = [];
    for (const s of seg) {
      if (c[1] <= s[0] || c[0] >= s[1]) { out.push(s); continue; }
      if (c[0] > s[0]) out.push([s[0], c[0]]);
      if (c[1] < s[1]) out.push([c[1], s[1]]);
    }
    seg = out;
  }
  return seg;
};
const seg = (o: "h" | "v", c: number, a: number, b: number) => (o === "h" ? `M${a} ${c}H${b}` : `M${c} ${a}V${b}`);

const DOOR = 24;
/** Wandlinien aller Räume (dedupliziert), Türlücken zwischen Nachbarräumen und zum Gang, Durchlässe für Fluchtwege (laneYs am Gang, exitYs an der Außenwand). */
export function buildWalls(L: Layout, laneYs: number[], exitYs: number[]): WallSet {
  const lines = new Map<string, { o: "h" | "v"; c: number; iv: Iv[] }>();
  const add = (o: "h" | "v", c: number, a: number, b: number) => { const k = o + c; const e = lines.get(k) ?? lines.set(k, { o, c, iv: [] }).get(k)!; e.iv.push([a, b]); };
  const T = L.tree, right = T.x + T.w, bottom = T.y + T.h;
  for (const r of L.rooms) {
    if (r.y > T.y) add("h", r.y, r.x, r.x + r.w);
    if (r.y + r.h < bottom) add("h", r.y + r.h, r.x, r.x + r.w);
    if (r.x > T.x) add("v", r.x, r.y, r.y + r.h);
    add("v", r.x + r.w, r.y, r.y + r.h); // rechts: Nachbar oder Gang
  }
  const cuts = new Map<string, Iv[]>();
  const doors: string[] = [];
  const cut = (o: "h" | "v", c: number, a: number, b: number) => { const k = o + c; (cuts.get(k) ?? cuts.set(k, []).get(k)!).push([a, b]); };
  const swing = (o: "h" | "v", c: number, a: number, dir: 1 | -1) => {
    const hx = o === "v" ? c : a, hy = o === "v" ? a : c;
    const cx = o === "v" ? c : a + DOOR, cy = o === "v" ? a + DOOR : c;
    const ox = o === "v" ? c + dir * DOOR : a, oy = o === "v" ? a : c + dir * DOOR;
    const sw = o === "v" ? (dir > 0 ? 0 : 1) : (dir > 0 ? 1 : 0);
    doors.push(`M${hx} ${hy}L${ox} ${oy}M${cx} ${cy}A${DOOR} ${DOOR} 0 0 ${sw} ${ox} ${oy}`);
  };
  const R = L.rooms;
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
    const a = R[i], b = R[j];
    const ov = (a1: number, a2: number, b1: number, b2: number): Iv | null => { const lo = Math.max(a1, b1), hi = Math.min(a2, b2); return hi - lo >= 52 ? [lo, hi] : null; };
    let o: "h" | "v" | null = null, c = 0, iv: Iv | null = null;
    if (a.x + a.w === b.x) { o = "v"; c = b.x; iv = ov(a.y, a.y + a.h, b.y, b.y + b.h); }
    else if (b.x + b.w === a.x) { o = "v"; c = a.x; iv = ov(a.y, a.y + a.h, b.y, b.y + b.h); }
    else if (a.y + a.h === b.y) { o = "h"; c = b.y; iv = ov(a.x, a.x + a.w, b.x, b.x + b.w); }
    else if (b.y + b.h === a.y) { o = "h"; c = a.y; iv = ov(a.x, a.x + a.w, b.x, b.x + b.w); }
    if (!o || !iv) continue;
    const pos = Math.round(iv[0] + (iv[1] - iv[0]) * (0.4 + ((i * 7 + j * 3) % 3) * 0.1) - DOOR / 2);
    cut(o, c, pos, pos + DOOR);
    swing(o, c, pos, ((i + j) % 2 ? 1 : -1) as 1 | -1);
  }
  for (const r of R) { // Tür zum Gang
    if (r.x + r.w !== right) continue;
    const pos = Math.round(r.y + r.h * 0.5 - DOOR / 2);
    cut("v", right, pos, pos + DOOR);
    swing("v", right, pos, 1);
  }
  for (const y of laneYs) cut("v", right, y - 12, y + 12); // Fluchtwege laufen durch die Gangwand
  const walls: Wall[] = [];
  for (const [k, e] of lines) {
    for (const s of subtract(mergeIv(e.iv), cuts.get(k) ?? [])) if (s[1] - s[0] >= 2) walls.push({ d: seg(e.o, e.c, s[0], s[1]), outer: false });
  }
  walls.sort((p, q) => (p.d < q.d ? -1 : 1));
  // Außenwand der Halle (rechts mit Durchlässen an den Ausgängen)
  const H = L.hall;
  walls.push({ d: seg("h", H.y, H.x, H.x + H.w), outer: true }, { d: seg("h", H.y + H.h, H.x, H.x + H.w), outer: true }, { d: seg("v", H.x, H.y, H.y + H.h), outer: true });
  for (const s of subtract([[H.y, H.y + H.h]], exitYs.map((y): Iv => [y - 14, y + 14]))) walls.push({ d: seg("v", H.x + H.w, s[0], s[1]), outer: true });
  return { walls, doors };
}

// ── Maßketten-Bänder ──────────────────────────────────────────────────────
export interface Band { a: number; b: number; n: number }
/** Drei Spalten- und drei Zeilenbänder entlang vorhandener Raumkanten; n = Notizen der Räume, deren Mittelpunkt im Band liegt. */
export function bands(L: Layout, parts = 3): { cols: Band[]; rows: Band[] } {
  const T = L.tree;
  const mk = (axis: "x" | "y"): Band[] => {
    const lo = axis === "x" ? T.x : T.y, len = axis === "x" ? T.w : T.h;
    const edges = [...new Set(L.rooms.flatMap((r) => (axis === "x" ? [r.x, r.x + r.w] : [r.y, r.y + r.h])).filter((e) => e > lo + 20 && e < lo + len - 20))].sort((a, b) => a - b);
    const cutsAt: number[] = [lo];
    for (let k = 1; k < parts; k++) {
      const target = lo + (len * k) / parts;
      const nearest = edges.filter((e) => e > cutsAt[cutsAt.length - 1] + 20).sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
      cutsAt.push(nearest ?? Math.round(target));
    }
    cutsAt.push(lo + len);
    const out: Band[] = [];
    for (let k = 0; k < cutsAt.length - 1; k++) {
      const a = cutsAt[k], b = cutsAt[k + 1];
      const n = L.rooms.filter((r) => { const c = axis === "x" ? r.x + r.w / 2 : r.y + r.h / 2; return c >= a && c < b; }).reduce((s, r) => s + r.zone.count, 0);
      out.push({ a, b, n });
    }
    return out;
  };
  return { cols: mk("x"), rows: mk("y") };
}

export const roomAt = (L: Layout, x: number, y: number): number => L.rooms.findIndex((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);

// ── Inventar ──────────────────────────────────────────────────────────────
export const SLOT = 26;
export interface Slots { cols: number; rows: number; x0: number; y0: number; cap: number }
/** Raster für Notiz-Symbole unterhalb des Raumkopfs. */
export function slotsOf(r: Room): Slots {
  const cols = Math.floor((r.w - 12) / SLOT), rows = Math.floor((r.h - r.head.h - 8) / SLOT);
  if (cols < 1 || rows < 1) return { cols: 0, rows: 0, x0: r.x, y0: r.y, cap: 0 };
  return { cols, rows, x0: r.x + (r.w - cols * SLOT) / 2 + SLOT / 2, y0: r.y + r.head.h + SLOT / 2, cap: cols * rows };
}
/** Wie viele Notizen als Symbol gezeigt werden und wie viele als „+n“ zusammenfallen. */
export function capNotes(n: number, cap: number): { shown: number; more: number } {
  if (cap <= 0) return { shown: 0, more: n };
  if (n <= cap) return { shown: n, more: 0 };
  return { shown: cap - 1, more: n - (cap - 1) };
}
/** Mittelpunkt des k-ten Symbols; ohne Raster (cols 0, Raum zu klein) der Ursprung, nie NaN. */
export const slotPos = (s: Slots, k: number): Pt => (s.cols < 1 ? [s.x0, s.y0] : [s.x0 + (k % s.cols) * SLOT, s.y0 + Math.floor(k / s.cols) * SLOT]);

// ── Fluchtwege ────────────────────────────────────────────────────────────
export function routeLane(origin: Pt, exitY: number, jogX: number, endX: number): Pt[] {
  if (Math.abs(origin[1] - exitY) < 3) return [origin, [endX, exitY]];
  return [origin, [jogX, origin[1]], [jogX, exitY], [endX, exitY]];
}
export const laneLength = (pts: Pt[]) => { let c = 0; for (let k = 1; k < pts.length; k++) c += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return c; };
/** Punkt und Richtung (Grad) bei Weglänge d entlang des Linienzugs. */
export function lanePoint(pts: Pt[], d: number): { x: number; y: number; ang: number } {
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const len = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (d <= acc + len || k === pts.length - 1) {
      const t = len ? Math.min(1, Math.max(0, (d - acc) / len)) : 0;
      return { x: pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t, y: pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t, ang: (Math.atan2(pts[k][1] - pts[k - 1][1], pts[k][0] - pts[k - 1][0]) * 180) / Math.PI };
    }
    acc += len;
  }
  return { x: pts[0][0], y: pts[0][1], ang: 0 };
}
/** Parallele Randlinie im Abstand d (für Doppelschiene). */
export function offsetPath(pts: Pt[], d: number): Pt[] {
  const n = pts.length; if (n < 2) return pts;
  const nm: Pt[] = [];
  for (let k = 0; k < n - 1; k++) { const dx = pts[k + 1][0] - pts[k][0], dy = pts[k + 1][1] - pts[k][1], L = Math.hypot(dx, dy) || 1; nm.push([-dy / L, dx / L]); }
  const out: Pt[] = [[pts[0][0] + d * nm[0][0], pts[0][1] + d * nm[0][1]]];
  for (let k = 1; k < n - 1; k++) { const a = nm[k - 1], b = nm[k], den = 1 + a[0] * b[0] + a[1] * b[1] || 1; out.push([pts[k][0] + (d * (a[0] + b[0])) / den, pts[k][1] + (d * (a[1] + b[1])) / den]); }
  out.push([pts[n - 1][0] + d * nm[n - 2][0], pts[n - 1][1] + d * nm[n - 2][1]]);
  return out;
}
export const pathStr = (p: Pt[]) => p.map((q, k) => `${k ? "L" : "M"}${Math.round(q[0] * 10) / 10} ${Math.round(q[1] * 10) / 10}`).join("");

/** Pfeil-Raster: Abstand (px) und Tempo (px/s) wachsen mit dem Takt (Aufrufe/min). */
export function arrowRhythm(takt: number): { pitch: number; speed: number } {
  const t = Math.min(40, Math.max(0, takt));
  return { pitch: Math.round(26 - (t / 40) * 14), speed: Math.round(14 + (t / 40) * 46) };
}
