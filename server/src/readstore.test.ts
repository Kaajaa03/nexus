import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readStore } from "./store.ts";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "nexus-store-"));

describe("readStore", () => {
  it("liefert null, wenn die Datei fehlt (frischer Start)", () => {
    expect(readStore(path.join(tmp(), "runs.json"))).toBeNull();
  });
  it("liest gültiges JSON", () => {
    const f = path.join(tmp(), "runs.json");
    fs.writeFileSync(f, JSON.stringify([{ id: "a" }]));
    expect(readStore<{ id: string }[]>(f)).toEqual([{ id: "a" }]);
  });
  it("legt eine unlesbare Datei als Kopie beiseite, statt sie zu verlieren", () => {
    const d = tmp(); const f = path.join(d, "runs.json");
    fs.writeFileSync(f, "{kaputt");
    expect(readStore(f, 1)).toBeNull();
    const copies = fs.readdirSync(d).filter((n) => n.startsWith("runs.json.defekt-"));
    expect(copies).toHaveLength(1);
    expect(fs.readFileSync(path.join(d, copies[0]), "utf8")).toBe("{kaputt");
  });
});
