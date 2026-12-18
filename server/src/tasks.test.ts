import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine } from "./runs.ts";

let dir: string;
const mk = () => new Engine({} as never, dir);
const mkAt = (today: string) => new Engine({} as never, dir, () => today);
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-tasks-")); });

describe("manual tasks", () => {
  it("adds a manual task that survives a restart", () => {
    const t = mk().addTask("Budget für Paperclip klären", "Projekte/Paperclip.md");
    expect(typeof t).toBe("object");
    const again = mk();
    expect(again.tasks.map((x) => x.title)).toContain("Budget für Paperclip klären");
    expect(again.tasks[0].origin.source).toBe("Projekte/Paperclip.md");
    expect(again.tasks[0].assignee).toBe("Nutzer");
  });
  it("keeps an optional description (template) over a restart", () => {
    const t = mk().addTask("Recherche: Preise", "", "  Quellen suchen und vergleichen  ") as { id: string };
    expect(mk().tasks.find((x) => x.id === t.id)?.description).toBe("Quellen suchen und vergleichen");
    expect(mk().addTask("Ohne Beschreibung")).not.toHaveProperty("description");
  });
  it("rejects too short titles", () => {
    expect(typeof mk().addTask("ab")).toBe("string");
  });
  it("done needs evidence", () => {
    const e = mk();
    const t = e.addTask("Aufgabe mit Nachweis") as { id: string };
    expect(typeof e.patchTask(t.id, { status: "erledigt" })).toBe("string");
    const ok = e.patchTask(t.id, { status: "erledigt", evidence: "Commit abc123 gemerged" });
    expect(typeof ok).toBe("object");
  });
  it("appends comments and keeps them over a restart", () => {
    const e = mk();
    const t = e.addTask("Aufgabe mit Nachträgen") as { id: string };
    expect(typeof e.patchTask(t.id, { comment: "Erste Ergänzung" })).toBe("object");
    expect(typeof e.patchTask(t.id, { comment: "  Zweite Änderung  " })).toBe("object");
    expect(typeof e.patchTask(t.id, { comment: "   " })).toBe("string");
    const again = mk();
    const kept = again.tasks.find((x) => x.id === (t as { id: string }).id);
    expect(kept?.comments?.map((c) => c.text)).toEqual(["Erste Ergänzung", "Zweite Änderung"]);
  });
  it("patchTask: bei Validierungsfehler bleibt der Task unverändert", () => {
    const e = mk();
    const t = e.addTask("Aufgabe validieren") as { id: string; status: string };
    expect(typeof e.patchTask(t.id, { status: "in Arbeit", skill: "a b" })).toBe("string");
    expect(e.tasks.find((x) => x.id === t.id)?.status).toBe("offen");
    expect(typeof e.patchTask(t.id, { title: "Neu gesetzt", comment: "  " })).toBe("string");
    expect(e.tasks.find((x) => x.id === t.id)?.title).toBe("Aufgabe validieren");
  });
  it("patchTask: falsche Typen für comment/evidence/title ergeben Ungültig-Fehler", () => {
    const e = mk();
    const t = e.addTask("Aufgabe typisieren") as { id: string };
    for (const p of [{ comment: 5 }, { comment: {} }, { evidence: 7 }, { title: { a: 1 } }]) {
      const r = e.patchTask(t.id, p as never);
      expect(typeof r === "string" && r.startsWith("Ungültig")).toBe(true);
    }
  });
  it("patchTask steps: server-erledigter Schritt wird nicht von veraltetem Client zurückgesetzt", () => {
    const e = mk();
    const p = e.addTask("Eltern-Aufgabe") as { id: string };
    const c = e.addTask("Kind-Aufgabe", "", "", null, { parentId: p.id }) as { id: string };
    e.patchTask(p.id, { steps: [{ id: "s1", title: "Kind", done: false, taskId: c.id }, { id: "s2", title: "Frei", done: true }] });
    e.patchTask(c.id, { status: "erledigt", evidence: "fertig" });
    expect(e.tasks.find((x) => x.id === p.id)?.steps?.[0].done).toBe(true);
    e.patchTask(p.id, { steps: [{ id: "s1", title: "Kind", done: false, taskId: c.id }, { id: "s2", title: "Frei", done: false }] });
    const st = e.tasks.find((x) => x.id === p.id)?.steps;
    expect([st?.[0].done, st?.[1].done]).toEqual([true, false]);
  });
  describe("Wiederholung", () => {
    it("Erledigen legt genau eine Folgeaufgabe an", () => {
      const e = mkAt("2026-12-06");
      const t = e.addTask("Wochenbericht", "", "Text", null, { prio: "hoch", due: "2026-12-04", repeat: "wöchentlich" }) as { id: string };
      e.patchTask(t.id, { steps: [{ id: "s1", title: "Sammeln", done: true, taskId: "x" }] });
      const r = e.patchTask(t.id, { status: "erledigt", evidence: "fertig" }) as { repeatNext?: string };
      expect(e.tasks).toHaveLength(2);
      const n = e.tasks.find((x) => x.id === r.repeatNext)!;
      expect(n).toMatchObject({ title: "Wochenbericht", description: "Text", prio: "hoch", repeat: "wöchentlich", due: "2026-12-11", status: "offen", assignee: "Nutzer" });
      expect(n.origin.source).toBe("Wiederholung");
      expect(n.steps).toEqual([{ id: "s1", title: "Sammeln", done: false }]);
      expect(n.repeatNext).toBeUndefined();
    });
    it("kein Doppel bei erneutem Erledigen", () => {
      const e = mkAt("2026-12-06");
      const t = e.addTask("Täglich prüfen", "", "", null, { repeat: "täglich" }) as { id: string };
      e.patchTask(t.id, { status: "erledigt", evidence: "a" });
      e.patchTask(t.id, { status: "erledigt", evidence: "b" });
      e.patchTask(t.id, { status: "offen" });
      e.patchTask(t.id, { status: "erledigt", evidence: "c" });
      expect(e.tasks).toHaveLength(2);
      expect(e.tasks[1].due).toBe("2026-12-07");
    });
    it("ungültiges repeat wird abgewiesen, Task bleibt unverändert", () => {
      const e = mk();
      expect(typeof e.addTask("Aufgabe falsch", "", "", null, { repeat: "stündlich" })).toBe("string");
      const t = e.addTask("Aufgabe ok", "", "", null, { repeat: "täglich" }) as { id: string };
      expect(typeof e.patchTask(t.id, { repeat: "x", title: "Neu" })).toBe("string");
      expect(e.tasks[0].title).toBe("Aufgabe ok");
      expect(e.tasks[0].repeat).toBe("täglich");
    });
    it("repeat entfernen (null) → keine Folgeaufgabe", () => {
      const e = mk();
      const t = e.addTask("Einmalig jetzt", "", "", null, { repeat: "monatlich" }) as { id: string };
      e.patchTask(t.id, { repeat: null });
      expect(e.tasks[0].repeat).toBeUndefined();
      e.patchTask(t.id, { status: "erledigt", evidence: "x" });
      expect(e.tasks).toHaveLength(1);
    });
  });
});

describe("project", () => {
  it("addTask und patchTask setzen/entfernen project, Prüfung vor Mutation", () => {
    const e = mk();
    const t = e.addTask("Aufgabe mit Projekt", "", "", null, { project: "  Nexus  ", projectWhy: "Stichwort „nexus“" }) as { id: string; project?: string };
    expect(t.project).toBe("Nexus");
    expect(typeof e.patchTask(t.id, { project: "x".repeat(101), title: "Neu" })).toBe("string");
    expect(e.tasks[0].title).toBe("Aufgabe mit Projekt");
    expect(typeof e.patchTask(t.id, { project: 5 })).toBe("string");
    const r = e.patchTask(t.id, { project: "Shortfactory" }) as { project?: string; projectWhy?: string };
    expect(r.project).toBe("Shortfactory");
    expect(r.projectWhy).toBeUndefined();
    expect((e.patchTask(t.id, { project: null }) as { project?: string }).project).toBeUndefined();
    expect(typeof e.addTask("Zu langes Projekt", "", "", null, { project: "y".repeat(101) })).toBe("string");
  });
  it("Folgeaufgabe erbt das Projekt", () => {
    const e = mkAt("2026-01-05");
    const t = e.addTask("Wöchentliche Sache", "", "", null, { repeat: "wöchentlich", project: "Nexus", due: "2026-01-05" }) as { id: string };
    e.patchTask(t.id, { status: "erledigt", evidence: "ok" });
    expect(e.tasks.find((x) => x.id !== t.id)?.project).toBe("Nexus");
  });
});
