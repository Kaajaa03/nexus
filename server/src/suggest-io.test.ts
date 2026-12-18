import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readVaultTodosInput } from "./suggest-io.ts";

describe("readVaultTodosInput", () => {
  it("liest Notizen im Vault, nicht außerhalb (../ und Symlink)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-sio-"));
    const vault = path.join(dir, "vault"); fs.mkdirSync(vault);
    fs.writeFileSync(path.join(vault, "a.md"), "- [ ] Aufgabe");
    fs.writeFileSync(path.join(dir, "geheim.md"), "geheim");
    const files = ["a.md", "../geheim.md"];
    let linked = false;
    try { fs.symlinkSync(path.join(dir, "geheim.md"), path.join(vault, "link.md"), "file"); files.push("link.md"); linked = true; } catch { /* Symlinks nicht erstellbar: überspringen */ }
    const r = readVaultTodosInput(vault, files);
    expect(r.map((x) => x.path)).toEqual(["a.md"]);
    if (!linked) console.warn("Symlink-Teil übersprungen");
  });
});
