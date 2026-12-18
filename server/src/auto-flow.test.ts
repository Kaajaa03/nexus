import { describe, expect, it } from "vitest";
import { buildCanvas, reorderMain, sameSteps, stepSum, type CanvasStep } from "../../web/src/app/auto-flow.ts";

const ask = (question: string): CanvasStep => ({ type: "ask", question });
const approve = (message: string): CanvasStep => ({ type: "approve", message });
const note = (path: string): CanvasStep => ({ type: "note", path });
const cond = (dann: CanvasStep[], sonst: CanvasStep[]): CanvasStep => ({ type: "condition", wenn: { type: "antwortEnthält", text: "X" }, dann, sonst });

describe("buildCanvas", () => {
  it("linearer Ablauf: Auslöser, Schritte, Ende in einer Kette, y steigt monoton", () => {
    const g = buildCanvas([ask("a?"), approve("b?"), note("C.md")], "manuell");
    expect(g.nodes.map((n) => n.id)).toEqual(["trig", "s0", "s1", "s2", "end"]);
    expect(g.edges.map((e) => [e.source, e.target])).toEqual([["trig", "s0"], ["s0", "s1"], ["s1", "s2"], ["s2", "end"]]);
    const ys = ["trig", "s0", "s1", "s2", "end"].map((id) => g.layout[id].y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    expect(g.layout.s0.x).toBe(g.layout.s2.x); // eine Spalte
  });

  it("Bedingung: Dann links, Sonst rechts, beide Zweige laufen wieder in den nächsten Schritt", () => {
    const g = buildCanvas([ask("a?"), cond([{ type: "task", title: "T" }], [note("B.md")]), approve("ok?")], "manuell");
    const dann = g.nodes.find((n) => n.id === "s1:d0")!;
    const sonst = g.nodes.find((n) => n.id === "s1:s0")!;
    expect(dann.kind).toBe("dann");
    expect(sonst.kind).toBe("sonst");
    expect(g.layout["s1:d0"].x).toBeLessThan(g.layout.s1.x);
    expect(g.layout["s1:s0"].x).toBeGreaterThan(g.layout.s1.x);
    const pairs = g.edges.map((e) => [e.source, e.target, e.label ?? ""]);
    expect(pairs).toContainEqual(["s1", "s1:d0", "dann"]);
    expect(pairs).toContainEqual(["s1", "s1:s0", "sonst"]);
    expect(pairs).toContainEqual(["s1:d0", "s2", ""]);
    expect(pairs).toContainEqual(["s1:s0", "s2", ""]);
    // kein direkter Kanten-Sprung über die Bedingung hinweg
    expect(pairs).not.toContainEqual(["s1", "s2", ""]);
    // Bedingung als letzter Schritt: Zweige laufen ins Ende
    const g2 = buildCanvas([cond([ask("x?")], [])], "manuell");
    expect(g2.edges.map((e) => [e.source, e.target])).toContainEqual(["s0:d0", "end"]);
  });

  it("leere Zweige ändern das Layout nicht: Bedingung bleibt in der Kette", () => {
    const g = buildCanvas([cond([], []), note("A.md")], "manuell");
    const pairs = g.edges.map((e) => [e.source, e.target]);
    expect(pairs).toEqual([["trig", "s0"], ["s0", "s1"], ["s1", "end"]]);
  });

  it("Struktur-Signatur: Textänderungen egal, Typ- und Zweigänderungen spürbar", () => {
    const a = buildCanvas([ask("a?")], "manuell");
    const b = buildCanvas([ask("anders?")], "manuell");
    const c = buildCanvas([ask("a?"), note("B.md")], "manuell");
    const d = buildCanvas([ask("a?")], "manuell", "Ende-Titel");
    expect(a.sig).toBe(b.sig);
    expect(a.sig).not.toBe(c.sig);
    expect(a.sig).toBe(d.sig); // Ende-Summe ist kein Strukturwechsel
  });
});

describe("reorderMain", () => {
  it("ordnet nach y-Position der Hauptknoten um, Zweige bleiben am Bedingungs-Schritt", () => {
    const steps = [ask("a?"), cond([note("D.md")], []), note("c")];
    const pos = { s0: { x: 0, y: 200 }, s1: { x: 0, y: 0 }, s2: { x: 0, y: 100 } };
    const reordered = reorderMain(steps, pos);
    expect(reordered.map((s) => s.type)).toEqual(["condition", "note", "ask"]);
    expect(reordered[0].dann).toEqual([{ type: "note", path: "D.md" }]); // Zweig wandert mit
  });
  it("ohne Positionsangabe bleibt die bestehende Reihenfolge stabil", () => {
    const steps = [ask("a?"), note("b")];
    expect(reorderMain(steps, {})).toEqual(steps);
  });
});

describe("stepSum / sameSteps", () => {
  it("fasst die Belegung kurz zusammen", () => {
    expect(stepSum(ask("Was ist offen?"))).toBe("Was ist offen?");
    expect(stepSum({ type: "issue", agent: "Researcher", title: "Recherche" })).toBe("Researcher · Recherche");
    expect(stepSum({ type: "condition", wenn: { type: "antwortEnthält", text: "ja" } })).toBe("„ja“");
    expect(stepSum({ type: "condition", wenn: { type: "letzterSchrittFehlgeschlagen" } })).toBe("letzter Schritt fehlgeschlagen");
  });
  it("sameSteps vergleicht Identität, nicht Inhalt", () => {
    const s = [ask("a?")];
    expect(sameSteps(s, s)).toBe(true);
    expect(sameSteps(s, [ask("a?")])).toBe(false);
  });
});
