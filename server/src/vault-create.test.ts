import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Vault } from "./vault.ts";

let dir: string; let v: Vault;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-vc-")); fs.writeFileSync(path.join(dir, "Alt.md"), "# Alt"); v = new Vault(dir); v.scan(); });

describe("Vault.createNote", () => {
  it("creates a new note including folders and indexes it", () => {
    const r = v.createNote("Briefings/2026-11-26 Briefing.md", "# Briefing\n\nInhalt");
    expect(r).toEqual({ ok: true });
    expect(fs.readFileSync(path.join(dir, "Briefings", "2026-11-26 Briefing.md"), "utf8")).toContain("Inhalt");
    expect(v.notes.has("Briefings/2026-11-26 Briefing.md")).toBe(true);
  });
  it("never overwrites an existing note", () => {
    const r = v.createNote("Alt.md", "# Neu");
    expect(r.ok).toBe(false);
    expect(fs.readFileSync(path.join(dir, "Alt.md"), "utf8")).toBe("# Alt");
  });
  it("rejects non-markdown targets and path traversal", () => {
    expect(v.createNote("x.txt", "a").ok).toBe(false);
    expect(v.createNote("../Außerhalb.md", "a").ok).toBe(false);
  });
});
