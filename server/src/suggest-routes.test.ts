import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { Engine } from "./runs.ts";
import { registerSuggestions } from "./suggest-routes.ts";

let dir = "", engine: Engine, app: Hono;
const mk = (extra: Partial<Parameters<typeof registerSuggestions>[1]> = {}) => {
  app = new Hono();
  registerSuggestions(app, { engine, dataDir: path.join(dir, "data"), vaultDir: path.join(dir, "vault"), files: () => ["Home.md"], coach: () => [], runs: () => [], ...extra });
};
const j = (method: string, url: string) => app.request(url, { method });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-sg-"));
  fs.mkdirSync(path.join(dir, "vault"));
  fs.writeFileSync(path.join(dir, "vault", "Home.md"), "# Home\n\n- [ ] E2E Vorschlag prüfen\n");
  engine = new Engine({} as never, path.join(dir, "runs"));
  mk();
});

describe("Vorschläge", () => {
  it("liefert Vorschläge aus dem Vault, Coach und fehlgeschlagenen Läufen", async () => {
    mk({
      coach: () => [{ id: "opus-share", title: "Opus gezielt nutzen", why: "teuer", action: "Sonnet als Standard setzen", severity: "hoch" }],
      runs: () => [{ id: "r1", kind: "Lauf", what: "Nachtsync", t: Date.now() - 1000, status: "failed" }],
    });
    const r = await (await j("GET", "/api/tasks/suggestions")).json();
    expect(r.items.map((x: { source: string }) => x.source).sort()).toEqual(["coach", "vault", "verlauf"]);
    expect(r.items.find((x: { source: string }) => x.source === "vault")).toMatchObject({ title: "E2E Vorschlag prüfen", ref: "Home.md" });
  });

  it("Coach ohne Report: leer, kein Fehler", async () => {
    const r = await (await j("GET", "/api/tasks/suggestions")).json();
    expect(r.items).toHaveLength(1);
  });

  it("accept legt eine Aufgabe an, startet nicht, Vorschlag verschwindet", async () => {
    const [s] = (await (await j("GET", "/api/tasks/suggestions")).json()).items;
    const res = await j("POST", `/api/tasks/suggestions/${s.key}/accept`);
    expect(res.status).toBe(201);
    const t = await res.json();
    expect(t).toMatchObject({ title: "E2E Vorschlag prüfen", status: "offen", origin: { source: "vorschlag" } });
    expect(t.description).toContain("Home.md");
    expect(t.work).toBeUndefined();
    expect(engine.tasks).toHaveLength(1);
    expect((await (await j("GET", "/api/tasks/suggestions")).json()).items).toHaveLength(0);
    expect((await j("POST", `/api/tasks/suggestions/${s.key}/accept`)).status).toBe(404);
  });

  it("dismiss persistiert und filtert, auch nach Neustart", async () => {
    const [s] = (await (await j("GET", "/api/tasks/suggestions")).json()).items;
    expect((await j("POST", `/api/tasks/suggestions/${s.key}/dismiss`)).status).toBe(200);
    expect((await (await j("GET", "/api/tasks/suggestions")).json()).items).toHaveLength(0);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "data", "suggest-dismissed.json"), "utf8"))).toEqual([s.key]);
    mk();
    expect((await (await j("GET", "/api/tasks/suggestions")).json()).items).toHaveLength(0);
  });

  it("ungültiger Key", async () => {
    expect((await j("POST", "/api/tasks/suggestions/xyz/dismiss")).status).toBe(400);
    expect((await j("POST", "/api/tasks/suggestions/xyz/accept")).status).toBe(404);
  });

  it("verwirft ältere Keys über 500", async () => {
    for (let i = 0; i < 502; i++) await j("POST", `/api/tasks/suggestions/${i.toString(16).padStart(16, "0")}/dismiss`);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, "data", "suggest-dismissed.json"), "utf8"));
    expect(saved).toHaveLength(500);
  });
});
