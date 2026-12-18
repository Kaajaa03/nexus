import type { Hono } from "hono";
import type { Engine, Task } from "./runs.js";
import * as pcx from "./paperclip.js";
import { agentAction } from "./paperclip-agents.js";
import { explainRoute, matchRule, routeAgentName } from "./dispatch.js";
import { config } from "./config-instance.js";
import type { Audit, AuditInput } from "./audit.js";

const ID = /^[A-Za-z0-9-]{8,64}$/;

/** Delegation lokaler Aufgaben an Paperclip-Agenten. Paperclip ist Eigentümer des Issues; NEXUS speichert nur die Verknüpfung.
 * Vollautomatik (Nutzer-Entscheidung 2026-11-27): jede offene Aufgabe wird automatisch an einen passenden Agenten
 * verteilt (Schlüsselwort-Routing, Fallback Orchestrator), pausierte Agenten werden fortgesetzt, der Kanban-Status
 * folgt alle 30 s dem Issue-Status. */

const busy = new Set<string>();

/** Audit-Helfer: nur anhängen, Fehler im Log dürfen die eigentliche Aktion nie blockieren. */
const logAudit = (audit: Audit | undefined, e: AuditInput): void => {
  try { audit?.append(e); } catch (err) { console.error("[nexus] audit:", err); }
};

interface PcAgentLike { id: string; name: string; status: string }
interface PcIssueLike { id: string; identifier?: string; title?: string; status: string; assigneeAgentId?: string | null; parentId?: string | null }

/** Windows-Pfad in die WSL-Form (/mnt/c/...), damit Agents im Vault lesen können. */
export function wslPath(p: string): string {
  return p.replace(/^([A-Za-z]):[\\/]/, (_, d: string) => `/mnt/${d.toLowerCase()}/`).replace(/\\/g, "/");
}

/** Größenregel (Nutzer-Wunsch 2026-12-02): zu große Aufgaben teilt der Agent selbst in Teil-Issues auf,
 * statt an error_max_turns zu scheitern. Die Teil-Issues übernimmt der Sync als eigene Board-Karten. */
export const SIZE_RULE = "Größensregel: Schätze zuerst, ob die Aufgabe in einem einzigen Lauf abschließbar ist (Richtwert 60 Turns). Wenn nicht, teile sie selbst in klar abgegrenzte Teil-Issues auf (Paperclip-Issues mit parentId = dieses Issue, je Teil ein sinnvoll kleines Arbeitspaket), arbeite die Teile einzeln ab und setze dieses Issue erst auf done, wenn alle Teile erledigt sind.";

export function descriptionFor(t: Task): string {
  return [
    `Automatisch verteilt aus dem NEXUS-Aufgaben-Board (Aufgabe ${t.id.slice(0, 8)}).`,
    `Herkunft: ${t.origin.source}`,
    t.origin.quote ? `Zitat: „${t.origin.quote.slice(0, 600)}“` : "",
    t.description ? `Beschreibung: ${t.description.slice(0, 2000)}` : "",
    `Wissensquelle Obsidian-Vault: ${wslPath(config.vault)} (lies dort nach, was die Aufgabe braucht; Ergebnisse, die ins Vault gehören, als Notiz ablegen).`,
    ...(t.comments?.length ? ["", "Anmerkungen des Nutzers:", ...t.comments.slice(-5).map((c) => `- „${c.text.slice(0, 300)}“`)] : []),
    "",
    SIZE_RULE,
    "Arbeite die Aufgabe ab und schreibe das Ergebnis als Kommentar an dieses Issue. Setze den Issue-Status, wenn du fertig oder blockiert bist.",
  ].filter(Boolean).join("\n");
}

/** Verteilt eine Aufgabe automatisch: Agent nach Schlüsselwort wählen, ggf. fortsetzen, Issue anlegen, verknüpfen. */
export async function dispatchTask(engine: Engine, t: Task, audit?: Audit): Promise<{ ok: boolean; error?: string; identifier?: string; agent?: string }> {
  if (t.delegation) return { ok: false, error: `Aufgabe ist bereits delegiert (${t.delegation.identifier}).` };
  if (busy.has(t.id)) return { ok: false, error: "Delegation läuft bereits." };
  busy.add(t.id);
  try {
    const ov = await pcx.overview();
    if (!ov.status.connected) return { ok: false, error: `Paperclip nicht erreichbar${ov.status.error ? ": " + ov.status.error : ""}.` };
    const agents = ((ov as { agents?: PcAgentLike[] }).agents ?? []).filter((a) => a.status !== "terminated");
    if (agents.length === 0) return { ok: false, error: "Keine Agents in Paperclip." };
    const name = routeAgentName(t.title, agents.map((a) => a.name));
    const agent = agents.find((a) => a.name === name) ?? agents[0];
    if (agent.status === "paused") {
      const r = await agentAction(agent.id, "resume");
      if (!r.ok) return { ok: false, error: `Agent ${agent.name} ist pausiert und ließ sich nicht fortsetzen: ${r.error}` };
    }
    const r = await pcx.createDelegatedIssue({ title: t.title, description: descriptionFor(t), assigneeAgentId: agent.id });
    if (!r.ok || !r.issue) return { ok: false, error: r.error ?? "Paperclip hat das Issue nicht angelegt." };
    const linked = engine.linkDelegation(t.id, r.issue.id, r.issue.identifier);
    if (typeof linked === "string") return { ok: false, error: linked };
    logAudit(audit, { kind: "verteilung", what: `Aufgabe „${t.title}“ an ${agent.name} verteilt`, target: r.issue.identifier, detail: "Vollautomatik (Schlüsselwort-Routing)" });
    return { ok: true, identifier: r.issue.identifier, agent: agent.name };
  } finally { busy.delete(t.id); }
}

/** Übernimmt von Agents selbst angelegte Issues als Aufgaben-Board-Karten (Nutzer-Wunsch „Agents dürfen selbst Aufgaben erstellen", 2026-11-27).
 * Auch Teil-Issues (parentId) eines bereits verknüpften Issues werden übernommen — so landen Aufteilungen
 * großer Aufgaben des Agents direkt als neue Karten aufs Board (Nutzer-Wunsch 2026-12-02). Kinder unbekannter
 * Eltern und bereits delegierte Issues werden nicht doppelt übernommen. */
export function promoteAgentIssues(engine: Engine, issues: PcIssueLike[], audit?: Audit): string[] {
  const linked = new Set(engine.tasks.map((t) => t.delegation?.issueId).filter(Boolean));
  const identifierOf = new Map(issues.map((i) => [i.id, i.identifier ?? i.id.slice(0, 8)]));
  for (const t of engine.tasks) if (t.delegation && !identifierOf.has(t.delegation.issueId)) identifierOf.set(t.delegation.issueId, t.delegation.identifier);
  const created: string[] = [];
  for (const iss of issues) {
    if (linked.has(iss.id) || !["todo", "in_progress"].includes(iss.status)) continue;
    if (iss.parentId && !linked.has(iss.parentId)) continue;
    const title = (iss.title ?? "").trim();
    if (title.length < 3) continue;
    const source = iss.parentId ? `Teil-Issue von ${identifierOf.get(iss.parentId) ?? "übergeordnetem Issue"} (Agent)` : "Agent hat das Issue selbst angelegt";
    const t = engine.addTask(title, source);
    if (typeof t === "string") { console.error(`[nexus] Übernahme von ${iss.identifier ?? iss.id}: ${t}`); continue; }
    const l = engine.linkDelegation(t.id, iss.id, iss.identifier ?? iss.id.slice(0, 8));
    if (typeof l === "string") continue;
    if (iss.status === "in_progress") engine.applyDelegationState(t.id, "in_progress");
    logAudit(audit, { kind: "aufgabe", what: `Agent-Aufgabe als Karte übernommen: ${title}`, target: iss.identifier ?? iss.id, detail: source });
    created.push(iss.identifier ?? iss.id);
  }
  return created;
}

/** Folgt dem Paperclip-Stand: offene Aufgaben verteilen, delegierte Aufgaben im Kanban nachziehen. */
export async function syncDelegations(engine: Engine, audit?: Audit): Promise<void> {
  const ov = await pcx.overview();
  if (!ov.status.connected) return;
  const ovIssues = ((ov as { issues?: PcIssueLike[] }).issues ?? []);
  const issues = new Map(ovIssues.map((i) => [i.id, i]));
  for (const t of engine.tasks.filter((x) => !x.delegation && x.status !== "erledigt")) {
    const r = await dispatchTask(engine, t, audit);
    if (!r.ok) console.error(`[nexus] Auto-Delegation von ${t.title.slice(0, 60)}: ${r.error}`);
  }
  for (const ident of promoteAgentIssues(engine, ovIssues, audit)) {
    console.log(`[nexus] Agent-Aufgabe übernommen: ${ident}`);
  }
  for (const t of engine.tasks.filter((x) => x.delegation && x.status !== "erledigt")) {
    const iss = issues.get(t.delegation!.issueId);
    if (iss) engine.noteIssueStatus(t.id, iss.status);
    if (!iss || !["todo", "in_progress", "done", "cancelled"].includes(iss.status)) continue;
    if (iss.status === "done" || iss.status === "cancelled") {
      const det = await pcx.issueDetail(t.delegation!.issueId);
      const last = det?.comments?.[det.comments.length - 1]?.body ?? "";
      const who = iss.assigneeAgentId ? ((ov as { agents?: PcAgentLike[] }).agents ?? []).find((a) => a.id === iss.assigneeAgentId)?.name ?? "Agent" : "Agent";
      const evidence = iss.status === "done"
        ? `${t.delegation!.identifier} von ${who} erledigt${last ? ` — „${last.slice(0, 300)}“` : ""}`
        : `${t.delegation!.identifier} abgebrochen${last ? ` — „${last.slice(0, 300)}“` : ""}`;
      engine.applyDelegationState(t.id, iss.status, evidence);
    } else if ((iss.status === "in_progress" && t.status !== "in Arbeit") || (iss.status === "todo" && t.status !== "offen")) {
      engine.applyDelegationState(t.id, iss.status);
    }
  }
}

/** Kommentar auf einer Aufgabe → automatisch wieder behandeln (NEX-21, Nutzer-Wunsch: „wenn ich etwas
 * kommentiere, habe ich ja was anzumerken"). Der Kommentar bleibt immer lokal gespeichert; zusätzlich:
 * - delegiert: er geht an das Paperclip-Issue. Ist das Issue abgeschlossen (done/cancelled), wird es mit
 *   reopen wieder geöffnet — Paperclip setzt es auf todo und weckt den Agenten; die Karte folgt (offen).
 * - nicht delegiert und erledigt: die Karte wird wieder geöffnet; der 30-s-Sync verteilt sie neu
 *   (das neue Issue trägt die Anmerkungen mit, siehe descriptionFor). */
export interface CommentForwardDeps { issueDetail: typeof pcx.issueDetail; operateIssue: typeof pcx.operateIssue }
const pcOps: CommentForwardDeps = { issueDetail: pcx.issueDetail, operateIssue: pcx.operateIssue };

export async function forwardTaskComment(engine: Engine, t: Task, text: string, ops: CommentForwardDeps = pcOps, audit?: Audit): Promise<{ ok: boolean; hinweis: string; error?: string }> {
  const body = text.slice(0, 2000);
  if (!t.delegation) {
    if (t.status !== "erledigt") return { ok: true, hinweis: "Kommentar gespeichert." };
    const r = engine.patchTask(t.id, { status: "offen" });
    if (typeof r === "string") return { ok: false, hinweis: "Kommentar gespeichert; die Aufgabe blieb erledigt.", error: r };
    logAudit(audit, { kind: "aufgabe", what: `Aufgabe wieder geöffnet: ${t.title}`, target: t.id, detail: "Kommentar auf erledigter Aufgabe" });
    return { ok: true, hinweis: "Kommentar gespeichert; Aufgabe ist wieder offen und wird neu verteilt." };
  }
  const det = await ops.issueDetail(t.delegation.issueId);
  const closed = det?.issue?.status === "done" || det?.issue?.status === "cancelled";
  const r = await ops.operateIssue(t.delegation.issueId, { comment: body, reopen: closed });
  if (!r.ok) return { ok: false, hinweis: "Kommentar nur hier gespeichert — der Agent hat ihn nicht bekommen.", error: r.error };
  logAudit(audit, { kind: "agent", what: `Kommentar an Agent gesendet: ${t.title}`, target: t.delegation.identifier, approved: true, detail: closed ? "mit Wiedereröffnung des Issues" : undefined });
  if (closed) engine.applyDelegationState(t.id, "todo");
  return { ok: true, hinweis: closed ? "Kommentar gesendet — der Agent nimmt sich die Aufgabe wieder vor." : "Kommentar an den Agent gesendet." };
}

export interface RoutePreview { connected: boolean; agent: string | null; keyword: string | null; fallback: boolean; paused: boolean; text: string }

/** Routing-Vorschau beim Anlegen (read-only): wohin die automatische Verteilung die Aufgabe schicken würde und warum. */
export function routePreview(title: string, pc: { connected: boolean; agents?: PcAgentLike[] }): RoutePreview {
  const t = title.trim();
  const base = { connected: pc.connected, agent: null, keyword: null, fallback: false, paused: false };
  if (t.length < 3) return { ...base, text: "" };
  if (!pc.connected) {
    const m = matchRule(t);
    return { ...base, text: `Delegation nicht angebunden (Paperclip nicht erreichbar): die Aufgabe bleibt lokal.${m ? ` Stichwort „${m.keyword}“ ginge an ${m.agent}.` : ""}` };
  }
  const agents = (pc.agents ?? []).filter((a) => a.status !== "terminated");
  const r = explainRoute(t, agents.map((a) => a.name));
  if (!r.agent) return { ...base, text: "Keine Agents in Paperclip: die Aufgabe bleibt lokal." };
  const paused = agents.find((a) => a.name === r.agent)?.status === "paused";
  const why = r.keyword ? `, weil Stichwort „${r.keyword}“` : " (kein Stichwort erkannt, Fallback)";
  return { ...base, agent: r.agent, keyword: r.keyword, fallback: r.fallback, paused, text: `→ geht an ${r.agent}${why}${paused ? " · Agent ist pausiert und wird dafür fortgesetzt" : ""}` };
}

export function registerDelegation(app: Hono, engine: Engine, audit?: Audit): void {
  // Agentenliste kurz zwischenspeichern: die Vorschau fragt beim Tippen (entprellt) nach.
  type PcState = { connected: boolean; agents?: PcAgentLike[] };
  let agentCache: { at: number; pc: PcState } | null = null;
  let inflight: Promise<PcState> | null = null;
  const loadPc = (): Promise<PcState> => (inflight ??= pcx.overview()
    .then((ov): PcState => ({ connected: ov.status.connected, agents: (ov as { agents?: PcAgentLike[] }).agents }))
    .catch((): PcState => ({ connected: false }))
    .finally(() => { inflight = null; }));
  app.get("/api/tasks/route-preview", async (c) => {
    const title = (c.req.query("title") ?? "").slice(0, 300);
    if (!agentCache || Date.now() - agentCache.at > 15000) agentCache = { at: Date.now(), pc: await loadPc() };
    return c.json(routePreview(title, agentCache.pc));
  });

  app.post("/api/tasks/:id/delegate", async (c) => {
    const id = c.req.param("id");
    const b = await c.req.json<{ assigneeAgentId?: string }>().catch(() => ({} as { assigneeAgentId?: string }));
    const agentId = b.assigneeAgentId;
    if (!agentId || !ID.test(agentId)) return c.json({ error: "Agent (assigneeAgentId) nötig." }, 400);
    const t = engine.tasks.find((x) => x.id === id);
    if (!t) return c.json({ error: "Aufgabe nicht gefunden." }, 404);
    if (t.delegation) return c.json({ error: `Aufgabe ist bereits delegiert (${t.delegation.identifier}).` }, 409);
    if (busy.has(id)) return c.json({ error: "Delegation läuft bereits." }, 409);
    busy.add(id);
    try {
      const ov = await pcx.overview();
      if (!ov.status.connected) return c.json({ error: `Paperclip nicht erreichbar${ov.status.error ? ": " + ov.status.error : ""}.` }, 503);
      const agent = (ov as { agents?: { id: string; name: string; status: string }[] }).agents?.find((a) => a.id === agentId);
      if (!agent) return c.json({ error: "Agent in Paperclip unbekannt." }, 422);
      if (agent.status === "terminated") return c.json({ error: `Agent ${agent.name} ist beendet.` }, 422);
      const description = [
        `Delegiert aus NEXUS (Aufgabe ${t.id.slice(0, 8)}).`,
        `Herkunft: ${t.origin.source}`,
        `Zitat: „${t.origin.quote.slice(0, 600)}“`,
        "",
        SIZE_RULE,
        "Arbeite die Aufgabe ab und schreibe das Ergebnis als Kommentar an dieses Issue. Setze den Issue-Status, wenn du fertig oder blockiert bist.",
      ].join("\n");
      const r = await pcx.createDelegatedIssue({ title: t.title, description, assigneeAgentId: agentId });
      if (!r.ok || !r.issue) return c.json({ error: r.error ?? "Paperclip hat das Issue nicht angelegt." }, 502);
      const linked = engine.linkDelegation(id, r.issue.id, r.issue.identifier);
      if (typeof linked === "string") return c.json({ error: linked, issue: r.issue }, 409);
      logAudit(audit, { kind: "verteilung", what: `Aufgabe „${t.title}“ an ${agent.name} verteilt`, target: r.issue.identifier, approved: true, detail: "vom Bediener im Aufgaben-Board delegiert" });
      const paused = agent.status === "paused";
      return c.json({
        ok: true, identifier: r.issue.identifier, issueId: r.issue.id, agent: agent.name, agentStatus: agent.status,
        hinweis: paused ? `Agent ${agent.name} ist pausiert und startet erst nach Fortsetzen.` : "Der Agent startet nur, wenn er nicht pausiert ist.",
      }, 201);
    } finally { busy.delete(id); }
  });

  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try { await syncDelegations(engine, audit); } catch (e) { console.error("[nexus] delegation sync:", e); } finally { ticking = false; }
  };
  setInterval(() => void tick(), 30000);
  void tick();
}
