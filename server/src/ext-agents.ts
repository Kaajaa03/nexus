import type { Hono } from "hono";
import { agentAction, decide, listApprovals } from "./paperclip-agents.js";

/** Erweiterte Paperclip-Routen (Freigaben, Organisation, Agent-Steuerung). Eigentümer: Feature "Agenten-Arbeitsplatz". */
export function registerAgentsExt(app: Hono): void {
  app.get("/api/paperclip/approvals", async (c) => {
    const r = await listApprovals();
    // Paperclip ist optional: Nichterreichbarkeit ist kein Fehler der NEXUS-API (sonst Konsolenrauschen im Normalfall)
    if (!r.ok && r.status >= 500) return c.json({ items: [], offline: true, error: r.error });
    return r.ok ? c.json({ items: r.items }) : c.json({ error: r.error }, r.status as 400);
  });
  for (const action of ["approve", "reject"] as const) {
    app.post(`/api/paperclip/approvals/:id/${action}`, async (c) => {
      const body = await c.req.json().catch(() => ({}));
      const r = await decide(c.req.param("id"), action, typeof body?.note === "string" ? body.note : undefined);
      return r.ok ? c.json({ ok: true, status: r.status }) : c.json({ error: r.error }, r.status as 400);
    });
  }
  for (const action of ["pause", "resume"] as const) {
    app.post(`/api/paperclip/agents/:id/${action}`, async (c) => {
      const r = await agentAction(c.req.param("id"), action);
      return r.ok ? c.json({ ok: true, status: r.status }) : c.json({ error: r.error }, r.status as 400);
    });
  }
}
