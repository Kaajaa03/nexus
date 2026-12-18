import { describe, it, expect } from "vitest";
import { dayLabel, filterEntries, groupByDay, jumpLabel, jumpOf } from "../../web/src/app/verlauf-model.ts";
import type { AuditEntry } from "../../web/src/api.ts";

const now = new Date(2026, 11, 5, 15, 0).getTime();
const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).getTime();
const e = (p: Partial<AuditEntry>): AuditEntry => ({ t: now, kind: "aufgabe", what: "x", ...p });

describe("jumpOf", () => {
  it("führt zum Objekt, sonst null", () => {
    expect(jumpOf(e({ kind: "aufgabe", what: "Agent gestartet", target: "6ff8ecb1-1c76" }))).toEqual({ type: "task", id: "6ff8ecb1-1c76" });
    expect(jumpOf(e({ kind: "aufgabe", what: "Aufgabe gelöscht: x", target: "6ff8ecb1-1c76" }))).toBeNull();
    expect(jumpOf(e({ kind: "lauf", target: "7a52747b-bc19" }))).toEqual({ type: "run", id: "7a52747b-bc19" });
    expect(jumpOf(e({ kind: "vault", target: "Maschine/Projekte/NEXUS.md" }))).toEqual({ type: "note", path: "Maschine/Projekte/NEXUS.md" });
    expect(jumpOf(e({ kind: "automation" }))).toEqual({ type: "view", view: "automationen" });
    expect(jumpOf(e({ kind: "agent", target: "NEX-12" }))).toEqual({ type: "view", view: "aufgaben" });
    expect(jumpOf(e({ kind: "freigabe", target: "abc" }))).toBeNull();
    expect(jumpLabel({ type: "task", id: "a" })).toBe("Aufgabe öffnen");
  });
});

describe("Tage und Filter", () => {
  it("Heute, Gestern, sonst Datum; neueste zuerst gruppiert", () => {
    expect(dayLabel(at(5, 9), now)).toBe("Heute");
    expect(dayLabel(at(4, 23), now)).toBe("Gestern");
    expect(dayLabel(at(1, 9), now)).toMatch(/01\.12\./);
    const g = groupByDay([e({ t: at(4, 10), what: "b" }), e({ t: at(5, 9), what: "c" }), e({ t: at(5, 14), what: "d" })], now);
    expect(g.map((x) => [x.day, x.items.map((i) => i.what)])).toEqual([["Heute", ["d", "c"]], ["Gestern", ["b"]]]);
  });
  it("Zeitraum, Art und Suche", () => {
    const xs = [e({ t: at(5, 9), kind: "aufgabe", what: "Agent fertig" }), e({ t: at(1, 9), kind: "lauf", what: "Frage zu WSL" }), e({ t: at(20, 9) - 40 * 86400000, kind: "vault", what: "alt" })];
    expect(filterEntries(xs, { kind: "alle", find: "", range: "heute", now }).map((x) => x.what)).toEqual(["Agent fertig"]);
    expect(filterEntries(xs, { kind: "alle", find: "", range: "woche", now }).map((x) => x.what)).toEqual(["Agent fertig", "Frage zu WSL"]);
    expect(filterEntries(xs, { kind: "lauf", find: "", range: "alle", now }).map((x) => x.what)).toEqual(["Frage zu WSL"]);
    expect(filterEntries(xs, { kind: "alle", find: "wsl", range: "alle", now }).map((x) => x.what)).toEqual(["Frage zu WSL"]);
  });
});

describe("sitzung", () => {
  it("öffnet die Sitzung, ohne ID die Halle", () => {
    expect(jumpOf(e({ kind: "sitzung", target: "abc123" }))).toEqual({ type: "session", id: "abc123" });
    expect(jumpOf(e({ kind: "sitzung", target: "../x" }))).toEqual({ type: "view", view: "halle" });
    expect(jumpLabel({ type: "session", id: "abc123" })).toBe("Öffnen");
    expect(jumpLabel({ type: "view", view: "halle" })).toBe("Halle");
  });
});

describe("groupVault", () => {
  const v = (n: string) => e({ kind: "vault", what: `Notiz geändert: ${n}`, target: `${n}.md` });
  it("bündelt ab 3 in Folge, nicht darunter oder bei Unterbrechung", async () => {
    const { groupVault } = await import("../../web/src/app/verlauf-model.ts");
    const r = groupVault([v("A"), v("B"), v("C"), v("D"), e({ what: "x" }), v("E"), v("F")]);
    expect(r.map((x) => x.kind)).toEqual(["bundle", "one", "one", "one"]);
    const b = r[0] as { entries: AuditEntry[]; label: string };
    expect(b.entries).toHaveLength(4);
    expect(b.label).toBe("4 Notizen geändert: A, B, C …");
    expect(groupVault([v("A"), v("B")]).every((x) => x.kind === "one")).toBe(true);
  });
});
