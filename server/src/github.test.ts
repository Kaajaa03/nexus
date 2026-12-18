import { describe, it, expect } from "vitest";
import { fetchPrs } from "./github.ts";

const json = (o: unknown, status = 200) => ({ ok: status < 400, status, json: async () => o }) as unknown as Response;
const cfg = { token: "ghp_GEHEIM123", api: "https://api.github.com", user: "user" };

describe("fetchPrs", () => {
  it("merges review requests and own PRs, with check state", async () => {
    const calls: string[] = [];
    const f = (async (url: string) => {
      calls.push(url);
      if (url.includes("review-requested")) return json({ items: [{ number: 5, title: "Fix A", html_url: "https://gh/o/r/pull/5", user: { login: "anna" }, updated_at: "2026-11-26T10:00:00Z", draft: false, repository_url: "https://api.github.com/repos/o/r", pull_request: { url: "https://api.github.com/repos/o/r/pulls/5" } }] });
      if (url.includes("author:")) return json({ items: [{ number: 7, title: "Mein PR", html_url: "https://gh/o/r/pull/7", user: { login: "octocat" }, updated_at: "2026-11-26T11:00:00Z", draft: true, repository_url: "https://api.github.com/repos/o/r", pull_request: { url: "https://api.github.com/repos/o/r/pulls/7" } }] });
      if (url.endsWith("/pulls/5")) return json({ head: { sha: "aaa" } });
      if (url.endsWith("/pulls/7")) return json({ head: { sha: "bbb" } });
      if (url.includes("/commits/aaa/status")) return json({ state: "success" });
      if (url.includes("/commits/bbb/status")) return json({ state: "failure" });
      return json({}, 404);
    }) as unknown as typeof fetch;
    const r = await fetchPrs(cfg, f);
    expect(r.map((p) => `${p.reason}:${p.number}:${p.checks}`)).toEqual(["Review angefragt:5:ok", "Eigener PR:7:fehler"]);
    expect(r[0].repo).toBe("o/r");
    expect(calls[0]).toContain("review-requested:user");
  });
  it("returns an empty list when nothing is open", async () => {
    const f = (async () => json({ items: [] })) as unknown as typeof fetch;
    expect(await fetchPrs(cfg, f)).toEqual([]);
  });
  it("fails with a readable message that never contains the token", async () => {
    const f = (async () => json({ message: "Bad credentials" }, 401)) as unknown as typeof fetch;
    await expect(fetchPrs(cfg, f)).rejects.toThrow(/401/);
    await expect(fetchPrs(cfg, f)).rejects.not.toThrow(/GEHEIM123/);
  });
});
