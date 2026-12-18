// `npm run doctor`: prüft Voraussetzungen. Exit 1 nur bei "fail".
import { authStatus } from "../server/src/claude.ts";
import { loadConfig, ConfigError } from "../server/src/config.ts";
import { checkNode, checkVault, checkClaude, checkPaperclip, checkPort } from "./lib/checks.mjs";

const icon = { ok: "✔", warn: "⚠", fail: "✖" };
const results = [checkNode(process.version)];

let cfg = null;
try { cfg = loadConfig(); } catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  results.push({ id: "config", level: "fail", message: e.message });
}
if (cfg) {
  results.push({ id: "config", level: "ok", message: `Wurzel ${cfg.root}` });
  results.push(checkVault(cfg.vault));
  results.push(checkClaude(cfg.claudeExe, authStatus));
  results.push(await checkPaperclip(cfg.paperclipUrl));
  results.push(await checkPort(cfg.port, "API"));
  results.push(await checkPort(cfg.webPort, "Web"));
}
for (const r of results) console.log(`${icon[r.level]} ${r.id}: ${r.message}`);
process.exit(results.some((r) => r.level === "fail") ? 1 : 0);
