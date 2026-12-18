// Gemeinsame Vault-Recherche für Automationen und n8n-Eingang: startet einen "vault-research"-Lauf und wartet bis zu 60 s.
import type { Engine } from "./runs.ts";

export type AskFn = (q: string) => Promise<{ markdown: string; sources: string[] }>;

export function makeAsk(engine: Engine): AskFn {
  return async (q) => {
    const run = engine.start(q, "vault-research", null);
    for (let i = 0; i < 600 && engine.get(run.id)?.status === "running"; i++) await new Promise((r) => setTimeout(r, 100));
    const done = engine.get(run.id);
    if (!done || done.status === "running") throw new Error("Recherche dauerte zu lange.");
    if (done.status === "failed") throw new Error(done.error ?? "Recherche fehlgeschlagen.");
    return { markdown: done.result ?? "", sources: (done.sources ?? []).map((s) => s.path) };
  };
}
