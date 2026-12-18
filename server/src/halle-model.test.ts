import { describe, it, expect } from "vitest";
import { nextUp } from "../../web/src/app/halle-model.ts";
import type { Task } from "../../web/src/app/types.ts";

const NOW = new Date(2026, 11, 6, 14, 30).getTime();
const tk = (id: string, o: Partial<Task> = {}): Task => ({ id, title: id, status: "offen", created: 1, updated: 1, origin: { runId: "", source: "", quote: "" }, assignee: "Nutzer", ...o });

describe("nextUp", () => {
  it("nimmt nur offene eigene, nicht delegierte Aufgaben", () => {
    const r = nextUp([tk("a"), tk("b", { status: "in Arbeit" }), tk("c", { status: "erledigt" }), tk("d", { assignee: "Agent" }), tk("e", { delegation: { issueId: "i", identifier: "X-1", at: 1 } })], NOW);
    expect(r.map((x) => x.id)).toEqual(["a"]);
  });
  it("sortiert überfällig vor Priorität vor Fälligkeit und begrenzt auf 3", () => {
    const r = nextUp([
      tk("hoch", { prio: "hoch" }), tk("spaet", { due: "2026-12-20" }), tk("ueber", { due: "2026-12-01", prio: "niedrig" }), tk("heute", { due: "2026-12-06" }),
    ], NOW);
    expect(r.map((x) => x.id)).toEqual(["ueber", "hoch", "heute"]);
    expect(nextUp([tk("a"), tk("b"), tk("c"), tk("d")], NOW, 2)).toHaveLength(2);
  });
  it("Marken", () => {
    const r = nextUp([tk("o", { due: "2026-12-01" }), tk("h", { due: "2026-12-06" }), tk("f", { due: "2026-12-24" }), tk("n")], NOW, 9);
    expect(Object.fromEntries(r.map((x) => [x.id, x.mark]))).toEqual({ o: "überfällig", h: "heute fällig", f: "24.12.2026", n: "" });
    expect(r.find((x) => x.id === "n")?.prio).toBe("mittel");
  });
  it("leer", () => { expect(nextUp([], NOW)).toEqual([]); });
});
