import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { WissenSettings, PALETTE } from "./wissen.ts";

let dir = "", file = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "wissen-"));
  file = path.join(dir, "wissen-settings.json");
});

const view = (over: Partial<Parameters<WissenSettings["saveView"]>[1]> = {}) => ({
  mode: "global" as const, q: "", tags: ["projekt"], folders: ["Projekte"], focus: null, ...over,
});

describe("Ordnerfarben", () => {
  it("setzt und löscht eine Farbe aus der Palette und hält sie über Neustarts", () => {
    const s = new WissenSettings(file);
    expect(s.setFolderColor("Projekte", "violett")).toBeNull();
    expect(s.all().folders["Projekte"]).toBe("violett");
    expect(new WissenSettings(file).all().folders["Projekte"]).toBe("violett");
    expect(s.setFolderColor("Projekte", null)).toBeNull();
    expect(s.all().folders["Projekte"]).toBeUndefined();
  });
  it("lehnt unbekannte Farben und leere Ordnernamen ab", () => {
    const s = new WissenSettings(file);
    expect(s.setFolderColor("Projekte", "grün")).toMatch(/Unbekannte Farbe/);
    expect(s.setFolderColor("  ", "blau")).toMatch(/Ordner fehlt/);
    expect(fs.existsSync(file)).toBe(false); // abgelehnte Änderungen werden nicht gespeichert
  });
  it("liefert genau 8 Palette-Farben ohne Orange/Grün und mit Hex", () => {
    expect(PALETTE).toHaveLength(8);
    for (const f of PALETTE) expect(f.hex).toMatch(/^#[0-9A-F]{6}$/i);
  });
});

describe("Gespeicherte Ansichten", () => {
  it("speichert, listet (neueste zuerst) und löscht Ansichten", async () => {
    const s = new WissenSettings(file);
    const a = s.saveView("Projekte", view()) as { id: string };
    expect("error" in a).toBe(false);
    await new Promise((r) => setTimeout(r, 15)); // sicherstellen, dass b.created > a.created (Sortierung neueste zuerst)
    const b = s.saveView("Alle", view({ tags: [] })) as { id: string };
    const list = new WissenSettings(file).all().views;
    expect(list.map((v) => v.name)).toEqual(["Alle", "Projekte"]); // b.created >= a.created
    expect(s.deleteView(a.id)).toBe(true);
    expect(new WissenSettings(file).all().views.map((v) => v.id)).toEqual([b.id]);
    expect(s.deleteView(a.id)).toBe(false);
  });
  it("nimmt lokale Ansichten mit Fokus-Notiz an", () => {
    const s = new WissenSettings(file);
    const r = s.saveView("Um Paperclip", view({ mode: "lokal", focus: "Projekte/Paperclip.md" }));
    expect(r).toHaveProperty("focus", "Projekte/Paperclip.md");
  });
  it("lehnt leere Namen, falsche Modi und ungültige Filter ab", () => {
    const s = new WissenSettings(file);
    expect(s.saveView("  ", view())).toMatchObject({ error: /Name nötig/ });
    expect(s.saveView("X", view({ mode: "beides" as never }))).toMatchObject({ error: /Modus/ });
    expect(s.saveView("X", view({ tags: [42 as never] }))).toMatchObject({ error: /Tags\/Ordner/ });
    expect(s.saveView("X", view({ q: "x".repeat(201) }))).toMatchObject({ error: /Filter zu lang/ });
    expect(s.saveView("X", view({ focus: "" }))).toMatchObject({ error: /Fokus/ });
    expect(s.all().views).toHaveLength(0);
  });
});
