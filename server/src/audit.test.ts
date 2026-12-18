import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Audit, AUDIT_KINDS } from "./audit.ts";

let dir = "", file = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "audit-"));
  file = path.join(dir, "audit", "audit.jsonl");
});

describe("Audit", () => {
  it("hängt Einträge an und listet neueste zuerst", () => {
    const a = new Audit(file);
    a.append({ kind: "lauf", what: "Auftrag gestartet: Frage" });
    a.append({ kind: "freigabe", what: "Freigabe erteilt", target: "r-1", approved: true });
    const list = a.list();
    expect(list).toHaveLength(2);
    expect(list[0].kind).toBe("freigabe"); // neueste zuerst
    expect(list[1].kind).toBe("lauf");
    expect(list[1].t).toBeLessThanOrEqual(list[0].t);
  });

  it("deckt alle Kategorien ab — jede schreibt einen Eintrag", () => {
    const a = new Audit(file);
    for (const kind of AUDIT_KINDS) a.append({ kind, what: `Test: ${kind}`, target: `ziel-${kind}` });
    const list = a.list(100);
    expect(list.map((e) => e.kind).sort()).toEqual([...AUDIT_KINDS].sort());
  });

  it("bleibt bei Neustart erhalten: eine neue Instanz liest dieselbe Datei weiter", () => {
    const first = new Audit(file);
    first.append({ kind: "aufgabe", what: "Erster Eintrag" });
    // „Neustart": neues Objekt, gleicher Pfad
    const second = new Audit(file);
    second.append({ kind: "vault", what: "Notiz geschrieben", target: "Notizen/x.md", approved: true });
    expect(second.list().map((e) => e.what)).toEqual(["Notiz geschrieben", "Erster Eintrag"]);
    expect(second.list().map((e) => e.kind)).toEqual(["vault", "aufgabe"]);
  });

  it("überschreibt nie: bestehende Bytes bleiben unberührt", () => {
    const a = new Audit(file);
    a.append({ kind: "lauf", what: "Zeile eins" });
    const before = fs.readFileSync(file, "utf8");
    a.append({ kind: "lauf", what: "Zeile zwei" });
    const after = fs.readFileSync(file, "utf8");
    expect(after.startsWith(before)).toBe(true); // nur angehängt
    expect(after.split("\n").filter((l) => l.trim())).toHaveLength(2);
  });

  it("überspringt kaputte Zeilen (z. B. abgewürgter Schreibvorgang)", () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"t":1,"kind":"lauf","what":"ganz"}\n{"t":2,"kind":"lau\n{"t":3,"kind":"vault","what":"ganz zwei"}\n', "utf8");
    const a = new Audit(file);
    const list = a.list();
    expect(list.map((e) => e.what)).toEqual(["ganz zwei", "ganz"]);
  });

  it("hält die Felder kurz und lässt optionale Felder weg", () => {
    const a = new Audit(file);
    const e = a.append({ kind: "agent", what: "x".repeat(500), target: "y".repeat(500), detail: "z".repeat(500) });
    expect(e.what.length).toBeLessThanOrEqual(200);
    expect(e.target!.length).toBeLessThanOrEqual(300);
    expect(e.detail!.length).toBeLessThanOrEqual(200);
    const plain = a.append({ kind: "lauf", what: "ohneExtras" });
    expect("target" in plain).toBe(false);
    expect("approved" in plain).toBe(false);
    expect("detail" in plain).toBe(false);
  });

  it("nimmt approved nur als echtes Ja/Nein auf", () => {
    const a = new Audit(file);
    expect("approved" in a.append({ kind: "lauf", what: "ohne Freigabe", approved: undefined })).toBe(false);
    expect(a.append({ kind: "freigabe", what: "erteilt", approved: true }).approved).toBe(true);
    expect(a.append({ kind: "freigabe", what: "abgelehnt", approved: false }).approved).toBe(false);
  });

  it("list() mit leerem/fehlern Log gibt leere Liste", () => {
    expect(new Audit(file).list()).toEqual([]);
  });
});
