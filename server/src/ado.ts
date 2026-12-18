// Azure DevOps lesend: dir zugewiesene offene Work Items und fehlgeschlagene Pipeline-Läufe der letzten 48 Stunden. Nur lesende Abfragen.
// Pipelines werden gefiltert auf „meine“: Läufe, die von der Token-Identität angefordert wurden, plus optional
// fest konfigurierte Pipeline-Namen (adoPipelines) bzw. E-Mail (adoUser). Ohne ermittelbarer Identität: alle (altes Verhalten).
export interface AdoItem { kind: "Work Item" | "Pipeline"; title: string; url: string; meta: string }
interface Cfg { org: string; project: string; token: string; pipelines?: string[]; user?: string | null }
interface Identity { id: string; uniqueName: string }

const mine = (b: any, me: Identity | null, pipelines: Set<string>): boolean => {
  if (pipelines.size && pipelines.has(String(b.definition?.name ?? "").trim().toLowerCase())) return true;
  if (me) {
    if (me.id && String(b.requestedFor?.id ?? "").toLowerCase() === me.id.toLowerCase()) return true;
    if (me.uniqueName && String(b.requestedFor?.uniqueName ?? "").toLowerCase() === me.uniqueName.toLowerCase()) return true;
  }
  return false;
};

export async function fetchAdo(cfg: Cfg, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<AdoItem[]> {
  const orgRoot = `https://dev.azure.com/${encodeURIComponent(cfg.org)}`;
  const root = `${orgRoot}/${encodeURIComponent(cfg.project)}`;
  const headers = { Authorization: `Basic ${Buffer.from(`:${cfg.token}`).toString("base64")}`, "Content-Type": "application/json", Accept: "application/json" };
  const call = async (url: string, init?: RequestInit): Promise<any> => {
    let r: Response;
    try { r = await fetchFn(url, { ...init, headers }); } catch (e) { throw new Error(`Azure DevOps nicht erreichbar (Netz oder Proxy): ${(e as Error & { cause?: { code?: string } }).cause?.code ?? (e as Error).name}`); }
    if (!r.ok) throw new Error(`Azure DevOps antwortet mit ${r.status}${r.status === 401 || r.status === 203 ? " (Token ungültig oder abgelaufen)" : r.status === 403 ? " (fehlende Rechte)" : ""}.`);
    return r.json();
  };
  const wiql = { query: "SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed','Done','Removed') ORDER BY [System.ChangedDate] DESC" };
  const pipelines = new Set((cfg.pipelines ?? []).map((p) => p.trim().toLowerCase()).filter(Boolean));
  let me: Identity | null = null;
  if (cfg.user) me = { id: "", uniqueName: cfg.user };
  else if (!pipelines.size) {
    try {
      const cd = await call(`${orgRoot}/_apis/connectionData?api-version=7.1`);
      me = { id: String(cd?.authenticatedUser?.id ?? ""), uniqueName: String(cd?.authenticatedUser?.uniqueName ?? "") };
      if (!me.id && !me.uniqueName) me = null;
    } catch { me = null; } // Identität nicht ermittelbar → ohne Filter ausgeben, statt alles zu verlieren.
  }
  const [ids, builds] = await Promise.all([
    call(`${root}/_apis/wit/wiql?api-version=7.1`, { method: "POST", body: JSON.stringify(wiql) }),
    call(`${root}/_apis/build/builds?statusFilter=completed&resultFilter=failed&$top=10&api-version=7.1`),
  ]);
  const out: AdoItem[] = [];
  const list: number[] = (ids.workItems ?? []).slice(0, 20).map((w: { id: number }) => w.id);
  if (list.length) {
    const wi = await call(`${root}/_apis/wit/workitems?ids=${list.join(",")}&fields=System.Title,System.State,System.WorkItemType&api-version=7.1`);
    for (const w of wi.value ?? []) out.push({ kind: "Work Item", title: String(w.fields?.["System.Title"] ?? `#${w.id}`), url: `${root}/_workitems/edit/${w.id}`, meta: `${w.fields?.["System.WorkItemType"] ?? "Item"} · ${w.fields?.["System.State"] ?? ""}` });
  }
  for (const b of builds.value ?? []) {
    const t = Date.parse(b.finishTime ?? "");
    if (!Number.isFinite(t) || now - t > 48 * 3600000) continue;
    if ((me || pipelines.size) && !mine(b, me, pipelines)) continue;
    out.push({ kind: "Pipeline", title: `${b.definition?.name ?? "Pipeline"} ${b.buildNumber ?? ""}`.trim(), url: `${root}/_build/results?buildId=${b.id}`, meta: "fehlgeschlagen" });
  }
  return out;
}
