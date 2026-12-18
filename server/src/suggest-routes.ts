/** Aufgaben-Vorschläge: GET liefert, accept legt eine Aufgabe an (ohne Start), dismiss merkt den Key (dataDir/suggest-dismissed.json, max 500). */
import fs from "node:fs";
import path from "node:path";
import type { Hono } from "hono";
import { readStore, writeStore } from "./store.ts";
import { readVaultTodosInput } from "./suggest-io.ts";
import { suggestTasks, type CoachTipInput, type RunInput, type Suggestion, type VaultNoteInput } from "./suggest.ts";
import { pickTaskSkill, type SkillInfo } from "./skills.ts";
import type { Engine } from "./runs.ts";

const MAX_DISMISSED = 500;
const TTL = 60_000;
const KEY_RE = /^[0-9a-f]{16}$/;
const SOURCE_LABEL = { vault: "Vault", coach: "Coach", verlauf: "Verlauf" } as const;

export interface SuggestDeps {
  engine: Engine;
  dataDir: string;
  vaultDir: string;
  /** Vault-relative Dateiliste aus dem vorhandenen Index. */
  files: () => string[];
  /** Tipps des vorhandenen Coach-Reports; ohne Report leer (kein Scan). */
  coach: () => CoachTipInput[];
  /** Fehlgeschlagene Läufe/Automations-Läufe (Filter auf 7 Tage macht suggestTasks). */
  runs: () => RunInput[];
  skills?: () => SkillInfo[];
  audit?: (what: string, target?: string) => void;
}

export function registerSuggestions(app: Hono, d: SuggestDeps): void {
  const file = path.join(d.dataDir, "suggest-dismissed.json");
  let dismissed: string[] = (readStore<unknown>(file) as unknown[] | null)?.filter((x): x is string => typeof x === "string").slice(-MAX_DISMISSED) ?? [];
  let cache: { at: number; notes: VaultNoteInput[]; coach: CoachTipInput[]; runs: RunInput[] } | null = null;

  const compute = (): Suggestion[] => {
    if (!cache || Date.now() - cache.at > TTL) cache = { at: Date.now(), notes: readVaultTodosInput(d.vaultDir, d.files()), coach: d.coach(), runs: d.runs() };
    return suggestTasks({ notes: cache.notes, coach: cache.coach, runs: cache.runs, tasks: d.engine.tasks, dismissed });
  };

  app.get("/api/tasks/suggestions", (c) => c.json({ items: compute() }));

  app.post("/api/tasks/suggestions/:key/accept", (c) => {
    const key = c.req.param("key");
    const s = KEY_RE.test(key) ? compute().find((x) => x.key === key) : undefined;
    if (!s) return c.json({ error: "Vorschlag nicht gefunden" }, 404);
    const description = `${s.description}\nQuelle: ${SOURCE_LABEL[s.source]} · ${s.ref}`;
    const sk = pickTaskSkill(undefined, s.title, description, d.skills?.() ?? []);
    const r = d.engine.addTask(s.title, "vorschlag", description, sk);
    if (typeof r === "string") return c.json({ error: r }, 400);
    d.audit?.(`Aufgabe aus Vorschlag angelegt: ${r.title}`, r.id);
    return c.json(r, 201);
  });

  app.post("/api/tasks/suggestions/:key/dismiss", (c) => {
    const key = c.req.param("key");
    if (!KEY_RE.test(key)) return c.json({ error: "Ungültiger Key" }, 400);
    if (!dismissed.includes(key)) { dismissed = [...dismissed, key].slice(-MAX_DISMISSED); fs.mkdirSync(d.dataDir, { recursive: true }); writeStore(file, dismissed); }
    return c.json({ ok: true });
  });
}
