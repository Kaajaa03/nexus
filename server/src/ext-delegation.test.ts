import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Engine, type Task } from "./runs.ts";
import { descriptionFor, forwardTaskComment, promoteAgentIssues, type CommentForwardDeps } from "./ext-delegation.ts";

let dir: string;
const mk = () => new Engine({} as never, dir);
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-deleg-")); });

const delegated = (e: Engine, status: "offen" | "in Arbeit" | "erledigt"): Task => {
  const t = e.addTask("Pipeline-Fehler prüfen") as Task;
  e.linkDelegation(t.id, "issue-1", "NEX-99");
  e.applyDelegationState(t.id, status === "in Arbeit" ? "in_progress" : status === "erledigt" ? "done" : "todo");
  return e.tasks.find((x) => x.id === t.id)!;
};

const ops = (issueStatus: string, fail = false): { deps: CommentForwardDeps; calls: { comment?: string; reopen?: boolean }[] } => {
  const calls: { comment?: string; reopen?: boolean }[] = [];
  return {
    calls,
    deps: {
      issueDetail: async () => ({ issue: { status: issueStatus }, comments: [], documents: [], workProducts: [] }),
      operateIssue: async (_id: string, a: { comment?: string; reopen?: boolean }) => {
        if (fail) return { ok: false, error: "Paperclip nicht erreichbar." };
        calls.push({ comment: a.comment, reopen: a.reopen });
        return { ok: true };
      },
    } as unknown as CommentForwardDeps,
  };
};

describe("forwardTaskComment — delegierte Aufgabe", () => {
  it("leitet den Kommentar an ein offenes Issue weiter, ohne Status zu ändern", async () => {
    const e = mk();
    const t = delegated(e, "in Arbeit");
    const { deps, calls } = ops("in_progress");
    const r = await forwardTaskComment(e, t, "Bitte auch den Logger ansehen.", deps);
    expect(r).toMatchObject({ ok: true, hinweis: "Kommentar an den Agent gesendet." });
    expect(calls).toEqual([{ comment: "Bitte auch den Logger ansehen.", reopen: false }]);
    expect(e.tasks.find((x) => x.id === t.id)?.status).toBe("in Arbeit");
  });

  it("öffnet ein erledigtes Issue wieder und zieht die Karte zurück nach offen", async () => {
    const e = mk();
    const t = delegated(e, "erledigt");
    const { deps, calls } = ops("done");
    const r = await forwardTaskComment(e, t, "Das war zu kurz, bitte nachbessern.", deps);
    expect(r).toMatchObject({ ok: true, hinweis: "Kommentar gesendet — der Agent nimmt sich die Aufgabe wieder vor." });
    expect(calls).toEqual([{ comment: "Das war zu kurz, bitte nachbessern.", reopen: true }]);
    expect(e.tasks.find((x) => x.id === t.id)?.status).toBe("offen");
  });

  it("öffnet ein abgebrochenes Issue ebenfalls wieder", async () => {
    const e = mk();
    const t = delegated(e, "erledigt");
    const { deps, calls } = ops("cancelled");
    const r = await forwardTaskComment(e, t, "Trotzdem weitermachen.", deps);
    expect(calls[0].reopen).toBe(true);
    expect(r.ok).toBe(true);
    expect(e.tasks.find((x) => x.id === t.id)?.status).toBe("offen");
  });

  it("behält den Kommentar lokal, wenn Paperclip ihn nicht annimmt", async () => {
    const e = mk();
    const t = delegated(e, "erledigt");
    e.patchTask(t.id, { comment: "Nachbessern." });
    const { deps } = ops("done", true);
    const r = await forwardTaskComment(e, t, "Nachbessern.", deps);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("nicht erreichbar");
    expect(e.tasks.find((x) => x.id === t.id)?.comments?.map((c) => c.text)).toContain("Nachbessern.");
    expect(e.tasks.find((x) => x.id === t.id)?.status).toBe("erledigt");
  });
});

describe("forwardTaskComment — Aufgabe ohne Delegation", () => {
  it("öffnet eine erledigte Karte wieder, damit der Sync sie neu verteilt", async () => {
    const e = mk();
    const t = e.addTask("Selbst erledigt") as Task;
    e.patchTask(t.id, { status: "erledigt", evidence: "Notiz angelegt" });
    const r = await forwardTaskComment(e, e.tasks.find((x) => x.id === t.id)!, "Doch nochmal.", ops("done").deps);
    expect(r).toMatchObject({ ok: true, hinweis: "Kommentar gespeichert; Aufgabe ist wieder offen und wird neu verteilt." });
    expect(e.tasks.find((x) => x.id === t.id)?.status).toBe("offen");
  });

  it("lässt eine offene Karte offen und speichert nur", async () => {
    const e = mk();
    const t = e.addTask("Läuft noch") as Task;
    const r = await forwardTaskComment(e, e.tasks.find((x) => x.id === t.id)!, "Notiz am Rande.", ops("todo").deps);
    expect(r).toMatchObject({ ok: true, hinweis: "Kommentar gespeichert." });
    expect(e.tasks.find((x) => x.id === t.id)?.status).toBe("offen");
  });
});

describe("descriptionFor", () => {
  it("trägt die letzten Nutzer-Anmerkungen ins Issue, damit eine Neuverteilung sie kennt", () => {
    const e = mk();
    const t = e.addTask("Mit Anmerkungen") as Task;
    e.patchTask(t.id, { comment: "Erste Anmerkung" });
    e.patchTask(t.id, { comment: "Zweite, wichtigere Anmerkung" });
    const d = descriptionFor(e.tasks.find((x) => x.id === t.id)!);
    expect(d).toContain("Anmerkungen des Nutzers:");
    expect(d).toContain("„Erste Anmerkung“");
    expect(d).toContain("„Zweite, wichtigere Anmerkung“");
  });

  it("enthält die Größensregel, damit zu große Aufgaben in Teil-Issues aufgeteilt werden", () => {
    const e = mk();
    const t = e.addTask("Große Aufgabe") as Task;
    const d = descriptionFor(e.tasks.find((x) => x.id === t.id)!);
    expect(d).toContain("Größensregel");
    expect(d).toContain("parentId");
  });
});

describe("promoteAgentIssues — Teil-Issues", () => {
  it("nimmt Teil-Issues eines delegierten Issues als eigene Karten aufs Board", () => {
    const e = mk();
    const t = e.addTask("Geh mal alle Tickets durch") as Task;
    e.linkDelegation(t.id, "issue-parent", "NEX-50");
    const created = promoteAgentIssues(e, [
      { id: "issue-child", identifier: "NEX-51", title: "Teil 1: Offene Tickets prüfen", status: "todo", parentId: "issue-parent" },
      { id: "issue-orphan", identifier: "NEX-52", title: "Fremdes Teil-Issue ohne bekannten Eltern", status: "todo", parentId: "unbekannt" },
      { id: "issue-top", identifier: "NEX-53", title: "Oberstes Agent-Issue", status: "in_progress" },
    ]);
    expect(created).toEqual(["NEX-51", "NEX-53"]);
    const child = e.tasks.find((x) => x.delegation?.issueId === "issue-child")!;
    expect(child.title).toBe("Teil 1: Offene Tickets prüfen");
    expect(child.origin.source).toContain("Teil-Issue von NEX-50");
    const top = e.tasks.find((x) => x.delegation?.issueId === "issue-top")!;
    expect(top.status).toBe("in Arbeit");
    expect(e.tasks.find((x) => x.delegation?.issueId === "issue-orphan")).toBeUndefined();
  });

  it("übernimmt Teil-Issues nicht doppelt und folgt ihrem Status", () => {
    const e = mk();
    const t = e.addTask("Aufgabe mit Teil-Issue") as Task;
    e.linkDelegation(t.id, "issue-parent", "NEX-60");
    promoteAgentIssues(e, [{ id: "issue-child", identifier: "NEX-61", title: "Teil 2: Umsetzen", status: "todo", parentId: "issue-parent" }]);
    const again = promoteAgentIssues(e, [{ id: "issue-child", identifier: "NEX-61", title: "Teil 2: Umsetzen", status: "in_progress", parentId: "issue-parent" }]);
    expect(again).toEqual([]);
    expect(e.tasks.filter((x) => x.delegation?.issueId === "issue-child")).toHaveLength(1);
  });
});
