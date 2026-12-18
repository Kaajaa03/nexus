import { describe, it, expect } from "vitest";
import { autoNeedsConfirm, autoWrites, ghost, linkCitations, pickNote, listFor, modeOf, needsConfirm, parseCommand, preview, pushHistory, readHistory, resolveAgent, resolveAuto, stepHistory, taskHits, type Ctx } from "../../web/src/app/cmdline.ts";

const agents = [
  { id: "a1", name: "Orchestrator", role: "ceo", status: "idle" },
  { id: "a2", name: "Coder", role: "engineer", status: "paused" },
  { id: "a3", name: "Brain-Keeper", role: "ops", status: "idle" },
  { id: "a4", name: "QA Runner", status: "idle" },
  { id: "a5", name: "Coach-Bot", status: "idle" },
];
const autos = [{ id: "u1", name: "Morgenbriefing", manual: true }, { id: "u2", name: "Wochenrückblick" }, { id: "u3", name: "Morgen Rundgang" }];
const notes = [{ path: "Projekte/Paperclip.md", title: "Paperclip" }, { path: "Entscheidungen/WSL.md", title: "WSL" }];
const ctx = (o: Partial<Ctx> = {}): Ctx => ({ agents, paperclip: "ok", automations: autos, notes, ...o });

describe("parseCommand: Präfix bestimmt den Modus", () => {
  it("leer und nur Leerzeichen", () => {
    expect(parseCommand("").kind).toBe("empty");
    expect(parseCommand("   ").kind).toBe("empty");
  });
  it("Freitext = Vault-Frage", () => {
    expect(parseCommand("  Was gilt für WSL?  ")).toEqual({ kind: "ask", text: "Was gilt für WSL?" });
    expect(parseCommand("a/b @c #d >e")).toEqual({ kind: "ask", text: "a/b @c #d >e" });
  });
  it("/ Navigation, exakt und eindeutiges Präfix", () => {
    for (const [w, v] of [["halle", "halle"], ["fragen", "home"], ["console", "home"], ["protokoll", "verlauf"], ["verlauf", "verlauf"], ["wissen", "wissen"], ["aufgaben", "aufgaben"], ["automationen", "automationen"], ["agents", "agents"], ["coach", "coach"]])
      expect(parseCommand(`/${w}`)).toMatchObject({ kind: "nav", view: v });
    expect(parseCommand("/HALLE")).toMatchObject({ kind: "nav", view: "halle" });
    expect(parseCommand("/hal")).toMatchObject({ kind: "nav", view: "halle" });
    expect(parseCommand("/ca")).toMatchObject({ kind: "nav", view: null, word: "ca" });
    expect(parseCommand("/co")).toMatchObject({ view: "coach" }); // /console ist nur exakter Alias, kein Präfix-Treffer
    expect(parseCommand("/fr")).toMatchObject({ view: "home" });
    expect(parseCommand("/v")).toMatchObject({ view: "verlauf" });
    expect(parseCommand("/pro")).toMatchObject({ view: null }); // /protokoll ist nur exakter Alias
    expect(parseCommand("/aut")).toMatchObject({ view: "automationen" });
    expect(parseCommand("/a")).toMatchObject({ view: null, matches: ["aufgaben", "automationen", "agents"] });
  });
  it("/ unbekannt, leer oder nur Schrägstrich bleibt harmlos", () => {
    expect(parseCommand("/xyz")).toEqual({ kind: "nav", view: null, word: "xyz", matches: [] });
    expect(parseCommand("/")).toMatchObject({ kind: "nav", view: null, word: "", matches: [] });
    expect(parseCommand("/ halle")).toMatchObject({ view: null, word: "" });
  });
  it(": ist Alias für /", () => {
    expect(parseCommand(":halle")).toMatchObject({ kind: "nav", view: "halle" });
    expect(parseCommand(":neu Test")).toEqual({ kind: "neu", title: "Test" });
  });
  it("/neu mit Titel, ohne Titel, als Präfix", () => {
    expect(parseCommand("/neu Release prüfen")).toEqual({ kind: "neu", title: "Release prüfen" });
    expect(parseCommand("/neu")).toEqual({ kind: "neu", title: "" });
    expect(parseCommand("/neu   ")).toEqual({ kind: "neu", title: "" });
    expect(parseCommand("/ne x")).toEqual({ kind: "neu", title: "x" });
    expect(parseCommand("/NEU  Groß  und   klein ")).toEqual({ kind: "neu", title: "Groß  und   klein" });
  });
  it("@agent Auftrag", () => {
    expect(parseCommand("@coder Tests schreiben")).toEqual({ kind: "agent", name: "coder", order: "Tests schreiben" });
    expect(parseCommand("@coder")).toEqual({ kind: "agent", name: "coder", order: "" });
    expect(parseCommand("@")).toEqual({ kind: "agent", name: "", order: "" });
    expect(parseCommand("@Brain-Keeper  Inbox   aufräumen ")).toEqual({ kind: "agent", name: "Brain-Keeper", order: "Inbox   aufräumen" });
  });
  it("#notiz und #notiz ?frage", () => {
    expect(parseCommand("#paper")).toEqual({ kind: "note", query: "paper", question: null });
    expect(parseCommand("#")).toEqual({ kind: "note", query: "", question: null });
    expect(parseCommand("#paper ?Was ist offen?")).toEqual({ kind: "note", query: "paper", question: "Was ist offen?" });
    expect(parseCommand("#Meine Notiz ?was steht drin")).toEqual({ kind: "note", query: "Meine Notiz", question: "was steht drin" });
    expect(parseCommand("#paper ?")).toEqual({ kind: "note", query: "paper", question: "" });
    expect(parseCommand("#?frage")).toEqual({ kind: "note", query: "", question: "frage" });
    expect(parseCommand("#was?")).toEqual({ kind: "note", query: "was?", question: null }); // „?“ ohne Leerraum davor gehört zum Namen
    expect(parseCommand("#a ?b ?c")).toEqual({ kind: "note", query: "a", question: "b ?c" });
  });
  it(">automation", () => {
    expect(parseCommand(">Morgenbriefing")).toEqual({ kind: "auto", query: "Morgenbriefing" });
    expect(parseCommand(">  Morgen Rundgang ")).toEqual({ kind: "auto", query: "Morgen Rundgang" });
    expect(parseCommand(">")).toEqual({ kind: "auto", query: "" });
  });
  it("! führt nie etwas aus: eigener Modus ohne Argumente", () => {
    for (const t of ["!", "!ls", "!rm -rf /", "  !echo hi", "!/halle", "! @coder x"]) expect(parseCommand(t)).toEqual({ kind: "shell" });
    expect(modeOf(parseCommand("!ls"))).toBe("shell");
    expect(needsConfirm(parseCommand("!ls"))).toBe(false);
  });
  it("nur Schreibendes und nach außen Wirkendes braucht Bestätigung", () => {
    expect(needsConfirm(parseCommand("/neu x y"))).toBe(true);
    expect(needsConfirm(parseCommand("@coder x"))).toBe(true);
    for (const t of ["frage hier", "/halle", "#paper", "#paper ?frage", ">Morgenbriefing"]) expect(needsConfirm(parseCommand(t))).toBe(false);
  });
});

describe("resolveAgent / resolveAuto", () => {
  it("Agent: exakt, eindeutiges Präfix, Leerzeichen als Bindestrich, mehrdeutig, unbekannt", () => {
    expect(resolveAgent("coder", agents).agent?.id).toBe("a2");
    expect(resolveAgent("orch", agents).agent?.id).toBe("a1");
    expect(resolveAgent("qa-runner", agents).agent?.id).toBe("a4");
    expect(resolveAgent("brain-k", agents).agent?.id).toBe("a3");
    const m = resolveAgent("co", agents); // Coder, Coach-Bot
    expect(m.agent).toBeNull(); expect(m.candidates.map((a) => a.id)).toEqual(["a2", "a5"]);
    expect(resolveAgent("zzz", agents)).toEqual({ agent: null, candidates: [] });
    expect(resolveAgent("", agents).agent).toBeNull();
  });
  it("Automation: exakt, Präfix, Teiltext, mehrdeutig, leer", () => {
    expect(resolveAuto("morgenbriefing", autos).auto?.id).toBe("u1");
    expect(resolveAuto("wochen", autos).auto?.id).toBe("u2");
    expect(resolveAuto("rundgang", autos).auto?.id).toBe("u3");
    expect(resolveAuto("morgen", autos).auto).toBeNull();
    expect(resolveAuto("morgen", autos).candidates).toHaveLength(2);
    expect(resolveAuto("", autos).auto).toBeNull();
  });
});

describe("ghost (Tab übernimmt den grauen Rest)", () => {
  it("Befehle", () => {
    expect(ghost("/h", ctx())).toBe("alle");
    expect(ghost("/a", ctx())).toBe("ufgaben");
    expect(ghost("/ne", ctx())).toBe("u ");
    expect(ghost("/neu", ctx())).toBe(" ");
    expect(ghost("/halle", ctx())).toBe("");
    expect(ghost("/", ctx())).toBe("");
    expect(ghost("/xyz", ctx())).toBe("");
    expect(ghost("/halle x", ctx())).toBe("");
    expect(ghost(":h", ctx())).toBe("alle");
  });
  it("Agentennamen", () => {
    expect(ghost("@or", ctx())).toBe("chestrator ");
    expect(ghost("@qa", ctx())).toBe("-Runner ");
    expect(ghost("@coder", ctx())).toBe(" ");
    expect(ghost("@coder x", ctx())).toBe("");
    expect(ghost("@zz", ctx())).toBe("");
    expect(ghost("@or", ctx({ agents: null }))).toBe("");
  });
  it("Automationen und Notizpfade", () => {
    expect(ghost(">Morgenb", ctx())).toBe("riefing");
    expect(ghost(">morgen r", ctx())).toBe("undgang");
    expect(ghost(">Morgenbriefing", ctx())).toBe("");
    expect(ghost("#Proj", ctx())).toBe("ekte/Paperclip");
    expect(ghost("#Proj ?x", ctx())).toBe("");
    expect(ghost("frage", ctx())).toBe("");
    expect(ghost(" /h", ctx())).toBe("");
    expect(ghost("!ls", ctx())).toBe("");
  });
});

describe("preview: sagt, was Enter tut", () => {
  it("Frage", () => {
    expect(preview("Was ist offen?", ctx())).toMatchObject({ tone: "info", text: expect.stringContaining("stellt Vault-Frage") });
    expect(preview("ab", ctx()).tone).toBe("warn");
  });
  it("Navigation", () => {
    expect(preview("/halle", ctx()).text).toBe("→ öffnet Halle");
    expect(preview("/xyz", ctx())).toMatchObject({ tone: "warn", text: expect.stringContaining("Unbekannter Befehl") });
    expect(preview("/a", ctx()).text).toContain("Mehrdeutig");
  });
  it("/neu nennt die Bestätigung", () => {
    expect(preview("/neu Release prüfen", ctx())).toMatchObject({ tone: "write", text: expect.stringContaining("legt Aufgabe an „Release prüfen“") });
    expect(preview("/neu Release prüfen", ctx()).text).toContain("Bestätigung nötig");
    expect(preview("/neu ab", ctx()).tone).toBe("warn");
  });
  it("@agent: Ziel, Freigabe, pausiert, unbekannt, ohne Paperclip ehrlich", () => {
    expect(preview("@orchestrator Plan erstellen", ctx())).toMatchObject({ tone: "write", text: "→ delegiert an Orchestrator · wirkt nach außen: Freigabe nötig" });
    expect(preview("@coder Fix", ctx()).text).toContain("Agent ist pausiert");
    expect(preview("@nobody Fix", ctx()).text).toContain("Kein Agent „nobody“");
    expect(preview("@co Fix", ctx()).text).toContain("Mehrdeutig");
    expect(preview("@coder", ctx()).text).toContain("Auftrag fehlt");
    expect(preview("@coder Fix", ctx({ paperclip: "offline", agents: null }))).toEqual({ tone: "error", text: "Paperclip nicht erreichbar: Delegation nicht möglich" });
  });
  it("#notiz und #notiz ?frage", () => {
    expect(preview("#Proj", ctx()).text).toContain("öffnet Projekte/Paperclip.md");
    expect(preview("#Proj", ctx({ selNote: notes[1] })).text).toContain("öffnet Entscheidungen/WSL.md");
    expect(preview("#zzz", ctx({ notes: [] })).tone).toBe("warn");
    expect(preview("#Proj ?Was ist offen?", ctx()).text).toBe("→ stellt Vault-Frage mit Kontext Projekte/Paperclip.md");
  });
  it(">automation", () => {
    expect(preview(">Morgenbriefing", ctx()).text).toContain("startet Automation „Morgenbriefing“");
    expect(preview(">morgen", ctx()).tone).toBe("warn");
    expect(preview(">nix", ctx()).text).toContain("Keine Automation");
  });
  it("! zeigt den Hinweis als Fehler", () => {
    expect(preview("!ls", ctx())).toMatchObject({ tone: "error", text: expect.stringContaining("Shell bewusst nicht unterstützt") });
  });
});

describe("listFor", () => {
  it("/ listet Befehle, filtert, endet nach dem Argument", () => {
    expect(listFor("/", ctx(), false).map((s) => s.label)).toEqual(["/halle", "/wissen", "/fragen", "/aufgaben", "/automationen", "/agents", "/verlauf", "/coach", "/neu"]);
    expect(listFor("/au", ctx(), false).map((s) => s.label)).toEqual(["/aufgaben", "/automationen", "/verlauf"]); // Präfix zuerst, dann enthält
    expect(listFor("/a", ctx(), false).map((s) => s.label).slice(0, 3)).toEqual(["/aufgaben", "/automationen", "/agents"]); // Präfix-Treffer zuerst (passt zur Ghost-Completion)
    expect(listFor("/halle x", ctx(), false)).toEqual([]);
    expect(listFor("/neu", ctx(), false)[0]).toMatchObject({ fill: "/neu " });
  });
  it("@ listet Agents, Präfix zuerst; > Automationen; # Notizen", () => {
    expect(listFor("@co", ctx(), false).map((s) => s.label)).toEqual(["@Coder", "@Coach-Bot"]);
    expect(listFor("@qa", ctx(), false)[0]).toMatchObject({ label: "@QA-Runner", fill: "@QA-Runner " });
    expect(listFor("@coder Auftrag", ctx(), false)).toEqual([]);
    expect(listFor(">morgen", ctx(), false).map((s) => s.label)).toEqual(["Morgenbriefing", "Morgen Rundgang"]);
    expect(listFor("#x", ctx(), false)[0]).toMatchObject({ note: "Projekte/Paperclip.md", fill: "#Projekte/Paperclip ?" });
    expect(listFor("#x ?frage", ctx(), false)).toEqual([]);
  });
  it("Freitext nur im erzwungenen Modus (Strg+K); leer = Bereiche und Aktionen", () => {
    expect(listFor("wsl", ctx(), false)).toEqual([]);
    expect(listFor("!ls", ctx(), true)).toEqual([]);
    const f = listFor("wsl", ctx(), true);
    expect(f[0]).toMatchObject({ ask: true }); expect(f.some((s) => s.note === "Entscheidungen/WSL.md")).toBe(true);
    const all = listFor("", ctx({ notes: [] }), true).map((s) => s.label);
    expect(all).toEqual(expect.arrayContaining(["Halle", "Wissen · Fragen", "Verlauf", "Wissen", "Arbeit", "Automationen", "Arbeit · Mannschaft", "Coach", "Neue Aufgabe", "An Agent delegieren", "Notiz suchen", "Automation starten"]));
    expect(listFor("au", ctx({ notes: [] }), true).map((s) => s.label)).toEqual(["Arbeit", "Automationen", "Verlauf"]);
  });
});

describe("Verlauf", () => {
  it("ohne Duplikate (alter Eintrag wandert nach hinten), höchstens 50, leer ignoriert", () => {
    expect(pushHistory(["a", "b", "c"], "b")).toEqual(["a", "c", "b"]);
    expect(pushHistory(["a"], "  ")).toEqual(["a"]);
    expect(pushHistory(["a"], " b ")).toEqual(["a", "b"]);
    let h: string[] = [];
    for (let i = 0; i < 60; i++) h = pushHistory(h, `q${i}`);
    expect(h).toHaveLength(50); expect(h[0]).toBe("q10"); expect(h[49]).toBe("q59");
  });
  it("stepHistory: ↑ älter, ↓ neuer, Anschläge", () => {
    expect(stepHistory(3, 3, -1)).toBe(2);
    expect(stepHistory(3, 0, -1)).toBe(0);
    expect(stepHistory(3, 2, 1)).toBe(3);
    expect(stepHistory(3, 3, 1)).toBe(3);
    expect(stepHistory(0, 0, -1)).toBe(0);
  });
  it("readHistory übersteht kaputte Daten", () => {
    expect(readHistory(null)).toEqual([]);
    expect(readHistory("{kaputt")).toEqual([]);
    expect(readHistory('{"a":1}')).toEqual([]);
    expect(readHistory('["a",1,"b"]')).toEqual(["a", "b"]);
  });
});

describe("linkCitations", () => {
  it("macht [n] bis zur Quellenzahl zu Verweisen, lässt Fremdes unberührt", () => {
    expect(linkCitations("WSL [1] und [2].", 2)).toBe("WSL [\\[1\\]](#src:1) und [\\[2\\]](#src:2).");
    expect(linkCitations("erfunden [9]", 2)).toBe("erfunden [9]");
    expect(linkCitations("[Link](http://x) [1](http://y) ![1](bild.png)", 3)).toBe("[Link](http://x) [1](http://y) ![1](bild.png)");
    expect(linkCitations("[1][2]", 2)).toBe("[\\[1\\]](#src:1)[\\[2\\]](#src:2)");
    expect(linkCitations("kein Beleg [1]", 0)).toBe("kein Beleg [1]");
  });
});

describe("linkCitations: Code bleibt unberührt", () => {
  const L = (n: number) => `[\\[${n}\\]](#src:${n})`;
  it("lässt Inline-Code und eingezäunte Blöcke in Ruhe, verlinkt Verweise daneben", () => {
    expect(linkCitations("Array `a[1]` und [1].", 2)).toBe(`Array \`a[1]\` und ${L(1)}.`);
    expect(linkCitations("``x[2]`` dann [2]", 2)).toBe(`\`\`x[2]\`\` dann ${L(2)}`);
    expect(linkCitations(["vorher [1]", "```js", "const x = a[1] + b[2];", "```", "nachher [2]"].join("\n"), 2)).toBe(["vorher " + L(1), "```js", "const x = a[1] + b[2];", "```", "nachher " + L(2)].join("\n"));
    expect(linkCitations("~~~\n[1]\n~~~\n[1]", 1)).toBe(`~~~\n[1]\n~~~\n${L(1)}`);
    expect(linkCitations("````\n```\n[1]\n````\n[1]", 1)).toBe(`\`\`\`\`\n\`\`\`\n[1]\n\`\`\`\`\n${L(1)}`); // kürzerer Zaun schließt den längeren nicht
  });
  it("ein einzelner offener Backtick sperrt nicht den ganzen Text", () => {
    expect(linkCitations("ein ` allein [1]", 1)).toBe(`ein \` allein ${L(1)}`);
    expect(linkCitations("`offen\n\nund [1]", 1)).toBe(`\`offen\n\nund ${L(1)}`);
  });
});

describe("Automation per > : schreibende Schritte brauchen Bestätigung", () => {
  const rd = { id: "r", name: "Nur lesen", manual: true, steps: [{ type: "ask", title: undefined }] };
  const wr = { id: "w", name: "Schreibt", manual: true, steps: [{ type: "ask" }, { type: "approve" }, { type: "task", title: "Nachfassen" }, { type: "note", path: "Briefings/x.md" }, { type: "issue", agent: "Coder", title: "Fix" }] };
  it("autoWrites listet Aufgabe, Notiz und Agent-Auftrag", () => {
    expect(autoWrites(rd)).toEqual([]);
    expect(autoWrites(wr)).toEqual(["schreibt Aufgabe „Nachfassen“", "schreibt Notiz „Briefings/x.md“", "beauftragt Agent Coder: „Fix“"]);
    expect(autoWrites({ id: "u", name: "?" })).toBeNull();
  });
  it("autoNeedsConfirm: nur rein lesende Automationen laufen ohne Bestätigung; unbekannte Schritte gelten als schreibend", () => {
    expect(autoNeedsConfirm(rd)).toBe(false);
    expect(autoNeedsConfirm(wr)).toBe(true);
    expect(autoNeedsConfirm({ id: "t", name: "T", steps: [{ type: "task", title: "x" }] })).toBe(true);
    expect(autoNeedsConfirm({ id: "u", name: "U" })).toBe(true);
  });
  it("Vorschau nennt, was geschrieben wird, und den Ton write", () => {
    const p = preview(">Schreibt", ctx({ automations: [wr, rd] }));
    expect(p.tone).toBe("write");
    expect(p.text).toContain("schreibt Aufgabe „Nachfassen“");
    expect(p.text).toContain("wirkt erst nach Bestätigung");
    expect(p.text).toContain("Freigabe-Schritt");
    const q = preview(">Nur lesen", ctx({ automations: [wr, rd] }));
    expect(q).toMatchObject({ tone: "info", text: expect.stringContaining("liest nur") });
    expect(preview(">Morgenbriefing", ctx()).text).toContain("Bestätigung nötig"); // Schritte unbekannt
  });
  it("Vorschau warnt bei ausgeschalteter Zeitplan-Automation (der Server startet sie nicht), manuelle bleiben startbar", () => {
    const off = { id: "o", name: "Nachts", enabled: false, steps: [{ type: "task", title: "x" }] };
    expect(preview(">Nachts", ctx({ automations: [off] }))).toMatchObject({ tone: "warn", text: expect.stringContaining("ausgeschaltet") });
    expect(preview(">Schreibt", ctx({ automations: [{ ...wr, enabled: false }] })).tone).toBe("write");
  });
  it("Liste kennzeichnet Bestätigung und nur Zeitplan-Automationen als „aus“", () => {
    const l = listFor(">", ctx({ automations: [wr, { ...rd, enabled: false }, { id: "z", name: "Zeit", enabled: false, steps: [] }] }), false);
    expect(l[0].hint).toContain("mit Bestätigung");
    expect(l[1].hint).not.toContain("aus");
    expect(l[1].hint).not.toContain("Bestätigung");
    expect(l[2].hint).toContain("aus");
  });
});

describe("preview mit KI-Schalter", () => {
  it("nennt ehrlich, dass Auszüge an Claude gehen", () => {
    expect(preview("Was ist offen?", ctx({ ai: true }))).toMatchObject({ tone: "warn", text: expect.stringContaining("sendet Auszüge an Claude") });
    expect(preview("Was ist offen?", ctx({ ai: false })).text).toContain("lokale Suche");
  });
});

describe("pickNote", () => {
  const hits = [{ path: "Entscheidungen/WSL.md", title: "WSL" }, { path: "Projekte/Paperclip.md", title: "Paperclip" }];
  it("exakter Pfad oder Titel vor dem ersten Treffer", () => {
    expect(pickNote("Projekte/Paperclip", hits)?.path).toBe("Projekte/Paperclip.md");
    expect(pickNote("paperclip", hits)?.path).toBe("Projekte/Paperclip.md");
    expect(pickNote("Projekte/Paperclip.md", hits)?.path).toBe("Projekte/Paperclip.md");
    expect(pickNote("irgendwas", hits)?.path).toBe("Entscheidungen/WSL.md");
    expect(pickNote("x", [])).toBeNull();
    expect(pickNote("Paperclipxmd", hits)?.path).toBe("Entscheidungen/WSL.md"); // „.“ im Suffix ist wörtlich: kein Treffer auf …Paperclip.md
  });
  it("Vorschau von #notiz ?frage nimmt dieselbe Notiz", () => {
    expect(preview("#Projekte/Paperclip ?Was?", ctx({ notes: hits })).text).toContain("Kontext Projekte/Paperclip.md");
  });
});

describe("taskHits / Aufgabentreffer in Strg+K", () => {
  const tasks = [
    { id: "t1", title: "Backup prüfen", status: "erledigt", prio: "hoch" },
    { id: "t2", title: "Rechnung für Backup-Server", status: "offen", prio: "niedrig", due: "2026-12-08" },
    { id: "t3", title: "Backup einrichten", status: "in Arbeit" },
    { id: "t4", title: "Steuer", status: "offen" },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `x${i}`, title: `Backup Nr ${i}`, status: "offen" })),
  ];
  it("ab 2 Zeichen, offen vor erledigt, Präfix zuerst, max. limit", () => {
    expect(taskHits(tasks, "b")).toEqual([]);
    expect(taskHits(tasks, "  ")).toEqual([]);
    const h = taskHits(tasks, "backup", 5);
    expect(h).toHaveLength(5);
    expect(h[0].id).toBe("t3");
    expect(h.some((t) => t.id === "t1")).toBe(false); // erledigt erst nach allen offenen
    expect(taskHits(tasks, "BACKUP", 20).at(-1)?.id).toBe("t1");
    expect(taskHits(tasks, "stEu").map((t) => t.id)).toEqual(["t4"]);
  });
  it("listFor: Zeile Aufgabe mit Hinweis, nur im erzwungenen Freitext, nicht in Präfix-Modi", () => {
    const c = ctx({ tasks });
    const s = listFor("rechnung", c, true).find((x) => x.task === "t2");
    expect(s).toMatchObject({ label: "Aufgabe: Rechnung für Backup-Server", hint: "offen · niedrig · fällig 08.12." });
    expect(listFor("steuer", c, true).find((x) => x.task === "t4")?.hint).toBe("offen · mittel · ohne Frist");
    expect(listFor("rechnung", c, false)).toEqual([]);
    expect(listFor("#rechnung", c, true).some((x) => x.task)).toBe(false);
    expect(listFor("@rechnung", c, true).some((x) => x.task)).toBe(false);
    expect(listFor("r", c, true).some((x) => x.task)).toBe(false);
    expect(listFor("wsl", ctx(), true).some((x) => x.task)).toBe(false);
  });
});
