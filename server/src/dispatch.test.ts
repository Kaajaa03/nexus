import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { explainRoute, matchRule, routeAgentName } from "./dispatch.ts";
import { descriptionFor, promoteAgentIssues, routePreview, wslPath } from "./ext-delegation.ts";
import { Engine } from "./runs.ts";

describe("routeAgentName", () => {
  const names = ["Orchestrator", "Architekt", "Coder", "Reviewer", "Tester", "Security", "Researcher", "Docs", "Brain-Keeper", "Designer"];
  it("wählt nach Schlüsselwort", () => {
    expect(routeAgentName("E2E-Tests auf Lücken prüfen", names)).toBe("Tester");
    expect(routeAgentName("Bugfix in scripts/doctor", names)).toBe("Coder");
    expect(routeAgentName("README dokumentieren", names)).toBe("Docs");
    expect(routeAgentName("Vault-Inbox aufräumen", names)).toBe("Brain-Keeper");
    expect(routeAgentName("Oberfläche der Halle prüfen", names)).toBe("Designer");
    expect(routeAgentName("Recherche zu Preisen", names)).toBe("Researcher");
  });
  it("Fallback ist der Orchestrator", () => {
    expect(routeAgentName("irgendwas Undefinierbares", names)).toBe("Orchestrator");
  });
  it("ohne Treffer-Agent den ersten Namen", () => {
    expect(routeAgentName("E2E-Tests prüfen", ["Orchestrator"])).toBe("Orchestrator");
    expect(routeAgentName("Bugfix", ["A", "B"])).toBe("A");
  });
  it("ohne Agents null", () => {
    expect(routeAgentName("was auch immer", [])).toBeNull();
  });
});

describe("explainRoute / matchRule", () => {
  const names = ["Orchestrator", "Coder", "Reviewer", "Researcher", "Brain-Keeper"];
  it("nennt das auslösende Stichwort", () => {
    expect(explainRoute("Recherche zu Preisen", names)).toEqual({ agent: "Researcher", keyword: "recherch", fallback: false });
    expect(explainRoute("Code-Review: nexus main", names)).toEqual({ agent: "Reviewer", keyword: "review", fallback: false });
    expect(explainRoute("Vault aufräumen: Inbox", names)).toEqual({ agent: "Brain-Keeper", keyword: "vault", fallback: false });
    expect(explainRoute("Bugfix untersuchen: Login", names)).toEqual({ agent: "Coder", keyword: "bugfix", fallback: false });
  });
  it("Fallback ohne Stichwort, Regel ohne vorhandenen Agent zählt nicht", () => {
    expect(explainRoute("irgendwas", names)).toEqual({ agent: "Orchestrator", keyword: null, fallback: true });
    expect(explainRoute("E2E-Tests prüfen", names)).toEqual({ agent: "Orchestrator", keyword: null, fallback: true });
  });
  it("matchRule ohne Namen sieht alle Regeln", () => {
    expect(matchRule("E2E-Tests prüfen")).toEqual({ agent: "Tester", keyword: "e2e" });
    expect(matchRule("nichts")).toBeNull();
  });
});

describe("routePreview", () => {
  const agents = [{ id: "a1", name: "Orchestrator", status: "idle" }, { id: "a2", name: "Researcher", status: "paused" }, { id: "a3", name: "Coder", status: "terminated" }];
  it("verbunden: Agent und Grund", () => {
    const r = routePreview("Recherche: Preise", { connected: true, agents });
    expect(r).toMatchObject({ connected: true, agent: "Researcher", keyword: "recherch", paused: true });
    expect(r.text).toBe("→ geht an Researcher, weil Stichwort „recherch“ · Agent ist pausiert und wird dafür fortgesetzt");
  });
  it("beendete Agents zählen nicht, Fallback wird benannt", () => {
    expect(routePreview("Bugfix im Login", { connected: true, agents }).text).toBe("→ geht an Orchestrator (kein Stichwort erkannt, Fallback)");
  });
  it("ohne Paperclip ehrlich nicht angebunden", () => {
    const r = routePreview("Recherche: Preise", { connected: false });
    expect(r.agent).toBeNull();
    expect(r.text).toMatch(/^Delegation nicht angebunden .*bleibt lokal\. Stichwort „recherch“ ginge an Researcher\.$/);
  });
  it("ohne Agents und bei zu kurzem Titel", () => {
    expect(routePreview("Recherche", { connected: true, agents: [] }).text).toBe("Keine Agents in Paperclip: die Aufgabe bleibt lokal.");
    expect(routePreview("ab", { connected: true, agents }).text).toBe("");
  });
});

describe("noteIssueStatus", () => {
  it("merkt den Issue-Status nur für delegierte Aufgaben und nur bei Änderung", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-iss-"));
    const e = new Engine({} as never, dir);
    const t = e.addTask("Blockierte Aufgabe") as { id: string };
    expect(e.noteIssueStatus(t.id, "blocked")).toBe(false);
    e.linkDelegation(t.id, "issue-1", "NEX-1");
    expect(e.noteIssueStatus(t.id, "blocked")).toBe(true);
    expect(e.noteIssueStatus(t.id, "blocked")).toBe(false);
    expect(new Engine({} as never, dir).tasks[0].issueStatus).toBe("blocked");
  });
  it("Beschreibung aus der Vorlage geht in die Delegation", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-desc-"));
    const t = new Engine({} as never, dir).addTask("Recherche: Preise", "", "Quellen vergleichen") as never;
    expect(descriptionFor(t)).toContain("Beschreibung: Quellen vergleichen");
  });
});

describe("applyDelegationState", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-disp-")); });
  const mkDelegated = () => {
    const e = new Engine({} as never, dir);
    const t = e.addTask("Aufgabe für den Sync-Test") as { id: string };
    e.linkDelegation((t as { id: string }).id, "issue-1234", "NEX-9");
    return { e, id: (t as { id: string }).id };
  };
  it("in_progress → in Arbeit", () => {
    const { e, id } = mkDelegated();
    const t = e.applyDelegationState(id, "in_progress") as { status: string };
    expect(t.status).toBe("in Arbeit");
  });
  it("done → erledigt mit Nachweis", () => {
    const { e, id } = mkDelegated();
    const t = e.applyDelegationState(id, "done", "NEX-9 von Coder erledigt — „fertig“") as { status: string; evidence: string };
    expect(t.status).toBe("erledigt");
    expect(t.evidence).toContain("Coder");
  });
  it("cancelled → wieder offen mit Nachweis", () => {
    const { e, id } = mkDelegated();
    const t = e.applyDelegationState(id, "cancelled", "abgebrochen") as { status: string };
    expect(t.status).toBe("offen");
    expect((t as { evidence?: string }).evidence).toBe("abgebrochen");
  });
  it("nicht delegierte Aufgabe wird abgelehnt", () => {
    const e = new Engine({} as never, dir);
    const t = e.addTask("Lokale Aufgabe") as { id: string };
    expect(typeof e.applyDelegationState(t.id, "done")).toBe("string");
  });
});

describe("promoteAgentIssues", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-prom-")); });
  it("übernimmt ein offenes Agent-Issue als delegierte Karte", () => {
    const e = new Engine({} as never, dir);
    const created = promoteAgentIssues(e, [{ id: "iss-aaaa", identifier: "NEX-20", title: "Vault-Inbox aufräumen", status: "todo" }]);
    expect(created).toEqual(["NEX-20"]);
    const t = e.tasks.find((x) => x.delegation?.issueId === "iss-aaaa");
    expect(t).toBeDefined();
    expect(t!.assignee).toBe("Agent");
    expect(t!.status).toBe("offen");
  });
  it("in_progress → Karte in Arbeit", () => {
    const e = new Engine({} as never, dir);
    promoteAgentIssues(e, [{ id: "iss-bbbb", identifier: "NEX-21", title: "Feature ausbauen", status: "in_progress" }]);
    expect(e.tasks[0].status).toBe("in Arbeit");
  });
  it("Duplikate, erledigte und zu kurze Issues bleiben außen vor; Teil-Issues delegierter Eltern werden übernommen", () => {
    const e = new Engine({} as never, dir);
    const t = e.addTask("Schon delegiert") as { id: string };
    e.linkDelegation(t.id, "iss-cccc", "NEX-22");
    const created = promoteAgentIssues(e, [
      { id: "iss-cccc", identifier: "NEX-22", title: "Duplikat", status: "todo" },
      { id: "iss-dddd", identifier: "NEX-23", title: "Subtask", status: "todo", parentId: "iss-cccc" },
      { id: "iss-eeee", identifier: "NEX-24", title: "Erledigt", status: "done" },
      { id: "iss-ffff", identifier: "NEX-25", title: "ab", status: "todo" },
    ]);
    expect(created).toEqual(["NEX-23"]);
    expect(e.tasks).toHaveLength(2);
    expect(e.tasks.find((x) => x.delegation?.issueId === "iss-dddd")?.origin.source).toContain("Teil-Issue von NEX-22");
  });
});

describe("wslPath", () => {
  it("übersetzt Windows-Pfade in WSL-Form", () => {
    expect(wslPath("C:\\Users\\user\\OneDrive\\Documents\\obsidian")).toBe("/mnt/c/Users/user/OneDrive/Documents/obsidian");
    expect(wslPath("/already/linux")).toBe("/already/linux");
  });
});
