import { describe, it, expect } from "vitest";
import { buildStream, filterEvents, firstLines, groupRows, matchNotes, shortTarget, toolText, WINDOW_MS } from "../../web/src/app/streams.ts";
import { groupEv, isInternalTool, mcpName, type Ev, type Session, type Sub } from "../../web/src/app/halle-model.ts";

const NOW = 1_000_000_000;
const ev = (ago: number, tool: string, target = "x"): Ev => ({ ts: NOW - ago * 1000, tool, target });
const sub = (id: string, events: Ev[]): Sub => ({ id, type: "Explore", description: "Vault durchsuchen", model: "Sonnet", status: "arbeitet", finished: false, lastTs: NOW, events, activity: [] });
const ses = (id: string, events: Ev[], subs: Sub[] = []): Session => ({ id, project: `p-${id}`, title: `Titel ${id}`, model: "Opus", status: "arbeitet", lastTs: NOW, outTokens: 0, events, activity: [], profile: [], profileSpan: 900, subs });

describe("shortTarget", () => {
  it("kürzt Windows-Pfade auf die letzten zwei Segmente", () => {
    expect(shortTarget("C:\\Users\\user\\AppData\\Local\\Temp\\proj\\web\\src\\app\\Halle.tsx")).toBe("…/app/Halle.tsx");
  });
  it("kürzt POSIX-Pfade und Pfade mit Leerzeichen", () => {
    expect(shortTarget("/home/user/Vault Müller/Projekte/Paperclip.md")).toBe("…/Projekte/Paperclip.md");
    expect(shortTarget("C:\\Users\\user\\My Vault\\Home.md")).toBe("…/My Vault/Home.md");
  });
  it("lässt kurze Pfade, Befehle, Muster und Namen unverändert", () => {
    expect(shortTarget("Ordner/Datei.md")).toBe("Ordner/Datei.md");
    expect(shortTarget("npm test -- --run")).toBe("npm test -- --run");
    expect(shortTarget("cd /x && ls /tmp")).toBe("cd /x && ls /tmp");
    expect(shortTarget("Freigabe")).toBe("Freigabe");
    expect(shortTarget("")).toBe("");
  });
});

describe("filterEvents", () => {
  const list = [ev(5, "Bash"), ev(10, "Read"), ev(20, "Edit"), ev(1000, "Bash"), ev(30, "Grep")];
  it("lässt ohne Ausgang alles durch", () => { expect(filterEvents(list, null, NOW)).toHaveLength(5); });
  it("behält nur das Werkzeug und nur die letzten 15 min", () => {
    expect(filterEvents(list, "bash", NOW).map((e) => e.tool)).toEqual(["Bash"]);
    expect(filterEvents(list, "read", NOW).map((e) => e.tool)).toEqual(["Read", "Grep"]);
    expect(filterEvents(list, "write", NOW).map((e) => e.tool)).toEqual(["Edit"]);
    expect(WINDOW_MS).toBe(900_000);
  });
});

describe("groupRows", () => {
  it("bündelt gleiche aufeinanderfolgende Aufrufe mit Zähler", () => {
    const r = groupRows([ev(1, "Read", "a"), ev(2, "Read", "a"), ev(3, "Read", "b")]);
    expect(r.map((x) => [x.target, x.n])).toEqual([["a", 2], ["b", 1]]);
  });
  it("trennt nach Herkunft", () => {
    expect(groupRows([{ ...ev(1, "Read", "a"), who: "A" }, { ...ev(2, "Read", "a"), who: "B" }])).toHaveLength(2);
  });
});

describe("Werkzeugzeilen: interne und MCP-Werkzeuge", () => {
  it("erkennt App-interne Werkzeuge (mcp__ccd_…)", () => {
    expect(isInternalTool("mcp__ccd_turn__wrap_up")).toBe(true);
    expect(isInternalTool("mcp__ccd_session__mark_chapter")).toBe(true);
    expect(isInternalTool("mcp__github__create_issue")).toBe(false);
    expect(isInternalTool("Read")).toBe(false);
  });
  it("benennt MCP-Werkzeuge kurz als Server:Tool", () => {
    expect(mcpName("mcp__github__create_issue")).toBe("github:create_issue");
    expect(mcpName("mcp__claude-in-chrome__navigate")).toBe("claude-in-chrome:navigate");
    expect(mcpName("Bash")).toBe("Bash");
    expect(toolText("mcp__github__create_issue", "{\"title\":\"x\"}")).toBe("github:create_issue");
    expect(toolText("Read", "/a/b/c.md")).toBe("…/b/c.md");
    expect(toolText("Skill", "")).toBe("Skill");
  });
  it("blendet interne Werkzeuge in Listen und Strömen aus", () => {
    const e = [ev(1, "mcp__ccd_turn__wrap_up"), ev(2, "mcp__github__get_pr", "{}"), ev(3, "Read", "a")];
    expect(groupEv(e).map((x) => x.tool)).toEqual(["mcp__github__get_pr", "Read"]);
    expect(groupRows(e).map((x) => x.tool)).toEqual(["mcp__github__get_pr", "Read"]);
    const st = buildStream({ sessions: [ses("a", e)], top: [], selSession: "a", selSub: null, exit: null, nowMs: NOW })!;
    expect(st.rows).toHaveLength(2);
    expect(st.sub).toContain("2 Aufrufe");
  });
});

describe("buildStream", () => {
  const s1 = ses("s1", [ev(5, "Bash", "npm test"), ev(10, "Read", "a.md"), ev(1200, "Bash", "alt")], [sub("u1", [ev(7, "Read", "b.md"), ev(8, "Bash", "ls")])]);
  const s2 = ses("s2", [ev(3, "Edit", "c.md")]);
  const base = { sessions: [s1, s2], top: [s1, s2], selSession: null, selSub: null, exit: null, nowMs: NOW };
  it("zeigt ohne Auswahl und Filter nichts", () => { expect(buildStream(base)).toBeNull(); });
  it("Session-Strom: alle Ereignisse der Session, Kopf nennt den Buchstaben", () => {
    const x = buildStream({ ...base, selSession: "s2" })!;
    expect(x.head).toBe("EREIGNISSTROM · B");
    expect(x.rows.map((r) => r.target)).toEqual(["c.md"]);
    expect(x.sub).toContain("1 Aufruf");
  });
  it("Ausgangs-Filter allein: nur dieses Werkzeug aus allen Sessions und Subagents der letzten 15 min, neueste zuerst", () => {
    const x = buildStream({ ...base, exit: "bash" })!;
    expect(x.head).toBe("AUSGANG · BASH");
    expect(x.rows.map((r) => [r.target, r.who])).toEqual([["npm test", "A"], ["ls", "Explore"]]);
    expect(x.sub).toContain("nur BASH · letzte 15 min");
    expect(x.filter).toBe("bash");
  });
  it("Session plus Filter: nur deren Werkzeug, nicht die alten Aufrufe", () => {
    const x = buildStream({ ...base, selSession: "s1", exit: "bash" })!;
    expect(x.rows.map((r) => r.target)).toEqual(["npm test"]);
  });
  it("Subagent-Spur: Ereignisse des Subagents", () => {
    const x = buildStream({ ...base, selSub: "u1" })!;
    expect(x.head).toBe("SPUR · EXPLORE");
    expect(x.rows.map((r) => r.target)).toEqual(["b.md", "ls"]);
    expect(buildStream({ ...base, selSub: "u1", exit: "bash" })!.rows.map((r) => r.target)).toEqual(["ls"]);
  });
  it("meldet ehrlich leer statt leer zu bleiben", () => {
    expect(buildStream({ ...base, selSession: "s2", exit: "bash" })!.empty).toMatch(/Kein BASH-Aufruf/);
    expect(buildStream({ ...base, selSession: "gibt-es-nicht" })).toBeNull();
  });
});

describe("firstLines", () => {
  it("überspringt Frontmatter und Leerzeilen, nimmt sechs Zeilen", () => {
    const md = "---\ntype: x\ntags: [a]\n---\n\n# Titel\n\nZeile 2\nZeile 3\nZeile 4\nZeile 5\nZeile 6\nZeile 7\n";
    expect(firstLines(md)).toEqual(["# Titel", "", "Zeile 2", "Zeile 3", "Zeile 4", "Zeile 5"]);
  });
  it("kürzt lange Zeilen und kommt mit CRLF und ohne Frontmatter klar", () => {
    const l = firstLines("A".repeat(200) + "\r\nB", 6, 20);
    expect(l[0]).toHaveLength(20);
    expect(l[0].endsWith("…")).toBe(true);
    expect(l[1]).toBe("B");
  });
  it("hält eine unvollständige Frontmatter-Klammer nicht für Frontmatter", () => {
    expect(firstLines("---\nnur Strich\nweiter")[0]).toBe("---");
  });
});

describe("matchNotes", () => {
  const files = ["Projekte/Paperclip.md", "Entscheidungen/WSL.md", "Home.md"];
  it("ordnet absolute Windows- und POSIX-Ziele den Vault-Pfaden zu, ohne Duplikate, in Eingabereihenfolge", () => {
    expect(matchNotes(["C:\\V\\Projekte\\Paperclip.md", "/mnt/c/V/Entscheidungen/WSL.md", "c:\\v\\projekte\\paperclip.md", "npm test", "C:\\V\\Other\\Home2.md"], files)).toEqual(["Projekte/Paperclip.md", "Entscheidungen/WSL.md"]);
  });
  it("trifft Home.md nur als ganzes Segment", () => {
    expect(matchNotes(["C:\\V\\Archiv\\OldHome.md"], files)).toEqual([]);
    expect(matchNotes(["C:\\V\\Home.md"], files)).toEqual(["Home.md"]);
  });
});
