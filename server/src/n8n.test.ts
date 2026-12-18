import { describe, it, expect } from "vitest";
import { N8n, execStatus } from "./n8n.ts";

const json = (o: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(o), { status: 200, ...init });
const KEY = "geheim-key-123";

describe("N8n.overview", () => {
  it("ohne Key: healthz erreichbar, Hinweis, keine Workflows", async () => {
    const calls: string[] = [];
    const n = new N8n({ url: "http://127.0.0.1:5678", apiKey: null, fetchFn: (async (u: string) => { calls.push(u); return json({ status: "ok" }); }) as never });
    const o = await n.overview();
    expect(o).toMatchObject({ configured: false, reachable: true, error: "API-Key fehlt (N8N_API_KEY)", workflows: [], executions: [] });
    expect(calls).toEqual(["http://127.0.0.1:5678/healthz"]);
  });
  it("ohne Key und nicht erreichbar", async () => {
    const n = new N8n({ url: "http://127.0.0.1:5678", apiKey: null, fetchFn: (async () => { throw new Error("ECONNREFUSED"); }) as never });
    expect(await n.overview()).toMatchObject({ configured: false, reachable: false });
  });
  it("mit Key aber unerreichbar", async () => {
    const n = new N8n({ url: "http://127.0.0.1:5678", apiKey: KEY, fetchFn: (async () => { throw new Error(`boom ${KEY}`); }) as never });
    const o = await n.overview();
    expect(o).toMatchObject({ configured: true, reachable: false, error: "n8n nicht erreichbar" });
    expect(JSON.stringify(o)).not.toContain(KEY);
  });
  it("Mapping, Statusableitung, Key nur im Header", async () => {
    const seen: { u: string; key: string | null }[] = [];
    const fetchFn = (async (u: string, init: RequestInit) => {
      seen.push({ u, key: new Headers(init.headers).get("x-n8n-api-key") });
      if (u.includes("/workflows")) return json({ data: [{ id: "1", name: "Mail", active: true, updatedAt: "2026-01-01", tags: [{ name: "a" }, { name: "b" }] }, { id: "2", name: "Leer", active: false, updatedAt: "x" }] });
      return json({ data: [
        { id: "10", workflowId: "1", status: "success", startedAt: "s", stoppedAt: "e" },
        { id: "11", workflowId: "1", status: "error", startedAt: "s" },
        { id: "12", workflowId: "2", finished: true, startedAt: "s", stoppedAt: "e" },
        { id: "13", workflowId: "2", finished: false, startedAt: "s", stoppedAt: "e" },
        { id: "14", workflowId: "9", finished: false, startedAt: "s" },
        { id: "15", workflowId: "9", status: "waiting", startedAt: "s" },
      ] });
    }) as never;
    const o = await new N8n({ url: "http://127.0.0.1:5678", apiKey: KEY, fetchFn }).overview();
    expect(o.reachable).toBe(true);
    expect(o.workflows[0]).toEqual({ id: "1", name: "Mail", active: true, updatedAt: "2026-01-01", tags: ["a", "b"], link: "http://127.0.0.1:5678/workflow/1" });
    expect(o.workflows[1].tags).toEqual([]);
    expect(o.executions.map((e) => e.status)).toEqual(["ok", "fehler", "ok", "fehler", "läuft", "wartet"]);
    expect(o.executions[0].workflowName).toBe("Mail");
    expect(o.executions[4].workflowName).toBeUndefined();
    expect(seen.every((s) => s.key === KEY)).toBe(true);
    expect(seen.some((s) => s.u.includes("/api/v1/executions?limit=20"))).toBe(true);
    expect(JSON.stringify(o)).not.toContain(KEY);
  });
  it("401 meldet abgelehnten Key", async () => {
    const o = await new N8n({ url: "http://127.0.0.1:5678", apiKey: KEY, fetchFn: (async () => new Response("{}", { status: 401 })) as never }).overview();
    expect(o).toMatchObject({ reachable: true, error: expect.stringContaining("abgelehnt") });
  });
  it("Timeout", async () => {
    const fetchFn = ((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))))) as never;
    const o = await new N8n({ url: "http://127.0.0.1:5678", apiKey: KEY, fetchFn, timeoutMs: 20 }).overview();
    expect(o).toMatchObject({ reachable: false, error: expect.stringContaining("Timeout") });
  });
});

describe("execStatus", () => {
  it("ohne status-Feld aus finished/stoppedAt", () => {
    expect(execStatus({ finished: true })).toBe("ok");
    expect(execStatus({ finished: false, stoppedAt: "x" })).toBe("fehler");
    expect(execStatus({})).toBe("läuft");
  });
});
