// n8n-Anbindung: Übersicht für den Tab Automationen und tokengeschützter Eingang (Aufgabe anlegen, Vault fragen).
// Sicherheit: n8n legt höchstens Aufgaben an (ohne Verteilung/Start) und fragt das Vault; lokale Agents startet nur Nutzer im Tab Arbeit.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Context, Hono } from "hono";
import type { Engine, Task } from "./runs.ts";
import type { AskFn } from "./ask.ts";
import type { N8nOverview } from "./n8n.ts";
import type { AuditKind } from "./audit.ts";

export interface N8nRouteDeps {
  engine: Pick<Engine, "addTask">;
  dataDir: string;
  port: number;
  n8n: { overview(): Promise<N8nOverview> };
  ask: AskFn;
  audit: (kind: AuditKind, what: string, target?: string) => void;
  now?: () => number;
}

const LIMIT = 30;
const WINDOW_MS = 60_000;

export function registerN8n(app: Hono, d: N8nRouteDeps): void {
  const file = path.join(d.dataDir, "n8n-token");
  const now = d.now ?? Date.now;
  const readToken = (): string | null => { try { return fs.readFileSync(file, "utf8").trim() || null; } catch { return null; } };
  const writeToken = (): string => {
    const t = crypto.randomBytes(32).toString("base64url");
    fs.mkdirSync(d.dataDir, { recursive: true });
    fs.writeFileSync(file, t, { mode: 0o600 });
    return t;
  };
  const token = () => readToken() ?? writeToken();

  const hits = new Map<string, number[]>();
  const limited = (route: string): boolean => {
    const t = now();
    const arr = (hits.get(route) ?? []).filter((x) => t - x < WINDOW_MS);
    if (arr.length >= LIMIT) { hits.set(route, arr); return true; }
    arr.push(t); hits.set(route, arr); return false;
  };

  const authorized = (c: Context): boolean => {
    const m = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "");
    if (!m) return false;
    const a = crypto.createHash("sha256").update(m[1]).digest();
    const b = crypto.createHash("sha256").update(token()).digest();
    return crypto.timingSafeEqual(a, b);
  };
  const guard = (c: Context, route: string): Response | null => {
    if (!authorized(c)) return c.json({ error: "Nicht autorisiert." }, 401);
    if (limited(route)) return c.json({ error: "Zu viele Anfragen (30 pro Minute)." }, 429);
    return null;
  };

  app.get("/api/n8n/overview", async (c) => c.json(await d.n8n.overview()));
  app.get("/api/n8n/hook", (c) => c.json({ base: `http://127.0.0.1:${d.port}/api/hooks/n8n`, tokenHint: `…${token().slice(-4)}` }));
  app.post("/api/n8n/hook/rotate", (c) => {
    const t = writeToken();
    d.audit("automation", "n8n: Token neu erzeugt");
    return c.json({ token: t });
  });

  // Muss vor der generischen Route /api/hooks/:id/:secret registriert werden.
  app.post("/api/hooks/n8n/task", async (c) => {
    const bad = guard(c, "task"); if (bad) return bad;
    const b = await c.req.json<{ title?: unknown; description?: unknown }>().catch(() => null);
    const title = typeof b?.title === "string" ? b.title.trim() : "";
    if (title.length < 3 || title.length > 200) return c.json({ error: "title: 3–200 Zeichen." }, 400);
    const desc = typeof b?.description === "string" ? b.description : "";
    const r = d.engine.addTask(title, "n8n", desc) as Task | string;
    if (typeof r === "string") return c.json({ error: r }, 400);
    d.audit("automation", `n8n: Aufgabe angelegt: ${r.title}`, r.id);
    return c.json({ id: r.id, title: r.title, hinweis: "Liegt in Arbeit unter Offen; starten tut Nutzer." }, 201);
  });
  app.post("/api/hooks/n8n/ask", async (c) => {
    const bad = guard(c, "ask"); if (bad) return bad;
    const b = await c.req.json<{ question?: unknown }>().catch(() => null);
    const q = typeof b?.question === "string" ? b.question.trim() : "";
    if (q.length < 3 || q.length > 500) return c.json({ error: "question: 3–500 Zeichen." }, 400);
    try {
      const r = await d.ask(q);
      return c.json({ answer: r.markdown, sources: r.sources });
    } catch (e) { return c.json({ error: (e as Error).message }, 500); }
  });
}
