import { describe, it, expect } from "vitest";
import { buildCards, type Card } from "../../web/src/app/auftragsbuch.ts";
import { depChip, issueDeps } from "../../web/src/app/deps.ts";
import type { PcIssue } from "../../web/src/app/pc.ts";
import type { Task } from "../../web/src/app/types.ts";

const issues: PcIssue[] = [
  { id: "par", identifier: "NEX-30", title: "Eltern-Ticket", status: "in_progress", priority: "high", assigneeAgentId: null },
  { id: "kind1", identifier: "NEX-58", title: "Teil 1", status: "done", priority: "medium", assigneeAgentId: null, parentId: "par" },
  { id: "kind2", identifier: "NEX-75", title: "Teil 2", status: "in_progress", priority: "medium", assigneeAgentId: "ag1", parentId: "par" },
  { id: "blk", identifier: "NEX-99", title: "Blockierer", status: "in_progress", priority: "low", assigneeAgentId: null },
  { id: "me", identifier: "NEX-100", title: "blockiertes Ticket", status: "blocked", priority: "medium", assigneeAgentId: "ag1", parentId: "par", blockedByIssueIds: ["blk", "weg"] },
  { id: "fertig", identifier: "NEX-101", title: "erledigt", status: "done", priority: "low", assigneeAgentId: null },
];

const T0 = 1_800_000_000_000;
const task: Task = { id: "t-me", title: "blockiertes Ticket (delegiert)", status: "in Arbeit", created: T0, origin: { runId: "manuell", source: "", quote: "" }, assignee: "Agent", delegation: { issueId: "me", identifier: "NEX-100", at: T0 } };

const cards: Card[] = buildCards([task], { issues, agents: [], runs: [] });

const byIdent = (ident: string) => cards.find((c) => c.ident === ident)!;

describe("issueDeps", () => {
  it("liefert Eltern, Blockierer und Kinder mit Karten-Keys", () => {
    const d = issueDeps(byIdent("NEX-100"), cards, issues);
    expect(d.parent?.ident).toBe("NEX-30");
    expect(d.parent?.key).toBe("i:par");
    expect(d.blockers.map((b) => b.ident)).toEqual(["NEX-99"]); // unbekannte Issue-Id fällt still weg
    expect(d.blockers[0]?.key).toBe("i:blk");
    expect(d.kids.map((k) => k.ident)).toEqual([]); // me hat keine Kinder
  });

  it("Kinder umfassen erledigte Teil-Tickets (3/5-fertig-Ansicht) und sind wählbar, solange offen", () => {
    const d = issueDeps(byIdent("NEX-30"), cards, issues);
    expect(d.kids.map((k) => k.ident)).toEqual(["NEX-58", "NEX-75", "NEX-100"]);
    expect(d.kids.find((k) => k.ident === "NEX-58")?.key).toBeNull(); // erledigt: nicht mehr im Buch
    expect(d.kids.find((k) => k.ident === "NEX-75")?.key).toBe("i:kind2");
    expect(d.kids.find((k) => k.ident === "NEX-75")?.lane).toBe("arbeit");
  });

  it("delegierte Aufgabe (t:-Karte) bekommt dieselben Abhängigkeiten wie ihr Issue", () => {
    const t = cards.find((c) => c.kind === "task" && c.issueId === "me");
    expect(t).toBeDefined();
    const d = issueDeps(t!, cards, issues);
    expect(d.parent?.ident).toBe("NEX-30");
    expect(d.blockers[0]?.ident).toBe("NEX-99");
  });

  it("ohne Issue oder ohne Paperclip-Verbindung bleibt alles leer (lokale Aufgabe)", () => {
    const lokal: Card = { ...cards[0], issueId: null };
    expect(issueDeps(lokal, cards, issues)).toEqual({ parent: null, blockers: [], kids: [] });
    expect(issueDeps(byIdent("NEX-100"), cards, [])).toEqual({ parent: null, blockers: [], kids: [] });
  });

  it("Chip: Blockierer schlägt Eltern, ohne Abhängigkeit null", () => {
    expect(depChip(issueDeps(byIdent("NEX-100"), cards, issues))).toBe("⛔ NEX-99");
    expect(depChip(issueDeps(byIdent("NEX-75"), cards, issues))).toBe("↑ NEX-30");
    expect(depChip(issueDeps(byIdent("NEX-99"), cards, issues))).toBeNull();
  });
});
