// Laufende Paperclip-Läufe (VM) aus /api/paperclip/overview für „Läuft jetzt“ (getestet in server/src/desk.test.ts).
export interface VmRun { id: string; agent: string; issue: string; status: string; model: string | null; startedAt: number | null }

type J = Record<string, unknown>;
const arr = (x: unknown): J[] => (Array.isArray(x) ? (x.filter((v) => v && typeof v === "object") as J[]) : []);
const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

/** Nur running/queued; Agentname und Issue aufgelöst, neueste zuerst. Nicht verbunden oder kaputte Antwort → keine Läufe. */
export function vmRuns(ov: unknown): { connected: boolean; runs: VmRun[] } {
  const o = (ov && typeof ov === "object" ? ov : {}) as J;
  const connected = (o.status as J | undefined)?.connected === true;
  if (!connected) return { connected: false, runs: [] };
  const agents = new Map(arr(o.agents).map((a) => [a.id, str(a.name)]));
  const issues = new Map(arr(o.issues).map((i) => [i.id, [str(i.identifier), str(i.title)].filter(Boolean).join(" · ")]));
  const runs = arr(o.runs)
    .filter((r) => r.status === "running" || r.status === "queued")
    .map((r, i): VmRun => {
      const t = str(r.startedAt) ? Date.parse(r.startedAt as string) : NaN;
      return {
        id: str(r.id) ?? (typeof r.id === "number" ? String(r.id) : `ohne-id-${i}`), status: String(r.status),
        agent: agents.get(r.agentId) ?? "Agent ?",
        issue: (r.issueId ? issues.get(r.issueId) : undefined) || str(r.triggerDetail) || "ohne Issue",
        model: str(r.model), startedAt: Number.isFinite(t) ? t : null,
      };
    })
    .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  return { connected, runs };
}
