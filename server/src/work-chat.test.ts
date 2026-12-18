import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WorkChat } from "./work-chat.ts";

let dir = "";
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-wc-")); });

describe("WorkChat", () => {
  it("hängt an, liest ab n, zählt hoch (auch nach Neustart)", () => {
    const c = new WorkChat(dir);
    expect(c.append("t-1", { role: "user", text: "hallo" })!.n).toBe(1);
    c.append("t-1", { role: "tool", text: "", tool: "Read", target: "a.ts" });
    expect(c.read("t-1")).toMatchObject({ next: 2 });
    expect(c.read("t-1", 1).items.map((e) => e.tool)).toEqual(["Read"]);
    expect(c.read("t-1", 2)).toEqual({ items: [], next: 2 });
    expect(new WorkChat(dir).append("t-1", { role: "agent", text: "x" })!.n).toBe(3);
    expect(c.read("nix")).toEqual({ items: [], next: 0 });
  });
  it("maskiert Geheimnisse, kürzt Text, lehnt ungültige IDs ab", () => {
    const c = new WorkChat(dir);
    const e = c.append("a", { role: "agent", text: "token=geheim123456789 " + "x".repeat(5000) })!;
    expect(e.text).not.toContain("geheim123456789"); expect(e.text.length).toBeLessThanOrEqual(4000);
    expect(c.append("../evil", { role: "user", text: "x" })).toBeNull();
    expect(c.read("../evil").items).toEqual([]);
    expect(fs.readdirSync(dir)).toEqual(["a.jsonl"]);
  });
  it("kappt auf die neuesten Zeilen, n bleibt monoton", () => {
    const c = new WorkChat(dir, 5);
    for (let i = 1; i <= 8; i++) c.append("a", { role: "system", text: `z${i}` });
    const r = c.read("a");
    expect(r.items.map((e) => e.text)).toEqual(["z4", "z5", "z6", "z7", "z8"]);
    expect(c.append("a", { role: "system", text: "z9" })!.n).toBe(9);
  });
  it("remove löscht die Datei", () => {
    const c = new WorkChat(dir);
    c.append("a", { role: "user", text: "x" }); c.remove("a");
    expect(fs.existsSync(path.join(dir, "a.jsonl"))).toBe(false);
    expect(c.append("a", { role: "user", text: "y" })!.n).toBe(1);
  });
  it("überspringt kaputte Zeilen", () => {
    fs.writeFileSync(path.join(dir, "a.jsonl"), 'kaputt\n{"n":4,"ts":1,"role":"user","text":"ok"}\n');
    const c = new WorkChat(dir);
    expect(c.read("a").items).toHaveLength(1);
    expect(c.append("a", { role: "agent", text: "x" })!.n).toBe(5);
  });
});
