import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CoachDrafts, skillName, insideDir, type DraftTip } from "./coach-drafts.ts";

const DRAFT = `---\nname: brain-checkpoint\ndescription: Aktualisiert den Brain-Checkpoint (Entwurf)\n---\n\n# SKILL: brain-checkpoint\n\n1. Checkpoint lesen.\n`;

let dir = "", skills = "", data = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "coach-drafts-"));
  skills = path.join(dir, "skills");
  data = path.join(dir, "data");
  fs.mkdirSync(skills, { recursive: true });
});

const store = () => new CoachDrafts({ dataFile: path.join(data, "coach-drafts.json"), backupDir: path.join(data, "backups", "coach") });
type Draft = NonNullable<Exclude<ReturnType<CoachDrafts["create"]>, { error: string }>>;
const tip = (over: Partial<DraftTip> = {}): DraftTip => ({ id: "repeat-prompts", title: "Wiederkehrende Prompts als Skill ablegen", draft: DRAFT, ...over });

describe("skillName", () => {
  it("takes the name from the draft frontmatter", () => {
    expect(skillName(DRAFT, "egal")).toBe("brain-checkpoint");
  });
  it("falls back to a slug from the tip title and is filesystem-safe", () => {
    expect(skillName("kein frontmatter", "Wiederkehrende Prompts, als Skill!")).toBe("wiederkehrende-prompts-als-skill");
    expect(skillName("kein frontmatter", "Über Änderungen")).toBe("ueber-aenderungen");
    expect(skillName("kein frontmatter", "###")).toBe("coach-entwurf");
  });
});

describe("insideDir", () => {
  it("rejects escaping paths", () => {
    expect(insideDir("/base", "/base/a/SKILL.md")).toBe(true);
    expect(insideDir("/base", "/base2/x.md")).toBe(false);
    expect(insideDir("/base", "/base/../x.md")).toBe(false);
  });
});

describe("CoachDrafts", () => {
  it("keeps the draft waiting without auto mode and writes it after approval", () => {
    const s = store();
    const d = s.create(tip(), skills, false) as Draft;
    expect(d.status).toBe("wartet");
    expect(fs.existsSync(d.absPath)).toBe(false);
    const r = s.decide(d.id, true)!;
    expect(r.status).toBe("abgelegt");
    expect(fs.readFileSync(d.absPath, "utf8")).toBe(DRAFT);
    expect(r.result).toContain("Angelegt");
  });

  it("rejecting leaves the target untouched", () => {
    const s = store();
    const d = s.create(tip(), skills, false) as Draft;
    expect(s.decide(d.id, false)!.status).toBe("abgelehnt");
    expect(fs.existsSync(d.absPath)).toBe(false);
  });

  it("auto mode creates a new file immediately, never overwrites an existing one", () => {
    const s = store();
    const d = s.create(tip(), skills, true) as Draft;
    expect(d.status).toBe("abgelegt");
    expect(fs.readFileSync(d.absPath, "utf8")).toBe(DRAFT);

    fs.writeFileSync(d.absPath, "hand geändert");
    const d2 = s.create(tip(), skills, true) as Draft;
    expect(d2.status).toBe("wartet");
    expect(fs.readFileSync(d.absPath, "utf8")).toBe("hand geändert");
  });

  it("detects a conflict when the target changed after draft creation", () => {
    const s = store();
    const d = s.create(tip(), skills, false) as Draft;
    fs.mkdirSync(path.dirname(d.absPath), { recursive: true });
    fs.writeFileSync(d.absPath, "hand geändert");
    expect(s.decide(d.id, true)!.status).toBe("konflikt");
    expect(fs.readFileSync(d.absPath, "utf8")).toBe("hand geändert");
  });

  it("backs up and overwrites when the target is unchanged since draft creation", () => {
    const s = store();
    fs.mkdirSync(path.join(skills, "brain-checkpoint"), { recursive: true });
    fs.writeFileSync(path.join(skills, "brain-checkpoint", "SKILL.md"), "alt");
    const d = s.create(tip(), skills, false) as Draft;
    const r = s.decide(d.id, true)!;
    expect(r.status).toBe("abgelegt");
    expect(fs.readFileSync(d.absPath, "utf8")).toBe(DRAFT);
    expect(r.result).toContain("Backup");
    const backups = fs.readdirSync(path.join(data, "backups", "coach"));
    expect(backups).toHaveLength(1);
    expect(fs.readFileSync(path.join(path.join(data, "backups", "coach"), backups[0]), "utf8")).toBe("alt");
  });

  it("refuses to touch anything outside skillsDir and persists drafts across restarts", () => {
    const s = store();
    const d = s.create(tip(), skills, false) as Draft;
    expect(insideDir(skills, d.absPath)).toBe(true);
    const s2 = store();
    expect(s2.list()).toHaveLength(1);
    expect(s2.list()[0].name).toBe("brain-checkpoint");
    expect(s2.decide("unbekannte-id", true)).toBeNull();
  });

  it("returns an error for a tip without draft", () => {
    expect(store().create(tip({ draft: undefined }), skills, false)).toEqual({ error: "Dieser Tipp hat keinen Entwurf." });
    expect(store().create(tip({ draft: "   " }), skills, false)).toEqual({ error: "Dieser Tipp hat keinen Entwurf." });
  });
});
