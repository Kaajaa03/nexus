// GitHub lesend: PRs, die auf dich warten, und eigene PRs mit Check-Status. Nur GET, der Token wird nie ausgegeben.
export interface GhPr { repo: string; number: number; title: string; url: string; author: string; updated: string; draft: boolean; checks: "ok" | "fehler" | "läuft" | "unbekannt"; reason: "Review angefragt" | "Eigener PR" }
interface Cfg { token: string; api: string; user: string }

export async function fetchPrs(cfg: Cfg, fetchFn: typeof fetch = fetch): Promise<GhPr[]> {
  const base = cfg.api.replace(/\/+$/, "");
  const get = async (url: string): Promise<any> => {
    let r: Response;
    try { r = await fetchFn(url, { headers: { Authorization: `Bearer ${cfg.token}`, Accept: "application/vnd.github+json", "User-Agent": "nexus" } }); }
    catch { throw new Error("GitHub nicht erreichbar (Netz oder Proxy)."); }
    if (!r.ok) throw new Error(`GitHub antwortet mit ${r.status}${r.status === 401 ? " (Token ungültig oder abgelaufen)" : r.status === 403 ? " (Rate-Limit oder fehlende Rechte)" : ""}.`);
    return r.json();
  };
  const q = (extra: string) => `${base}/search/issues?q=is:pr+is:open+${extra}:${encodeURIComponent(cfg.user)}&per_page=20`;
  const [review, own] = await Promise.all([get(q("review-requested")), get(q("author"))]);
  const rows: { it: any; reason: GhPr["reason"] }[] = [
    ...(review.items ?? []).map((it: any) => ({ it, reason: "Review angefragt" as const })),
    ...(own.items ?? []).map((it: any) => ({ it, reason: "Eigener PR" as const })),
  ].slice(0, 10);
  return Promise.all(rows.map(async ({ it, reason }) => {
    let checks: GhPr["checks"] = "unbekannt";
    try {
      const pr = await get(it.pull_request.url);
      const st = await get(`${String(it.repository_url)}/commits/${pr.head.sha}/status`);
      checks = st.state === "success" ? "ok" : st.state === "failure" || st.state === "error" ? "fehler" : st.state === "pending" ? "läuft" : "unbekannt";
    } catch { /* Status ist optional */ }
    return { repo: String(it.repository_url).split("/repos/")[1] ?? "", number: it.number, title: it.title, url: it.html_url, author: it.user?.login ?? "", updated: it.updated_at, draft: !!it.draft, checks, reason };
  }));
}
