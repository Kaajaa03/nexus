import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { matchSkill, parseSkillFile, pickTaskSkill, scanSkills, SkillCatalog, skillPromptLine } from "./skills.ts";
import { buildPrompt } from "./work-runner.ts";
import { Engine } from "./runs.ts";
import { filterSkills, skillJobDraft } from "../../web/src/app/skills.ts";

const SK = [
  { name: "brain-lint", description: "Prüft das Obsidian-Brain auf kaputte Links, fehlendes Frontmatter und verwaiste Notizen." },
  { name: "brain-ingest", description: "Verarbeitet Rohmaterial aus der Inbox des Obsidian-Brains zu verlinkten Notizen." },
  { name: "pdf", description: "Use this skill whenever the user wants to read, merge, split or create PDF files." },
  { name: "docx", description: "Create, read and edit Word documents (.docx)." },
];

describe("matchSkill", () => {
  it("matches by name with high weight and explains why", () => {
    const m = matchSkill("Brain-Lint ausführen", "", SK);
    expect(m?.name).toBe("brain-lint");
    expect(m?.why).toMatch(/Name/);
  });
  it("matches name words plus description words (de)", () => {
    expect(matchSkill("Vault auf kaputte Links prüfen: Lint", "", SK)?.name).toBe("brain-lint");
    expect(matchSkill("Inbox verarbeiten", "neue Rohmaterial Notizen", SK)?.name).toBe("brain-ingest");
  });
  it("matches english names and descriptions", () => {
    expect(matchSkill("Merge two PDF files", "", SK)?.name).toBe("pdf");
    expect(matchSkill("Edit the Word document docx", "", SK)?.name).toBe("docx");
  });
  it("returns null for unrelated or stopword-only text", () => {
    expect(matchSkill("Kaffee kaufen", "für das Büro", SK)).toBeNull();
    expect(matchSkill("Die neue Aufgabe bitte", "", SK)).toBeNull();
    expect(matchSkill("Bugfix im Login", "Fehler reproduzieren", SK)).toBeNull();
    expect(matchSkill("", "", SK)).toBeNull();
    expect(matchSkill("Brain-Lint", "", [])).toBeNull();
  });
  it("a single weak word is not enough", () => {
    expect(matchSkill("Notizen", "", SK)).toBeNull();
  });
});

describe("skill catalog", () => {
  it("parses frontmatter (plain, quoted, block scalar) and ignores files without it", () => {
    expect(parseSkillFile("---\nname: a\ndescription: Hallo Welt\n---\nBody")).toEqual({ name: "a", description: "Hallo Welt" });
    expect(parseSkillFile('---\r\nname: "b"\r\ndescription: \'x: y\'\r\n---\r\n')).toEqual({ name: "b", description: "x: y" });
    expect(parseSkillFile("---\nname: c\ndescription: |\n  Zeile eins\n  Zeile zwei\nother: 1\n---\n")).toEqual({ name: "c", description: "Zeile eins Zeile zwei" });
    expect(parseSkillFile("# kein Frontmatter")).toEqual({});
  });
  it("scans several dirs, dedupes by name, caps description, counts usage", () => {
    const d1 = fs.mkdtempSync(path.join(os.tmpdir(), "nx-sk1-")); const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "nx-sk2-"));
    for (const [d, dir, body] of [[d1, "one", `---\nname: alpha\ndescription: ${"x".repeat(900)}\n---\n`], [d1, "leer", "x"], [d2, "alpha-dup", "---\nname: alpha\ndescription: zweite\n---\n"], [d2, "ohne-name", "---\ndescription: nur Beschreibung\n---\n"]] as const) {
      fs.mkdirSync(path.join(d, dir), { recursive: true });
      if (dir !== "leer") fs.writeFileSync(path.join(d, dir, "SKILL.md"), body);
    }
    const list = scanSkills([d1, d2, path.join(d1, "gibt-es-nicht")], { alpha: 3 });
    expect(list.map((s) => s.name)).toEqual(["alpha", "ohne-name"]);
    expect(list[0].description).toHaveLength(400);
    expect(list[0].usedCount30d).toBe(3);
    expect(list[1].dir).toBe("ohne-name");
    const cat = new SkillCatalog(() => [d1]);
    expect(cat.list()).toBe(cat.list()); // 60 s Cache
  });
});

describe("skill im Auftrag", () => {
  it("prepends the skill line only when a skill is set", () => {
    const withSkill = buildPrompt({ title: "Vault prüfen", skill: "brain-lint" }, "C:/x");
    expect(withSkill.split("\n")[0]).toBe("Nutze dafür den Skill „brain-lint“ (Skill-Tool).");
    expect(buildPrompt({ title: "Vault prüfen" }, "C:/x").startsWith("Aufgabe aus NEXUS:")).toBe(true);
    expect(buildPrompt({ title: "t", skill: null }, "C:/x")).not.toMatch(/Skill/);
    expect(buildPrompt({ title: "t", skill: 'x"; rm' }, "C:/x")).not.toMatch(/Skill/);
    expect(skillPromptLine("")).toBe("");
  });
  it("pickTaskSkill: explicit wins, empty string means none, bad names are rejected, else auto", () => {
    expect(pickTaskSkill("pdf", "egal", "", SK as never)).toEqual({ name: "pdf", why: "Manuell gewählt" });
    expect(pickTaskSkill("", "Brain-Lint ausführen", "", SK as never)).toBeUndefined();
    expect(pickTaskSkill("a b", "x", "", SK as never)).toBeNull();
    expect(pickTaskSkill(undefined, "Brain-Lint ausführen", "", SK as never)?.name).toBe("brain-lint");
  });
  it("Engine stores the skill, PATCH changes it and '' clears it", () => {
    const e = new Engine({} as never, fs.mkdtempSync(path.join(os.tmpdir(), "nx-sk3-")));
    const t = e.addTask("Vault prüfen", "", "", { name: "brain-lint", why: "Name: lint" }) as { id: string; skill?: string };
    expect(t.skill).toBe("brain-lint");
    expect(e.patchTask(t.id, { skill: "pdf" })).toMatchObject({ skill: "pdf", skillWhy: "Manuell gewählt" });
    expect(typeof e.patchTask(t.id, { skill: "a b" })).toBe("string");
    expect(e.patchTask(t.id, { skill: "" })).toMatchObject({ skill: null });
    expect(e.addTask("Ohne Skill")).not.toHaveProperty("skill");
  });
});

describe("Web: Skill-Katalog und Hintergrund-Job", () => {
  it("filters by name and description", () => {
    const l = SK.map((s) => ({ ...s, dir: s.name, usedCount30d: 0 }));
    expect(filterSkills(l, "lint").map((s) => s.name)).toEqual(["brain-lint"]);
    expect(filterSkills(l, "WORD").map((s) => s.name)).toEqual(["docx"]);
    expect(filterSkills(l, "  ")).toHaveLength(4);
  });
  it("job draft: daily 08:00, off, Freigabe before the work step", () => {
    const d = skillJobDraft("brain-lint");
    expect(d.enabled).toBe(false);
    expect(d.trigger).toEqual({ type: "daily", at: "08:00" });
    expect(d.steps.map((s) => s.type)).toEqual(["approve", "work"]);
    expect(d.steps[1].description).toBe("Nutze den Skill „brain-lint“.");
  });
});
