// n8n-Client (hybrid): liest Workflows/Ausführungen der lokalen n8n-Instanz. Der API-Key verlässt diese Datei nie (kein Log, keine Rückgabe).
export interface N8nWorkflow { id: string; name: string; active: boolean; updatedAt: string; tags: string[]; link: string }
export interface N8nExecution { id: string; workflowId: string; workflowName?: string; status: string; startedAt: string; stoppedAt?: string }
export interface N8nOverview {
  url: string;
  configured: boolean;
  reachable: boolean;
  version?: string;
  error?: string;
  workflows: N8nWorkflow[];
  executions: N8nExecution[];
}

type FetchFn = typeof fetch;
export interface N8nOpts { url: string; apiKey: string | null; fetchFn?: FetchFn; timeoutMs?: number }

const STATUS: Record<string, string> = { success: "ok", error: "fehler", crashed: "fehler", failed: "fehler", running: "läuft", new: "läuft", waiting: "wartet", canceled: "abgebrochen" };

export function execStatus(e: { status?: unknown; finished?: unknown; stoppedAt?: unknown }): string {
  if (typeof e.status === "string" && e.status) return STATUS[e.status] ?? e.status;
  if (e.finished === true) return "ok";
  return e.stoppedAt ? "fehler" : "läuft";
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export class N8n {
  private f: FetchFn;
  constructor(private o: N8nOpts) { this.f = o.fetchFn ?? fetch; }

  private async get(path: string, key: boolean): Promise<Response> {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), this.o.timeoutMs ?? 4000);
    try {
      return await this.f(`${this.o.url}${path}`, { signal: ctl.signal, headers: key && this.o.apiKey ? { "X-N8N-API-KEY": this.o.apiKey, accept: "application/json" } : { accept: "application/json" } });
    } finally { clearTimeout(t); }
  }

  async overview(): Promise<N8nOverview> {
    const base: N8nOverview = { url: this.o.url, configured: !!this.o.apiKey, reachable: false, workflows: [], executions: [] };
    if (!this.o.apiKey) {
      try {
        const r = await this.get("/healthz", false);
        base.reachable = r.ok;
      } catch { /* nicht erreichbar */ }
      base.error = "API-Key fehlt (N8N_API_KEY)";
      return base;
    }
    try {
      const wr = await this.get("/api/v1/workflows?limit=100", true);
      base.reachable = true;
      if (wr.status === 401 || wr.status === 403) { base.error = "API-Key abgelehnt (N8N_API_KEY prüfen)"; return base; }
      if (!wr.ok) { base.error = `n8n antwortet mit HTTP ${wr.status}`; return base; }
      const wj = (await wr.json().catch(() => ({}))) as { data?: unknown[] };
      base.workflows = (Array.isArray(wj.data) ? wj.data : []).map((x) => {
        const w = x as Record<string, unknown>;
        const id = str(w.id);
        return {
          id, name: str(w.name) || id, active: w.active === true, updatedAt: str(w.updatedAt),
          tags: (Array.isArray(w.tags) ? w.tags : []).map((t) => (typeof t === "string" ? t : str((t as { name?: unknown })?.name))).filter(Boolean),
          link: `${this.o.url}/workflow/${encodeURIComponent(id)}`,
        };
      });
      const names = new Map(base.workflows.map((w) => [w.id, w.name]));
      const er = await this.get("/api/v1/executions?limit=20", true);
      if (er.ok) {
        const ej = (await er.json().catch(() => ({}))) as { data?: unknown[] };
        base.executions = (Array.isArray(ej.data) ? ej.data : []).map((x) => {
          const e = x as Record<string, unknown>;
          const workflowId = str(e.workflowId);
          return { id: str(e.id), workflowId, ...(names.has(workflowId) ? { workflowName: names.get(workflowId) } : {}), status: execStatus(e), startedAt: str(e.startedAt), ...(e.stoppedAt ? { stoppedAt: str(e.stoppedAt) } : {}) };
        });
      } else base.error = `Ausführungen: HTTP ${er.status}`;
      const ver = wr.headers.get("x-n8n-version");
      if (ver) base.version = ver;
    } catch (e) {
      base.reachable = false;
      base.error = (e as Error).name === "AbortError" ? "n8n antwortet nicht (Timeout)" : "n8n nicht erreichbar";
    }
    return base;
  }
}
