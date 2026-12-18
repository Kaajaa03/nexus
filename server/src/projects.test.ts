import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { listProjects, matchProject, setProjectSource, type ProjectInfo } from "./projects.ts";
import { registerProjects } from "./project-routes.ts";
import { registerTaskCreate } from "./work-routes.ts";
import { Engine } from "./runs.ts";

let vault: string;
const note = (n: string, body: string) => fs.writeFileSync(path.join(vault, "Maschine", "Projekte", n), body);
beforeEach(() => { vault = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-proj-")); fs.mkdirSync(path.join(vault, "Maschine", "Projekte"), { recursive: true }); });
afterEach(() => setProjectSource(null));

describe("listProjects", () => {
  it("liest Name, Status und Stichwörter aus Name, tags und aliases", () => {
    note("Shortfactory.md", "---\ntype: projekt\nstatus: aktiv\ntags: [shorts, projekt]\naliases: [SF, Shorts-Fabrik]\n---\n# x");
    note("Ohne Frontmatter.md", "# nix");
    note("README.txt", "kein md");
    const l = listProjects(vault);
    expect(l.map((p) => p.name)).toEqual(["Ohne Frontmatter", "Shortfactory"]);
    const s = l.find((p) => p.name === "Shortfactory")!;
    expect(s.status).toBe("aktiv");
    expect(s.keywords).toEqual(expect.arrayContaining(["shortfactory", "shorts", "shorts-fabrik"]));
    expect(s.keywords).not.toContain("projekt");
    expect(s.keywords).not.toContain("sf"); // Aliase unter 3 Zeichen träfen zu viele Aufgaben
    expect(s.path).toBe("Maschine/Projekte/Shortfactory.md");
  });
  it("leer ohne Ordner und erkennt Änderungen (mtime)", () => {
    expect(listProjects(path.join(vault, "gibtsnicht"))).toEqual([]);
    note("A.md", "---\nstatus: aktiv\n---\n");
    expect(listProjects(vault)[0].status).toBe("aktiv");
    note("A.md", "---\nstatus: fertig\n---\nlängerer Text");
    expect(listProjects(vault)[0].status).toBe("fertig");
  });
  it("überspringt Symlinks aus dem Vault heraus", () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-out-"));
    fs.writeFileSync(path.join(out, "Geheim.md"), "x");
    try { fs.symlinkSync(path.join(out, "Geheim.md"), path.join(vault, "Maschine", "Projekte", "Geheim.md")); } catch { return; }
    expect(listProjects(vault).map((p) => p.name)).not.toContain("Geheim");
  });
});

const P = (name: string, keywords: string[], status?: string): ProjectInfo => ({ name, path: `Maschine/Projekte/${name}.md`, keywords, ...(status ? { status } : {}) });
describe("matchProject", () => {
  it("nutzt Wortgrenzen", () => {
    expect(matchProject("Nexus2 aufräumen", [P("nexus", ["nexus"])])).toBeNull();
    expect(matchProject("Nexus aufräumen", [P("nexus", ["nexus"])])?.name).toBe("nexus");
  });
  it("längstes Stichwort gewinnt", () => {
    const l = [P("A", ["shorts"]), P("B", ["shorts factory"])];
    expect(matchProject("Shorts factory Intro", l)?.name).toBe("B");
  });
  it("bevorzugt Projekte mit Status ≠ fertig", () => {
    const l = [P("Alt", ["backup test"], "fertig"), P("Neu", ["backup"], "aktiv")];
    expect(matchProject("backup test laufen lassen", l)?.name).toBe("Neu");
    expect(matchProject("backup test", [P("Alt", ["backup"], "fertig")])?.name).toBe("Alt");
  });
  it("kein Treffer → null, why nennt Stichwort", () => {
    expect(matchProject("etwas anderes", [P("A", ["abc"])])).toBeNull();
    expect(matchProject("ABC prüfen", [P("A", ["abc"])])?.why).toContain("abc");
  });
});

describe("Routen", () => {
  it("GET /api/projects und Auto-Projekt beim Anlegen", async () => {
    note("Shortfactory.md", "---\nstatus: aktiv\n---\n");
    const app = new Hono();
    registerProjects(app, { vaultDir: vault });
    const engine = new Engine({} as never, fs.mkdtempSync(path.join(os.tmpdir(), "nexus-pt-")));
    registerTaskCreate(app, { engine, audit: () => {}, dispatch: async () => ({ ok: true }) });
    const j = (await (await app.request("/api/projects")).json()) as { items: ProjectInfo[] };
    expect(j.items.map((p) => p.name)).toEqual(["Shortfactory"]);
    const post = (b: object) => app.request("/api/tasks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dispatch: false, ...b }) });
    const a = (await (await post({ title: "Shortfactory Intro schneiden" })).json()) as { project?: string; projectWhy?: string };
    expect(a.project).toBe("Shortfactory");
    expect(a.projectWhy).toContain("shortfactory");
    expect(((await (await post({ title: "Shortfactory Intro", project: "Manuell" })).json()) as { project?: string }).project).toBe("Manuell");
    expect(((await (await post({ title: "Shortfactory Intro", project: null })).json()) as { project?: string }).project).toBeUndefined();
    expect((await post({ title: "Irgendwas tun", project: "x".repeat(101) })).status).toBe(400);
  });
});
