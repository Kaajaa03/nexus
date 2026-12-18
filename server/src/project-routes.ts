import type { Hono } from "hono";
import { listProjects, setProjectSource } from "./projects.ts";

/** GET /api/projects → { items: [{ name, path, status?, keywords }] } aus dem Vault; setzt auch die Quelle für die Auto-Zuordnung. */
export function registerProjects(app: Hono, d: { vaultDir: string }): void {
  setProjectSource(() => listProjects(d.vaultDir));
  app.get("/api/projects", (c) => c.json({ items: listProjects(d.vaultDir) }));
}
