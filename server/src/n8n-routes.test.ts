import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { registerN8n } from "./n8n-routes.ts";

let dir = "", app: Hono, added: unknown[][] = [], audits: unknown[][] = [], clock = 0;
const ov = { url: "u", configured: true, reachable: true, workflows: [], executions: [] };

const req = (url: string, o: { token?: string; body?: unknown; method?: string } = {}) =>
  app.request(url, { method: o.method ?? "POST", headers: { "content-type": "application/json", ...(o.token ? { authorization: `Bearer ${o.token}` } : {}) }, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
const token = () => fs.readFileSync(path.join(dir, "n8n-token"), "utf8");

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-n8n-"));
  added = []; audits = []; clock = 1000;
  app = new Hono();
  registerN8n(app, {
    dataDir: dir, port: 8800, now: () => clock,
    engine: { addTask: (...a: unknown[]) => { added.push(a); return { id: "t1", title: a[0] as string }; } } as never,
    n8n: { overview: async () => ov },
    ask: async (q) => ({ markdown: `Antwort auf ${q}`, sources: ["Notiz.md"] }),
    audit: (...a) => audits.push(a),
  });
});

describe("n8n Eingang", () => {
  it("Übersicht", async () => {
    expect(await (await req("/api/n8n/overview", { method: "GET" })).json()).toEqual(ov);
  });
  it("hook: Basis und Hinweis, Token wird angelegt, nie im Klartext", async () => {
    const r = await (await req("/api/n8n/hook", { method: "GET" })).json();
    expect(r.base).toBe("http://127.0.0.1:8800/api/hooks/n8n");
    expect(r.tokenHint).toBe(`…${token().slice(-4)}`);
    expect(JSON.stringify(r)).not.toContain(token());
    expect(token()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it("401 ohne und mit falschem Token", async () => {
    await req("/api/n8n/hook", { method: "GET" });
    for (const t of [undefined, "falsch"]) {
      expect((await req("/api/hooks/n8n/task", { token: t, body: { title: "Test Aufgabe" } })).status).toBe(401);
      expect((await req("/api/hooks/n8n/ask", { token: t, body: { question: "Was ist offen?" } })).status).toBe(401);
    }
    expect(added).toEqual([]);
  });
  it("Aufgabe wird ohne Start angelegt und auditiert", async () => {
    await req("/api/n8n/hook", { method: "GET" });
    const r = await req("/api/hooks/n8n/task", { token: token(), body: { title: "  Rechnung prüfen ", description: "Details" } });
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ id: "t1", title: "Rechnung prüfen", hinweis: "Liegt in Arbeit unter Offen; starten tut Nutzer." });
    expect(added).toEqual([["Rechnung prüfen", "n8n", "Details"]]);
    expect(audits).toEqual([["automation", "n8n: Aufgabe angelegt: Rechnung prüfen", "t1"]]);
  });
  it("Validierung Titel/Frage", async () => {
    await req("/api/n8n/hook", { method: "GET" });
    expect((await req("/api/hooks/n8n/task", { token: token(), body: { title: "ab" } })).status).toBe(400);
    expect((await req("/api/hooks/n8n/task", { token: token(), body: { title: "x".repeat(201) } })).status).toBe(400);
    expect((await req("/api/hooks/n8n/ask", { token: token(), body: { question: "?" } })).status).toBe(400);
  });
  it("ask liefert Antwort und Quellen", async () => {
    await req("/api/n8n/hook", { method: "GET" });
    const r = await (await req("/api/hooks/n8n/ask", { token: token(), body: { question: "Was ist offen?" } })).json();
    expect(r).toEqual({ answer: "Antwort auf Was ist offen?", sources: ["Notiz.md"] });
  });
  it("rotate ersetzt das Token (altes ungültig) und auditiert", async () => {
    await req("/api/n8n/hook", { method: "GET" });
    const old = token();
    const { token: neu } = await (await req("/api/n8n/hook/rotate")).json();
    expect(neu).not.toBe(old);
    expect(neu).toBe(token());
    expect(audits).toEqual([["automation", "n8n: Token neu erzeugt"]]);
    expect((await req("/api/hooks/n8n/task", { token: old, body: { title: "Test Aufgabe" } })).status).toBe(401);
    expect((await req("/api/hooks/n8n/task", { token: neu, body: { title: "Test Aufgabe" } })).status).toBe(201);
  });
  it("Rate-Limit 30/min je Route, danach wieder frei", async () => {
    await req("/api/n8n/hook", { method: "GET" });
    const t = token();
    for (let i = 0; i < 30; i++) expect((await req("/api/hooks/n8n/task", { token: t, body: { title: "Test Aufgabe" } })).status).toBe(201);
    expect((await req("/api/hooks/n8n/task", { token: t, body: { title: "Test Aufgabe" } })).status).toBe(429);
    expect((await req("/api/hooks/n8n/ask", { token: t, body: { question: "Was ist offen?" } })).status).toBe(200);
    clock += 61_000;
    expect((await req("/api/hooks/n8n/task", { token: t, body: { title: "Test Aufgabe" } })).status).toBe(201);
  });
});
