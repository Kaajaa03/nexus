import { describe, it, expect } from "vitest";
import { zonesFromTree, zoneIndexOf, zoneKey, zoneTitle, squarify, buildLayout, buildWalls, bands, roomHead, orderNotes, slotsOf, capNotes, slotPos, routeLane, lanePoint, laneLength, arrowRhythm, OTHER_ID, type TreeLike } from "../../web/src/app/plan.ts";

const file = (p: string): TreeLike => ({ name: p.split("/").pop()!, path: p, type: "file" });
const dir = (name: string, n: number, sub = ""): TreeLike => ({ name, path: name, type: "dir", children: Array.from({ length: n }, (_, i) => file(`${name}/${sub}n${i}.md`)) });

describe("zonesFromTree", () => {
  it("macht Top-Ordner zu Zonen, zählt rekursiv, sortiert nach Größe, Wurzel-Dateien als eigene Zone", () => {
    const z = zonesFromTree([dir("A1", 1), dir("A2", 1), dir("A3", 1), dir("A4", 1), dir("Klein", 2), { name: "Gross", path: "Gross", type: "dir", children: [file("Gross/a.md"), { name: "sub", path: "Gross/sub", type: "dir", children: [file("Gross/sub/b.md"), file("Gross/sub/c.md")] }] }, file("Home.md")]);
    expect(z.map((x) => [x.name, x.count])).toEqual([["Gross", 3], ["Klein", 2], ["A1", 1], ["A2", 1], ["A3", 1], ["A4", 1], ["Wurzel", 1]]);
    expect(z[0].files).toContain("Gross/sub/c.md");
  });
  it("fasst bei mehr als 10 Zonen den Rest zu Sonstige zusammen", () => {
    const tree = Array.from({ length: 13 }, (_, i) => dir(`Z${String(i).padStart(2, "0")}`, 13 - i));
    const z = zonesFromTree(tree);
    expect(z).toHaveLength(10);
    expect(z[9]).toMatchObject({ name: "Sonstige", other: true, id: OTHER_ID });
    expect(z.reduce((a, x) => a + x.count, 0)).toBe(tree.reduce((a, x) => a + x.children!.length, 0));
    expect(zonesFromTree(tree.slice(0, 10))).toHaveLength(10);
  });
  it("findet die Zone zu einem Pfad, auch in Sonstige und für Wurzel", () => {
    const tree = [...Array.from({ length: 12 }, (_, i) => dir(`Z${i}`, 12 - i)), file("Home.md")];
    const z = zonesFromTree(tree);
    expect(z[zoneIndexOf("Z0/n1.md", z)].name).toBe("Z0");
    expect(z[zoneIndexOf("Z11/n0.md", z)].other).toBe(true);
    const h = zoneIndexOf("Home.md", z);
    expect(h).toBeGreaterThanOrEqual(0);
    expect(z[h].files).toContain("Home.md");
    expect(z[h].other || z[h].root).toBe(true);
    expect(zoneIndexOf("Unbekannt/x.md", [{ id: "A", name: "A", count: 1, files: ["A/x.md"] }])).toBe(-1);
  });
  it("behält Wurzel-Notizen, wenn die Wurzel in Sonstige gefaltet wird", () => {
    const tree = [...Array.from({ length: 10 }, (_, i) => dir(`Z${i}`, 20 - i)), file("Home.md")];
    const z = zonesFromTree(tree);
    const o = z.findIndex((x) => x.other);
    expect(o).toBeGreaterThanOrEqual(0);
    expect(z.some((x) => x.root)).toBe(false);
    expect(zoneIndexOf("Home.md", z)).toBe(o);
    expect(zoneIndexOf("Z9/neu.md", z)).toBe(o); // unbekannte Notiz im gefalteten Ordner
  });
});

describe("zonesFromTree: Granularität (Teilen der größten Zone)", () => {
  const sub = (path: string, n: number): TreeLike => ({ name: path.split("/").pop()!, path, type: "dir", children: Array.from({ length: n }, (_, i) => file(`${path}/n${i}.md`)) });
  const nest = (path: string, kids: TreeLike[], direct = 0): TreeLike => ({ name: path.split("/").pop()!, path, type: "dir", children: [...kids, ...Array.from({ length: direct }, (_, i) => file(`${path}/d${i}.md`))] });
  // Nachbau des echten Vaults: Maschine 75, Mensch 25, Wurzel 3
  const vault = (): TreeLike[] => [
    nest("Maschine", [sub("Maschine/Projekte", 20), sub("Maschine/Entscheidungen", 12), sub("Maschine/Learnings", 14), sub("Maschine/Wissen", 10), sub("Maschine/Quellen", 8), sub("Maschine/Sessions", 5)], 6),
    nest("Mensch", [sub("Mensch/Daily", 15), sub("Mensch/Profil", 6)], 4),
    file("AGENTS.md"), file("Home.md"), file("README.md"),
  ];
  it("teilt eine Riesenzone (>40 %) nach Unterordnern; Name = Ordnername, Pfad im Tooltip, Restzone behält den Ordnernamen", () => {
    const z = zonesFromTree(vault());
    const names = z.map((x) => x.name);
    expect(names).toEqual(expect.arrayContaining(["Projekte", "Entscheidungen", "Learnings", "Wissen", "Quellen", "Sessions", "Mensch", "Wurzel"]));
    expect(z.length).toBeGreaterThanOrEqual(7);
    expect(z.length).toBeLessThanOrEqual(10);
    const total = z.reduce((a, x) => a + x.count, 0);
    expect(total).toBe(103);
    expect(Math.max(...z.map((x) => x.count)) / total).toBeLessThanOrEqual(0.4);
    expect(z.find((x) => x.name === "Projekte")).toMatchObject({ id: "Maschine/Projekte", path: "Maschine/Projekte", count: 20 });
    expect(zoneTitle(z.find((x) => x.name === "Projekte")!)).toBe("Maschine/Projekte");
    const rest = z.find((x) => x.id === "Maschine");
    expect(rest).toMatchObject({ name: "Maschine", count: 6 });
    expect(rest!.files.every((f) => /^Maschine\/d\d\.md$/.test(f))).toBe(true);
  });
  it("jede Notiz liegt in genau einer Zone und zoneIndexOf findet sie", () => {
    const tree = vault(); const z = zonesFromTree(tree);
    const all = z.flatMap((x) => x.files);
    expect(new Set(all).size).toBe(all.length);
    for (const f of all) expect(z[zoneIndexOf(f, z)].files).toContain(f);
    expect(z[zoneIndexOf("Maschine/Projekte/n3.md", z)].name).toBe("Projekte");
    expect(z[zoneIndexOf("Maschine/Projekte/neu.md", z)].name).toBe("Projekte");
  });
  it("ist deterministisch und unabhängig von der Eingabereihenfolge", () => {
    const a = zonesFromTree(vault()), b = zonesFromTree([...vault()].reverse());
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
    expect(zonesFromTree(vault())).toEqual(a);
  });
  it("teilt rekursiv, wenn eine Unterzone wieder zu groß ist", () => {
    const z = zonesFromTree([nest("A", [nest("A/B", [sub("A/B/C", 30), sub("A/B/D", 20)]), sub("A/E", 2)]), sub("F", 2)]);
    expect(z.map((x) => x.name)).toEqual(expect.arrayContaining(["C", "D", "E", "F"]));
    expect(z.some((x) => x.name === "B")).toBe(false);
    expect(z.find((x) => x.name === "C")!.path).toBe("A/B/C");
  });
  it("lässt bereits feingliedrige Vaults (>= 7 Zonen, keine Zone > 40 %) unverändert", () => {
    const tree = Array.from({ length: 8 }, (_, i) => nest(`T${i}`, [sub(`T${i}/x`, 3)], 2));
    const z = zonesFromTree(tree);
    expect(z).toHaveLength(8);
    expect(z.map((x) => x.id)).toEqual(tree.map((t) => t.path));
  });
  it("Vault mit nur einem Ordner: teilt nach dessen Unterordnern, flacher Ordner bleibt eine Zone", () => {
    expect(zonesFromTree([nest("Vault", [sub("Vault/a", 5), sub("Vault/b", 3), sub("Vault/c", 2)])]).map((x) => [x.name, x.count])).toEqual([["a", 5], ["b", 3], ["c", 2]]);
    expect(zonesFromTree([dir("Flach", 12)]).map((x) => [x.name, x.count])).toEqual([["Flach", 12]]);
  });
  it("0 Notizen (leer, leere Ordner) ergibt keine Zonen", () => {
    expect(zonesFromTree([])).toEqual([]);
    expect(zonesFromTree([{ name: "Leer", path: "Leer", type: "dir", children: [] }, { name: "Auch", path: "Auch", type: "dir", children: [{ name: "x", path: "Auch/x", type: "dir", children: [] }] }])).toEqual([]);
    expect(zoneIndexOf("a.md", [])).toBe(-1);
  });
  it("mehr als 10 Zonen nach dem Teilen: kleinste Zonen fallen in Sonstige, nichts geht verloren", () => {
    const kids = Array.from({ length: 14 }, (_, i) => sub(`Big/k${String(i).padStart(2, "0")}`, 20 - i));
    const tree = [nest("Big", kids), sub("Zweit", 3)];
    const z = zonesFromTree(tree);
    expect(z).toHaveLength(10);
    expect(z[9]).toMatchObject({ name: "Sonstige", other: true });
    const all = z.flatMap((x) => x.files);
    expect(all).toHaveLength(kids.reduce((a, k) => a + k.children!.length, 0) + 3);
    expect(new Set(all).size).toBe(all.length);
    expect(z[zoneIndexOf("Big/k13/n0.md", z)].other).toBe(true);
    expect(z[zoneIndexOf("Big/k00/n0.md", z)].name).toBe("k00");
  });
  it("zoneKey ist eindeutig, auch bei gleichnamigen Unterordnern", () => {
    const z = zonesFromTree([nest("A", [sub("A/Archiv", 30), sub("A/X", 2)]), nest("B", [sub("B/Archiv", 20), sub("B/Y", 2)])]);
    const keys = z.map(zoneKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(z.filter((x) => x.name === "Archiv")).toHaveLength(2);
  });
});

describe("squarify", () => {
  const R = { x: 46, y: 54, w: 600, h: 400 };
  it("füllt das Rechteck ohne Überlappung, Fläche ~ Gewicht, deterministisch", () => {
    const w = [40, 25, 12, 9, 6, 4, 4];
    const a = squarify(w, R), b = squarify(w, R);
    expect(a).toEqual(b);
    expect(a.reduce((s, r) => s + r.w * r.h, 0)).toBe(R.w * R.h);
    for (const r of a) { expect(r.x).toBeGreaterThanOrEqual(R.x); expect(r.y).toBeGreaterThanOrEqual(R.y); expect(r.x + r.w).toBeLessThanOrEqual(R.x + R.w); expect(r.y + r.h).toBeLessThanOrEqual(R.y + R.h); }
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      const p = a[i], q = a[j];
      expect(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h).toBe(false);
    }
    const total = w.reduce((x, y) => x + y, 0);
    expect(a[0].w * a[0].h / (R.w * R.h)).toBeCloseTo(w[0] / total, 1);
  });
  it("liefert Rechtecke in Eingabereihenfolge, auch bei unsortierten Gewichten", () => {
    const r = squarify([1, 10, 4], R);
    expect(r[1].w * r[1].h).toBeGreaterThan(r[2].w * r[2].h);
    expect(r[2].w * r[2].h).toBeGreaterThan(r[0].w * r[0].h);
  });
  it("kommt mit 0 und 1 Raum klar", () => {
    expect(squarify([], R)).toEqual([]);
    expect(squarify([5], R)).toEqual([R]);
  });
});

describe("Layout, Wände, Maßketten", () => {
  const zones = zonesFromTree([dir("Projekte", 10), dir("Meta", 6), dir("Sessions", 8), dir("Wissen", 16), dir("Quellen", 12), dir("Learnings", 14), dir("Mensch", 4), dir("Templates", 4), dir("Entscheidungen", 12)]);
  const L = buildLayout(zones, 870, 620, true);
  it("legt jede Zone in die Halle, mit Kopf und Ausgangs-Slots", () => {
    expect(L.rooms).toHaveLength(9);
    for (const r of L.rooms) { expect(r.x).toBeGreaterThanOrEqual(L.tree.x); expect(r.x + r.w).toBeLessThanOrEqual(L.gangX); expect(r.head.name.length).toBeGreaterThan(0); }
    expect(L.slots.map((s) => s.id)).toEqual(["bash", "read", "write", "tuer", "sammel"]);
    expect(L.jx).toBeLessThan(L.wallX);
  });
  it("baut Wände mit Türlücken und Schwenkbögen", () => {
    const W = buildWalls(L, [], L.slots.slice(0, 3).map((s) => s.y));
    expect(W.walls.length).toBeGreaterThan(9);
    expect(W.doors.length).toBeGreaterThanOrEqual(8);
    expect(W.walls.filter((w) => w.outer).length).toBeGreaterThanOrEqual(4);
  });
  it("teilt in 3 Spalten und 3 Zeilen; die Summen ergeben die Notizzahl", () => {
    const b = bands(L);
    const total = zones.reduce((a, z) => a + z.count, 0);
    expect(b.cols).toHaveLength(3); expect(b.rows).toHaveLength(3);
    expect(b.cols.reduce((a, x) => a + x.n, 0)).toBe(total);
    expect(b.rows.reduce((a, x) => a + x.n, 0)).toBe(total);
  });
  it("stapelt Name/Zahl in schmalen Räumen und schrumpft die Schrift (bis 12 px) statt zu kürzen", () => {
    expect(roomHead("Projekte", 10, 200)).toMatchObject({ two: false, name: "PROJEKTE", px: 20, abbr: false });
    const narrow = roomHead("Entscheidungen", 12, 120);
    expect(narrow).toMatchObject({ two: true, name: "ENTSCHEIDUNGEN", abbr: false });
    expect(narrow.px).toBeLessThan(20);
    expect(narrow.px).toBeGreaterThanOrEqual(12);
    const mid = roomHead("Templates", 2, 110);
    expect(mid.name).toBe("TEMPLATES");
    expect(mid.name).not.toContain("…");
  });
  it("greift erst unterhalb von 12 px zu einem Kürzel mit Punkt (nie „…“), Vollname bleibt über abbr erkennbar", () => {
    const tiny = roomHead("Entscheidungen", 12, 70);
    expect(tiny).toMatchObject({ abbr: true, px: 12, two: true });
    expect(tiny.name).toMatch(/^ENTSCH[A-Z]*\.$/);
    expect(tiny.name).not.toContain("…");
    expect(roomHead("Meta", 4, 60).abbr).toBe(false);
  });
  it("sortiert Notizen: von Sessions berührt, dann geändert, dann alphabetisch", () => {
    const t = new Map([["b.md", 50]]), m = new Map([["c.md", 20], ["a.md", 10]]);
    expect(orderNotes(["a.md", "c.md", "b.md", "d.md"], t, m)).toEqual(["b.md", "c.md", "a.md", "d.md"]);
  });
  it("fasst Überlauf als +n zusammen", () => {
    expect(capNotes(5, 10)).toEqual({ shown: 5, more: 0 });
    expect(capNotes(30, 10)).toEqual({ shown: 9, more: 21 });
    expect(capNotes(3, 0)).toEqual({ shown: 0, more: 3 });
    // Raum ohne Raster (zu klein): Position bleibt endlich, sonst entstehen NaN-Koordinaten im SVG
    const none = slotsOf({ ...L.rooms[0], w: 10, h: 10 });
    expect(none.cols).toBe(0);
    for (const k of [0, 1, 7]) for (const v of slotPos(none, k)) expect(Number.isFinite(v)).toBe(true);
    const r = L.rooms[0]; expect(slotsOf(r).cap).toBeGreaterThan(0);
  });
});

describe("Fluchtwege", () => {
  it("routet orthogonal zum Ausgang und misst Länge/Position", () => {
    const p = routeLane([100, 50], 120, 300, 500);
    expect(p).toEqual([[100, 50], [300, 50], [300, 120], [500, 120]]);
    expect(laneLength(p)).toBe(200 + 70 + 200);
    expect(lanePoint(p, 100)).toMatchObject({ x: 200, y: 50, ang: 0 });
    expect(lanePoint(p, 250)).toMatchObject({ x: 300, y: 100, ang: 90 });
    expect(routeLane([100, 50], 51, 300, 500)).toHaveLength(2);
  });
  it("Takt bestimmt Abstand und Tempo der Pfeile", () => {
    expect(arrowRhythm(0).speed).toBeLessThan(arrowRhythm(30).speed);
    expect(arrowRhythm(0).pitch).toBeGreaterThan(arrowRhythm(30).pitch);
  });
});
