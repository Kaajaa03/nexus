import { describe, it, expect } from "vitest";
import { buildOverview, propStr, type OvNote } from "../../web/src/app/wissen/vault-overview.ts";

const NOW = new Date(2026, 11, 6, 15, 0, 0).getTime();
const H = 3_600_000, D = 24 * H;
const n = (path: string, over: Partial<OvNote> = {}): OvNote => ({ path, title: path, mtime: NOW - 30 * D, type: "projekt", status: null, prioritaet: null, ...over });

describe("buildOverview", () => {
  it("zählt Notizen, heute und 7 Tage", () => {
    const o = buildOverview([n("a", { mtime: NOW - H }), n("b", { mtime: NOW - 3 * D }), n("c")], [], NOW);
    expect(o).toMatchObject({ total: 3, today: 1, week: 2 });
  });
  it("Offen: nur status aktiv, nach Priorität, max 6", () => {
    const notes = [n("l", { status: "aktiv", prioritaet: "niedrig" }), n("h", { status: "Aktiv", prioritaet: "hoch" }), n("x", { status: "fertig" }), n("none", { status: "aktiv" }),
      ...["1", "2", "3", "4", "5"].map((i) => n(i, { status: "aktiv", prioritaet: "mittel" }))];
    const o = buildOverview(notes, [], NOW);
    expect(o.offenTotal).toBe(8);
    expect(o.offen).toHaveLength(6);
    expect(o.offen[0].path).toBe("h");
    expect(o.offen.map((x) => x.path)).not.toContain("x");
  });
  it("Aufräumen: verwaist (keine Backlinks, Selbstlink zählt nicht) und ohne type, max 5", () => {
    const notes = [n("a"), n("b"), n("c", { type: null }), ...["1", "2", "3", "4", "5", "6"].map((i) => n(`o${i}`))];
    const edges = [{ source: "a", target: "b" }, { source: "c", target: "c" }];
    const o = buildOverview(notes, edges, NOW);
    expect(o.verwaist.map((x) => x.path)).not.toContain("b");
    expect(o.verwaistTotal).toBe(8);
    expect(o.verwaist).toHaveLength(5);
    expect(o.ohneTypeTotal).toBe(1);
    expect(o.ohneType[0].path).toBe("c");
  });
  it("leerer Vault", () => {
    expect(buildOverview([], [], NOW)).toMatchObject({ total: 0, today: 0, week: 0, offen: [], verwaistTotal: 0 });
  });
});

describe("propStr", () => {
  it("normalisiert Frontmatter-Werte", () => {
    expect(propStr("  aktiv ")).toBe("aktiv");
    expect(propStr("")).toBeNull();
    expect(propStr(2)).toBe("2");
    expect(propStr(["x"])).toBeNull();
    expect(propStr(undefined)).toBeNull();
  });
});

describe("verwaist ohne Tagesnotizen", () => {
  it("zählt Daily-Notizen nicht als verwaist", () => {
    const o = buildOverview([{ path: "Mensch/Daily/2026-12-06.md", title: "2026-12-06", mtime: 1, type: null, status: null, prioritaet: null }, { path: "Maschine/X.md", title: "X", mtime: 1, type: null, status: null, prioritaet: null }], [], 2);
    expect(o.verwaist.map((n) => n.path)).toEqual(["Maschine/X.md"]);
  });
});
