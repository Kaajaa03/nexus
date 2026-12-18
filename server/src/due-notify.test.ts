import { describe, it, expect } from "vitest";
import { dueToNotify } from "../../web/src/app/due-notify.ts";
import type { Task } from "../../web/src/app/types.ts";

const NOW = new Date(2026, 11, 6, 9, 0).getTime();
const tk = (id: string, o: Partial<Task> = {}): Task => ({ id, title: id, status: "offen", created: 1, origin: { runId: "", source: "", quote: "" }, assignee: "Nutzer", ...o });

describe("dueToNotify", () => {
  it("meldet heute fällige und überfällige, überfällige zuerst", () => {
    expect(dueToNotify([tk("h", { due: "2026-12-06" }), tk("o", { due: "2026-12-02" }), tk("z", { due: "2026-12-07" }), tk("k")], NOW, []))
      .toEqual([{ id: "o", title: "Überfällig: o" }, { id: "h", title: "Heute fällig: h" }]);
  });
  it("überspringt Erledigte, in Arbeit und bereits Gemeldete", () => {
    expect(dueToNotify([tk("a", { due: "2026-12-06", status: "erledigt" }), tk("b", { due: "2026-12-06", status: "in Arbeit" }), tk("c", { due: "2026-12-06" })], NOW, ["c"])).toEqual([]);
  });
  it("meldet nur eigene, nicht delegierte Aufgaben", () => {
    expect(dueToNotify([tk("a", { due: "2026-12-06", assignee: "Agent" }), tk("d", { due: "2026-12-06", delegation: { issueId: "i", identifier: "NEX-1", at: 1 } }), tk("n", { due: "2026-12-06" })], NOW, [])).toEqual([{ id: "n", title: "Heute fällig: n" }]);
  });
});
