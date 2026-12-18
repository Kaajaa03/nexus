import { describe, it, expect, beforeEach } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { safeRel, workDiff } from "./work-diff.ts";

let dir: string;
const g = (...a: string[]) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-wd-"));
});

describe("safeRel", () => {
  it("bleibt im Ordner, sonst null", () => {
    expect(safeRel(dir, "src/a.ts")).toBe("src/a.ts");
    expect(safeRel(dir, path.join(dir, "b.ts"))).toBe("b.ts");
    expect(safeRel(dir, "../x.ts")).toBeNull();
    expect(safeRel(dir, path.join(os.tmpdir(), "anders.ts"))).toBeNull();
    expect(safeRel(dir, ".")).toBeNull();
  });
});

describe("workDiff", () => {
  it("Git: geänderte Datei als Diff, neue Datei als +Zeilen, gelöschte, unveränderte; Pfade außerhalb ignoriert", () => {
    g("init"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    fs.writeFileSync(path.join(dir, "a.txt"), "eins\nzwei\n");
    fs.writeFileSync(path.join(dir, "weg.txt"), "x\n");
    fs.writeFileSync(path.join(dir, "gleich.txt"), "y\n");
    g("add", "."); g("commit", "-m", "x");
    fs.writeFileSync(path.join(dir, "a.txt"), "eins\nZWEI\n");
    fs.writeFileSync(path.join(dir, "neu.txt"), "hallo\nwelt");
    fs.unlinkSync(path.join(dir, "weg.txt"));
    const d = workDiff(dir, ["a.txt", "neu.txt", "weg.txt", "gleich.txt", "../draussen.txt", "a.txt"]);
    expect(d.git).toBe(true);
    expect(d.files.map((f) => [f.path, f.kind])).toEqual([["a.txt", "geändert"], ["neu.txt", "neu"], ["weg.txt", "gelöscht"], ["gleich.txt", "unverändert"]]);
    const a = d.files[0].lines;
    expect(a.some((l) => l.startsWith("@@"))).toBe(true);
    expect(a).toContain("-zwei"); expect(a).toContain("+ZWEI");
    expect(a.some((l) => l.startsWith("diff --git") || l.startsWith("+++"))).toBe(false);
    expect(d.files[1].lines).toEqual(["+hallo", "+welt"]);
  });
  it("lange neue Datei wird gekürzt, Geheimnisse maskiert", () => {
    g("init");
    fs.writeFileSync(path.join(dir, "lang.txt"), Array.from({ length: 450 }, (_, i) => `z${i}`).join("\n"));
    fs.writeFileSync(path.join(dir, "env.txt"), "token=ghp_" + "a".repeat(36));
    const d = workDiff(dir, ["lang.txt", "env.txt"]);
    expect(d.files[0].lines).toHaveLength(400); expect(d.files[0].truncated).toBe(true);
    expect(d.files[1].lines[0]).not.toContain("a".repeat(36));
  });
  it("ohne Git: nur Liste mit neu/gelöscht", () => {
    fs.writeFileSync(path.join(dir, "da.txt"), "1");
    const d = workDiff(dir, ["da.txt", "fehlt.txt"]);
    expect(d).toEqual({ git: false, files: [{ path: "da.txt", kind: "neu", lines: [], truncated: false }, { path: "fehlt.txt", kind: "gelöscht", lines: [], truncated: false }] });
  });
});
