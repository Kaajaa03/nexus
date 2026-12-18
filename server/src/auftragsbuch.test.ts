import { describe, it, expect } from "vitest";
import { age, buildCards, canCreate, cardRuns, counts, dur, filterCards, folderName, issueLane, lastRun, pcRunRows, runAgeSeconds, taskLane, TEMPLATES, templateOnly, workLine } from "../../web/src/app/auftragsbuch.ts";
import { explainRoute } from "./dispatch.ts";
import type { Task } from "../../web/src/app/types.ts";

const T0 = 1_800_000_000_000;
const task = (id: string, x: Partial<Task> = {}): Task => ({ id, title: `Aufgabe ${id}`, status: "offen", created: T0, updated: T0, origin: { runId: "manuell", source: "", quote: "" }, assignee: "Nutzer", ...x });
const iso = (n: number) => new Date(n).toISOString();
const pc = {
  agents: [{ id: "ag1", name: "Researcher", model: "sonnet" }, { id: "ag2", name: "Coder", model: null }],
  issues: [
    { id: "i1", identifier: "NEX-1", title: "delegiert", status: "blocked", assigneeAgentId: "ag1" },
    { id: "i2", identifier: "NEX-2", title: "Agent-eigene Aufgabe", status: "in_review", assigneeAgentId: "ag2", createdAt: iso(T0 - 1000) },
    { id: "i3", identifier: "NEX-3", title: "fertig", status: "done", assigneeAgentId: "ag2" },
  ],
  runs: [
    { id: "r-alt", status: "succeeded", startedAt: iso(T0 - 9000), finishedAt: iso(T0 - 8000), issueId: "i1", model: "haiku" },
    { id: "r-neu", status: "running", startedAt: iso(T0 - 2000), finishedAt: null, issueId: "i1", model: "sonnet" },
  ],
};

describe("buildCards", () => {
  const tasks = [
    task("a", { comments: [{ at: T0, text: "x" }, { at: T0, text: "y" }] }),
    task("b", { status: "in Arbeit", delegation: { issueId: "i1", identifier: "NEX-1", at: T0 } }),
    task("c", { status: "erledigt", evidence: "Commit abc" }),
    task("d", { delegation: { issueId: "i-weg", identifier: "NEX-9", at: T0 }, issueStatus: "blocked" }),
  ];
  const cards = buildCards(tasks, pc);
  const by = (k: string) => cards.find((c) => c.key === k)!;
  it("Lanes: blockiert ist Markierung in Läuft (live, sonst gemerkt), erledigt hat Vorrang", () => {
    expect(by("t:a").lane).toBe("offen");
    expect(by("t:b")).toMatchObject({ lane: "arbeit", blocked: true, status: "blockiert" });
    expect(by("t:c").lane).toBe("erledigt");
    expect(by("t:d")).toMatchObject({ lane: "arbeit", blocked: true });
    expect(by("t:a").blocked).toBe(false);
  });
  it("Rev zählt Nachträge, Nachweis-Marke nur mit Nachweis", () => {
    expect([by("t:a").rev, by("t:b").rev]).toEqual(["C", "A"]);
    expect(by("t:c").evidence).toBe("Commit abc");
    expect(by("t:a").evidence).toBeNull();
  });
  it("Agent und Werkstoff (Modell) aus Paperclip, Live-Lauf = neuester Lauf des Issues", () => {
    expect(by("t:b")).toMatchObject({ agent: "Researcher", model: "sonnet", ident: "NEX-1", atAgent: true });
    expect(by("t:b").run?.id).toBe("r-neu");
    expect(by("t:a")).toMatchObject({ agent: null, atAgent: false, run: null });
  });
  it("übernimmt offene Issues ohne NEXUS-Aufgabe, nicht verknüpfte doppelt und keine abgeschlossenen", () => {
    expect(cards.filter((c) => c.kind === "issue").map((c) => [c.ident, c.lane, c.status, c.agent])).toEqual([["NEX-2", "pruefen", "in Prüfung", "Coder"]]);
  });
  it("ohne Paperclip nur lokale Karten, delegierte ehrlich ohne Agent-Namen", () => {
    const solo = buildCards(tasks, null);
    expect(solo).toHaveLength(4);
    expect(solo.find((c) => c.key === "t:b")).toMatchObject({ lane: "arbeit", agent: "Agent", model: null });
  });
});

describe("Timeline (NEX-74)", () => {
  it("pcRunRows: nur Läufe des Issues, chronologisch (ältester zuerst), Fehler übernommen", () => {
    expect(pcRunRows(pc.runs, "i1").map((r) => [r.id, r.status, r.model])).toEqual([["r-alt", "succeeded", "haiku"], ["r-neu", "running", "sonnet"]]);
    expect(pcRunRows(pc.runs, "i2")).toEqual([]);
    expect(pcRunRows(pc.runs, null)).toEqual([]);
  });
  it("cardRuns: Paperclip-Läufe plus Ursprungs-Lauf aus dem Protokoll, sortiert nach Start", () => {
    const rows = cardRuns(pc.runs, "i1", { id: "n1", status: "done", created: T0 - 12000, finished: T0 - 11000 });
    expect(rows.map((r) => [r.id, r.src])).toEqual([["n1", "protokoll"], ["r-alt", "paperclip"], ["r-neu", "paperclip"]]);
  });
  it("cardRuns: lokale Aufgabe ohne Issue bekommt nur ihren Protokoll-Lauf; Läufe ohne Zeitpunkt stehen hinten", () => {
    expect(cardRuns(undefined, null, { id: "n1", status: "failed", created: T0 }).map((r) => [r.id, r.src, r.status])).toEqual([["n1", "protokoll", "failed"]]);
    const ohne = cardRuns([{ id: "spät", status: "queued", startedAt: null, finishedAt: null, issueId: "i1" }], "i1", null);
    expect(ohne.map((r) => r.id)).toEqual(["spät"]);
  });
  it("buildCards: lokale Aufgabe zeigt ihren Ursprungs-Lauf als Protokoll-Zeile; delegierte den neuesten Paperclip-Lauf", () => {
    const protokoll = [{ id: "n1", status: "done", created: T0 - 5000, finished: T0 - 4000 }];
    const cards = buildCards([task("a", { origin: { runId: "n1", source: "", quote: "" } }), task("b", { delegation: { issueId: "i1", identifier: "NEX-1", at: T0 } })], pc, protokoll);
    expect(cards.find((c) => c.key === "t:a")).toMatchObject({ runs: [{ id: "n1", src: "protokoll", status: "done" }], run: { id: "n1", src: "protokoll" } });
    expect(cards.find((c) => c.key === "t:b")).toMatchObject({ run: { id: "r-neu", src: "paperclip" } });
    expect(cards.find((c) => c.key === "t:b")?.runs.map((r) => r.id)).toEqual(["r-alt", "r-neu"]);
  });
  it("dur kurz: Sekunden, Minuten, Stunden", () => {
    expect([dur(500), dur(45000), dur(180000), dur(7200000)]).toEqual(["1 s", "45 s", "3 min", "2 h"]);
  });
  it("runAgeSeconds kennt auch Protokoll-Zeilen (wartet = 0, fertig altert)", () => {
    expect(runAgeSeconds({ id: "x", src: "protokoll", status: "waiting", startedAt: T0, finishedAt: null, model: null, error: null }, T0 + 1000)).toBe(0);
    expect(runAgeSeconds({ id: "x", src: "protokoll", status: "done", startedAt: T0, finishedAt: T0 + 60000, model: null, error: null }, T0 + 120000)).toBe(60);
  });
});

describe("filterCards / counts", () => {
  const cards = buildCards([task("a", { title: "Recherche Preise" }), task("b", { delegation: { issueId: "i1", identifier: "NEX-1", at: T0 } }), task("c", { status: "erledigt", evidence: "ok" })], pc);
  it("Filter Alle · Bei Agents · Blockiert · Erledigt", () => {
    expect(filterCards(cards, "alle", "").length).toBe(4);
    expect(filterCards(cards, "agents", "").map((c) => c.key).sort()).toEqual(["i:i2", "t:b"]);
    expect(filterCards(cards, "blockiert", "").map((c) => c.key)).toEqual(["t:b"]);
    expect(filterCards(cards, "erledigt", "").map((c) => c.key)).toEqual(["t:c"]);
  });
  it("Suche über Titel, Kennung und Agent", () => {
    expect(filterCards(cards, "alle", "preise").map((c) => c.key)).toEqual(["t:a"]);
    expect(filterCards(cards, "alle", "nex-2").map((c) => c.key)).toEqual(["i:i2"]);
    expect(filterCards(cards, "alle", "research").map((c) => c.key)).toEqual(["t:b"]);
  });
  it("zählt je Lane und bei Agents", () => {
    expect(counts(cards)).toEqual({ offen: 1, arbeit: 1, pruefen: 1, erledigt: 1, agents: 2, blockiert: 1 });
  });
});

describe("Arbeit: lokale Läufe", () => {
  const w = (state: "wartet" | "läuft" | "fertig" | "fehler" | "abgebrochen", x = {}) => ({ agent: "kayy-coder", cwd: "C:/ai/nexus", why: { agent: "Stichwort", cwd: "Ordner" }, state, attempts: [], ...x });
  it("taskLane: wartet/läuft → Läuft, fertig → Prüfen, Fehler/Abbruch → Offen, erledigt gewinnt", () => {
    expect(taskLane({ status: "in Arbeit", work: w("wartet") }, null)).toBe("arbeit");
    expect(taskLane({ status: "in Arbeit", work: w("läuft") }, null)).toBe("arbeit");
    expect(taskLane({ status: "in Arbeit", work: w("fertig") }, null)).toBe("pruefen");
    expect(taskLane({ status: "in Arbeit", work: w("fehler") }, null)).toBe("offen");
    expect(taskLane({ status: "in Arbeit", work: w("abgebrochen") }, null)).toBe("offen");
    expect(taskLane({ status: "erledigt", work: w("fertig") }, null)).toBe("erledigt");
    expect(taskLane({ status: "offen" }, "in_review")).toBe("pruefen");
  });
  it("Karte trägt Lauf, Agent und zählt als bei Agents", () => {
    const [c] = buildCards([task("x", { status: "in Arbeit", work: w("läuft", { log: [{ ts: T0, tool: "Edit", target: "a.ts" }] }) })], null);
    expect(c).toMatchObject({ lane: "arbeit", status: "läuft", agent: "kayy-coder", atAgent: true });
    expect(workLine(c.work!)).toBe("Edit a.ts");
  });
  it("workLine und folderName", () => {
    expect(workLine(w("wartet", { queuePos: 2 }))).toBe("wartet · Platz 2");
    expect(workLine(w("läuft"))).toBe("startet …");
    expect(workLine(w("fehler", { error: "Zeitüberschreitung nach 30 min" }))).toBe("Zeitüberschreitung nach 30 min");
    expect([folderName("C:/ai/nexus"), folderName("C:\\ai\\lernseite-app\\")]).toEqual(["nexus", "lernseite-app"]);
  });
});

describe("Vorlagen", () => {
  it("jede Vorlage trägt ein Routing-Stichwort für den passenden Agent", () => {
    const names = ["Orchestrator", "Researcher", "Reviewer", "Brain-Keeper", "Coder"];
    const want: Record<string, string> = { recherche: "Researcher", review: "Reviewer", vault: "Brain-Keeper", bug: "Coder" };
    for (const t of TEMPLATES) {
      const r = explainRoute(`${t.title}x`, names);
      expect([t.id, r.agent, r.fallback]).toEqual([t.id, want[t.id], false]);
      expect(t.description.length).toBeGreaterThan(20);
    }
  });
  it("nur der Vorlagen-Anfang ist noch nicht anlegbar", () => {
    expect(templateOnly("Recherche: ")).toBe(true);
    expect(canCreate("Recherche:")).toBe(false);
    expect(canCreate("Recherche: Preise")).toBe(true);
    expect(canCreate("Vault aufräumen: Inbox verarbeiten")).toBe(true);
    expect(canCreate("ab")).toBe(false);
  });
});

describe("Hilfen", () => {
  it("issueLane, lastRun, age, runAgeSeconds", () => {
    expect(["todo", "in_progress", "in_review", "blocked", "done", "cancelled"].map(issueLane)).toEqual(["offen", "arbeit", "pruefen", "arbeit", null, null]);
    expect(lastRun(pc.runs, "i1")?.id).toBe("r-neu");
    expect(lastRun(pc.runs, null)).toBeNull();
    expect([age(T0 - 30000, T0), age(T0 - 2 * 3600000, T0), age(T0 - 3 * 86400000, T0)]).toEqual(["1 min", "2 h", "3 d"]);
    expect(runAgeSeconds(pc.runs[1], T0)).toBe(0);
    expect(runAgeSeconds(pc.runs[0], T0)).toBe(8);
    expect(runAgeSeconds({ id: "x", status: "failed", startedAt: null, finishedAt: null, issueId: null }, T0)).toBeNull();
  });
});
