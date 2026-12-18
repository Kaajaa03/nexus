// `npm run paperclip:seed [orgs/default.json]`: legt Firma und Agents aus dem Template in Paperclip an.
// Idempotent; weichende allowedTools und Vollzugriff werden per PATCH nachgezogen. Neue Agents werden sofort pausiert: nichts läuft ohne Freigabe.
// Rechte: fullAccess: true im Template setzt adapterConfig.dangerouslySkipPermissions = true → der claude_local-Adapter
// (runner legacy, engine cli) reicht --dangerously-skip-permissions an die CLI durch; alle Werkzeuge ohne Rückfrage
// (Nutzer-Entscheidung 2026-11-27). Ohne fullAccess greifen die allowedTools aus dem Template (extraArgs → --allowedTools).
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../server/src/config.ts";
import { planOrg } from "./lib/org.mjs";

const cfg = loadConfig();
const file = path.resolve(cfg.root, process.argv[2] ?? "orgs/default.json");
const tpl = JSON.parse(fs.readFileSync(file, "utf8"));
const plan = planOrg(tpl);
const base = cfg.paperclipUrl;

const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${text.slice(0, 300)}`);
  return json;
};
const list = (x) => (Array.isArray(x) ? x : x?.items ?? x?.data ?? []);

// Komma-Format: so lief es bereits gegen ein echtes Paperclip (alter Agent), Leerzeichen sind ungeprüft.
// Der Rückmeldeweg ist genau ein erlaubtes Skript (paperclip-issue-update.sh); der Pfad ist maschinenspezifisch
// und kommt aus der git-ignorierten Config, damit Agents ohne Bash sonstwie berichten können.
// Der Agent ruft das Skript je nach Modell direkt oder mit `bash`-Präfix (quotiert oder nicht) auf;
// alle drei Formen stehen in der Erlaubnis (Präfix-Matching der CLI, gegen echte CLI geprüft).
const desiredExtraArgs = (a) => {
  const tools = [...(a.allowedTools ?? [])];
  if (cfg.paperclipFeedbackScript) {
    const s = cfg.paperclipFeedbackScript;
    tools.push(`Bash(${s}:*)`, `Bash(bash ${s}:*)`, `Bash(bash "${s}":*)`);
  }
  return tools.length ? ["--allowedTools", tools.join(",")] : [];
};

try { await call("GET", "/api/health"); } catch { console.error(`Paperclip nicht erreichbar unter ${base}. Erst starten (npm run paperclip:start).`); process.exit(1); }

const fullAccess = tpl.fullAccess === true;

let company = list(await call("GET", "/api/companies")).find((c) => c.name === tpl.company.name);
if (!company) { company = await call("POST", "/api/companies", { name: tpl.company.name, description: tpl.company.description ?? null }); console.log(`Firma angelegt: ${company.name}`); }
else console.log(`Firma vorhanden: ${company.name}`);

const have = new Map(list(await call("GET", `/api/companies/${company.id}/agents`)).map((a) => [a.name, a]));
let created = 0;
let updated = 0;
for (const a of plan) {
  const want = desiredExtraArgs(a);
  if (have.has(a.name)) {
    const existing = have.get(a.name);
    const next = { ...existing.adapterConfig, extraArgs: want, dangerouslySkipPermissions: fullAccess, maxTurnsPerRun: a.maxTurns ?? 24, timeoutSec: a.timeoutSec ?? 600 };
    if (cfg.paperclipCwd && !next.cwd) next.cwd = cfg.paperclipCwd;
    const current = Array.isArray(existing.adapterConfig?.extraArgs) ? existing.adapterConfig.extraArgs : [];
    if (JSON.stringify(current) !== JSON.stringify(want) || next.cwd !== existing.adapterConfig?.cwd || existing.adapterConfig?.dangerouslySkipPermissions !== fullAccess || existing.adapterConfig?.maxTurnsPerRun !== next.maxTurnsPerRun || existing.adapterConfig?.timeoutSec !== next.timeoutSec) {
      await call("PATCH", `/api/agents/${existing.id}`, { adapterConfig: next });
      updated++;
      console.log(`  ~ ${a.name}: ${fullAccess ? "Vollzugriff aktiviert" : `Werkzeugrechte gesetzt (${a.allowedTools?.join(" ") ?? "keine"})`}${next.cwd ? `, cwd ${next.cwd}` : ""}`);
    } else console.log(`  = ${a.name}`);
    continue;
  }
  const body = {
    name: a.name, role: a.role, title: a.title ?? null, capabilities: a.capabilities ?? null,
    reportsTo: a.reportsTo ? have.get(a.reportsTo)?.id ?? null : null,
    adapterType: "claude_local", runner: "legacy",
    adapterConfig: { model: a.model ?? "haiku", engine: "cli", command: tpl.adapter?.command ?? "claude", dangerouslySkipPermissions: fullAccess, maxTurnsPerRun: a.maxTurns ?? 24, timeoutSec: a.timeoutSec ?? 600, graceSec: 15, extraArgs: want, ...(cfg.paperclipCwd ? { cwd: cfg.paperclipCwd } : {}) },
    budgetMonthlyCents: a.budgetMonthlyCents ?? 0,
  };
  const made = await call("POST", `/api/companies/${company.id}/agents`, body);
  have.set(a.name, made);
  await call("POST", `/api/agents/${made.id}/pause`);
  created++;
  console.log(`  + ${a.name} (${a.role}, ${body.adapterConfig.model}) pausiert${a.reportsTo ? `, berichtet an ${a.reportsTo}` : ""}${a.allowedTools ? `, Werkzeuge: ${a.allowedTools.join(" ")}` : ""}`);
}
console.log(`Fertig: ${created} neu, ${updated} aktualisiert, ${plan.length - created - updated} unverändert. Organigramm: ${base}/ (Firma ${company.name})`);
