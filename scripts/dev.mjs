// `npm run dev`: startet API und Web plattformneutral, wartet auf Health, beendet beides bei Ctrl+C.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, ConfigError } from "../server/src/config.ts";
import { checkPort } from "./lib/checks.mjs";
import { waitForHttp, killTree } from "./lib/proc.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let cfg;
try { cfg = loadConfig(); } catch (e) {
  if (e instanceof ConfigError) { console.error(`Konfigurationsfehler: ${e.message}`); process.exit(1); }
  throw e;
}

for (const [port, label] of [[cfg.port, "API"], [cfg.webPort, "Web"]]) {
  if ((await checkPort(port, label)).level !== "ok") {
    console.error(`Port ${port} (${label}) ist belegt. Läuft NEXUS schon? Sonst Port in nexus.config.json ändern.`);
    process.exit(1);
  }
}

const env = {
  ...process.env,
  NEXUS_PORT: String(cfg.port),
  NEXUS_WEB_PORT: String(cfg.webPort),
  NEXUS_API: `http://127.0.0.1:${cfg.port}`,
  NEXUS_VAULT: cfg.vault,
};
// Corporate-Proxy (z. B. Zscaler): Node verweigert sonst TLS der Außenwelt (ADO, GitHub).
if (cfg.caFile) env.NODE_EXTRA_CA_CERTS = cfg.caFile;
const kids = [];
const run = (cmd, cwd, label) => { const c = spawn(cmd, { cwd, env, stdio: "inherit", shell: true, detached: process.platform !== "win32" }); c.label = label; kids.push(c); return c; };

if (cfg.paperclipStart && !(await waitForHttp(cfg.paperclipUrl, 500))) {
  console.log(`Starte Paperclip: ${cfg.paperclipStart}`);
  run(cfg.paperclipStart, root, "Paperclip");
}
const api = run("npm run dev", path.join(root, "server"), "API");
const web = run("npm run dev", path.join(root, "web"), "Web");

const stop = (code = 0) => { kids.forEach(killTree); process.exit(code); };
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
for (const c of [api, web]) c.on("exit", (code) => { if (code) { console.error(`${c.label}-Prozess beendet (Code ${code}); Ursache steht in dessen Ausgabe oben.`); stop(1); } });

const health = `http://127.0.0.1:${cfg.port}/api/health`;
if (await waitForHttp(health, 30000)) console.log(`\nNEXUS: http://127.0.0.1:${cfg.webPort}/  (Strg+C beendet alles)`);
else {
  console.error(`API antwortet nicht auf ${health} (30 s Wartezeit überschritten). Ursache steht in der Ausgabe des API-Prozesses oben; häufig: Config- oder Vault-Fehler beim Serverstart.`);
  stop(1);
}
