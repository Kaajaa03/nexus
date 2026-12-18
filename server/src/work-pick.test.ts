import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isDirty, listFolders, pickAgent, pickFolder, resetFolderCache } from "./work-pick.ts";

describe("pickAgent", () => {
  it("wählt per Stichwort-Rolle den Agent mit passendem Namen", () => {
    expect(pickAgent("E2E Test schreiben", ["kayy-coder", "kayy-tester"], null).agent).toBe("kayy-tester");
    expect(pickAgent("Code Review machen", ["kayy-coder", "kayy-reviewer"], null).agent).toBe("kayy-reviewer");
    expect(pickAgent("Recherche zu Preisen", ["kayy-coder", "kayy-researcher"], null).why).toMatch(/Stichwort „recherch/);
  });
  it("ohne Treffer: defaultAgent, sonst Name mit coder, sonst null", () => {
    expect(pickAgent("Bug in Tabs fixen", ["kayy-coder", "kayy-tester"], null)).toMatchObject({ agent: "kayy-coder" });
    expect(pickAgent("irgendwas", ["kayy-coder", "kayy-scout"], "kayy-scout")).toEqual({ agent: "kayy-scout", why: "Standard" });
    expect(pickAgent("irgendwas", ["kayy-coder"], "gibt-es-nicht").agent).toBe("kayy-coder");
    expect(pickAgent("irgendwas", ["kayy-scout"], null).agent).toBeNull();
    expect(pickAgent("irgendwas", [], "kayy-scout").agent).toBeNull();
  });
  it("Stichwort-Rolle ohne passenden Agent fällt auf die nächste Regel/Standard zurück", () => {
    expect(pickAgent("Test und Code", ["kayy-coder"], null).agent).toBe("kayy-coder");
  });
});

describe("pickFolder", () => {
  it("trifft Wort gegen normalisierten Ordnernamen", () => {
    expect(pickFolder("Nexus Tabs", ["C:/ai/Claude", "C:/ai/nexus"], null)).toMatchObject({ cwd: "C:/ai/nexus" });
    expect(pickFolder("Lernseite Modul 6", ["C:/ai/nexus", "C:/ai/lernseite-app"], null).cwd).toBe("C:/ai/lernseite-app");
    const win = String.raw`C:\ai\nexus`;
    expect(pickFolder("Nexus", [win], null).cwd).toBe(win);
    expect(pickFolder("Nexus", [win], null).why).toMatch(/nexus/);
  });
  it("kein Treffer: lastUsed (wenn in Liste), sonst erster", () => {
    expect(pickFolder("nichts", ["C:/a/eins", "C:/a/zwei"], "C:/a/zwei").cwd).toBe("C:/a/zwei");
    expect(pickFolder("nichts", ["C:/a/eins", "C:/a/zwei"], "C:/weg").cwd).toBe("C:/a/eins");
    expect(pickFolder("nichts", [], null).cwd).toBeNull();
  });
  it("kurze Namen (<4) matchen nicht umgekehrt", () => {
    expect(pickFolder("Artikel schreiben", ["C:/x/ai", "C:/x/blog"], null).why).not.toMatch(/Ordner „ai“/);
  });
});

describe("listFolders", () => {
  let root = "", vault = "", live = "", gone = "";
  const NOW = Date.parse("2026-12-05T12:00:00Z");
  const put = (rel: string, cwd: string | null, ageDays: number, extra: string[] = []) => {
    const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, [...extra, JSON.stringify({ type: "user", cwd: cwd ?? undefined })].join("\n") + "\n");
    const t = new Date(NOW - ageDays * 86400000); fs.utimesSync(f, t, t);
  };
  beforeEach(() => {
    resetFolderCache();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "wp-")); vault = path.join(root, "vault"); live = path.join(root, "live"); gone = path.join(root, "gone");
    fs.mkdirSync(vault); fs.mkdirSync(live);
  });
  it("nur existierende Ordner plus Vault, eindeutig, Subagenten und alte ignoriert", () => {
    put("p/s1.jsonl", live, 1, [JSON.stringify({ type: "summary" })]);
    put("p/s2.jsonl", gone, 2);
    put("p/s3.jsonl", live.toUpperCase() === live ? live : live, 3);
    put("p/s1/subagents/a.jsonl", path.join(root, "sub"), 1);
    put("p/old.jsonl", path.join(root, "old"), 40);
    fs.mkdirSync(path.join(root, "sub")); fs.mkdirSync(path.join(root, "old"));
    expect(listFolders({ transcriptsDir: root, vault, now: NOW })).toEqual([live, vault]);
  });
  it("sortiert nach jüngster Nutzung", () => {
    const a = path.join(root, "a"), b = path.join(root, "b"); fs.mkdirSync(a); fs.mkdirSync(b);
    put("p/1.jsonl", a, 5); put("p/2.jsonl", b, 1);
    expect(listFolders({ transcriptsDir: root, vault, now: NOW })).toEqual([b, a, vault]);
  });
  it("fehlendes Transkript-Verzeichnis: nur Vault", () => {
    expect(listFolders({ transcriptsDir: path.join(root, "nix"), vault, now: NOW })).toEqual([vault]);
  });
});

describe("isDirty", () => {
  let dir = "";
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "wd-")); });
  it("false im Nicht-Repo", () => { expect(isDirty(dir)).toBe(false); });
  it("false sauber, true nach Änderung", () => {
    const g = (...a: string[]) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });
    g("init"); g("config", "user.email", "t@t"); g("config", "user.name", "t");
    fs.writeFileSync(path.join(dir, "a.txt"), "1"); g("add", "."); g("commit", "-m", "x");
    expect(isDirty(dir)).toBe(false);
    fs.writeFileSync(path.join(dir, "a.txt"), "2");
    expect(isDirty(dir)).toBe(true);
  });
});
