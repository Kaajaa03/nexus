import { describe, it, expect } from "vitest";
import { fetchAdo } from "./ado.ts";

const json = (o: unknown, status = 200) => ({ ok: status < 400, status, json: async () => o }) as unknown as Response;
const cfg = { org: "firma", project: "Proj", token: "PAT_GEHEIM_42" };
const NOW = Date.parse("2026-11-26T12:00:00Z");

describe("fetchAdo", () => {
  it("returns open work items and recent failed pipelines", async () => {
    const f = (async (url: string, init?: RequestInit) => {
      if (url.includes("/wit/wiql")) { expect(init?.method).toBe("POST"); return json({ workItems: [{ id: 11 }, { id: 12 }] }); }
      if (url.includes("/wit/workitems")) return json({ value: [
        { id: 11, fields: { "System.Title": "Fehler im Export", "System.State": "Active", "System.WorkItemType": "Bug" } },
        { id: 12, fields: { "System.Title": "Doku", "System.State": "New", "System.WorkItemType": "Task" } }] });
      if (url.includes("/build/builds")) return json({ value: [
        { id: 900, buildNumber: "2026.11.5", definition: { name: "CI" }, result: "failed", finishTime: "2026-11-26T08:00:00Z" },
        { id: 901, buildNumber: "alt", definition: { name: "CI" }, result: "failed", finishTime: "2026-11-20T08:00:00Z" }] });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const r = await fetchAdo(cfg, f, NOW);
    expect(r.map((x) => `${x.kind}:${x.title}`)).toEqual(["Work Item:Fehler im Export", "Work Item:Doku", "Pipeline:CI 2026.11.5"]);
    expect(r[0].url).toBe("https://dev.azure.com/firma/Proj/_workitems/edit/11");
    expect(r[2].url).toBe("https://dev.azure.com/firma/Proj/_build/results?buildId=900");
  });
  it("sends the token only as Basic auth header", async () => {
    let auth = "";
    const f = (async (_u: string, init?: RequestInit) => { auth = String((init?.headers as Record<string, string>).Authorization); return json({ workItems: [], value: [] }); }) as unknown as typeof fetch;
    await fetchAdo(cfg, f, NOW);
    expect(auth).toBe(`Basic ${Buffer.from(":PAT_GEHEIM_42").toString("base64")}`);
  });
  it("fails readable and never leaks the token", async () => {
    const f = (async () => json({}, 401)) as unknown as typeof fetch;
    await expect(fetchAdo(cfg, f, NOW)).rejects.toThrow(/401/);
    await expect(fetchAdo(cfg, f, NOW)).rejects.not.toThrow(/GEHEIM/);
  });
  it("keeps only builds requested by the token identity (connectionData)", async () => {
    const f = (async (url: string) => {
      if (url.includes("/_apis/connectionData")) return json({ authenticatedUser: { id: "aad.ICH", uniqueName: "ich@firma.de" } });
      if (url.includes("/wit/wiql")) return json({ workItems: [] });
      if (url.includes("/build/builds")) return json({ value: [
        { id: 900, buildNumber: "mein", definition: { name: "CI" }, requestedFor: { id: "AAD.ich", uniqueName: "Ich@Firma.de" }, finishTime: "2026-11-26T08:00:00Z" },
        { id: 901, buildNumber: "fremd", definition: { name: "CI" }, requestedFor: { id: "aad.other", uniqueName: "other@firma.de" }, finishTime: "2026-11-26T08:00:00Z" },
        { id: 902, buildNumber: "dienst", definition: { name: "CI" }, finishTime: "2026-11-26T08:00:00Z" }] });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const r = await fetchAdo(cfg, f, NOW);
    expect(r.map((x) => x.title)).toEqual(["CI mein"]);
  });
  it("includes configured pipelines regardless of requester", async () => {
    const f = (async (url: string) => {
      if (url.includes("/_apis/connectionData")) return json({ authenticatedUser: { id: "aad.ich", uniqueName: "ich@firma.de" } });
      if (url.includes("/wit/wiql")) return json({ workItems: [] });
      if (url.includes("/build/builds")) return json({ value: [
        { id: 900, buildNumber: "pr-policy", definition: { name: "Golden Image" }, requestedFor: { id: "aad.other", uniqueName: "other@firma.de" }, finishTime: "2026-11-26T08:00:00Z" },
        { id: 901, buildNumber: "fremd", definition: { name: "Team X CI" }, requestedFor: { id: "aad.other", uniqueName: "other@firma.de" }, finishTime: "2026-11-26T08:00:00Z" }] });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const r = await fetchAdo({ ...cfg, pipelines: [" golden image "] }, f, NOW);
    expect(r.map((x) => x.title)).toEqual(["Golden Image pr-policy"]);
  });
  it("adoUser overrides the connectionData identity lookup", async () => {
    let connection = 0;
    const f = (async (url: string) => {
      if (url.includes("/_apis/connectionData")) { connection++; return json({ authenticatedUser: { id: "aad.ich", uniqueName: "ich@firma.de" } }); }
      if (url.includes("/wit/wiql")) return json({ workItems: [] });
      if (url.includes("/build/builds")) return json({ value: [
        { id: 900, buildNumber: "ich", definition: { name: "CI" }, requestedFor: { uniqueName: "Ich@Firma.de" }, finishTime: "2026-11-26T08:00:00Z" },
        { id: 901, buildNumber: "fremd", definition: { name: "CI" }, requestedFor: { uniqueName: "other@firma.de" }, finishTime: "2026-11-26T08:00:00Z" }] });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const r = await fetchAdo({ ...cfg, user: "ich@firma.de" }, f, NOW);
    expect(connection).toBe(0);
    expect(r.map((x) => x.title)).toEqual(["CI ich"]);
  });
});
