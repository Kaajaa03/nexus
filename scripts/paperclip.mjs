// `npm run paperclip -- setup|start|status|login`: plattformneutraler Aufruf von scripts/paperclip.sh (Windows: über WSL).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../server/src/config.ts";
import { launcher, interactive } from "./lib/pc.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "paperclip.sh");
const command = process.argv[2] ?? "start";
const distro = loadConfig().wslDistro;
const fail = (l, e) => { console.error(`${l.cmd} nicht startbar: ${e.message}${l.cmd === "wsl" ? " (WSL installiert? https://learn.microsoft.com/windows/wsl/install)" : ""}`); process.exit(1); };

try {
  const dir = loadConfig().paperclipDir ?? undefined;
  if (command === "login") {
    const i = interactive(process.platform, distro, command);
    const put = spawnSync(i.install.cmd, i.install.args, { input: fs.readFileSync(script) });
    if (put.error) fail(i.install, put.error);
    if (put.status !== 0) { console.error("Skript konnte nicht abgelegt werden."); process.exit(1); }
    const child = spawn(i.run.cmd, i.run.args, { stdio: "inherit" });
    child.on("error", (e) => fail(i.run, e));
    child.on("exit", (code) => process.exit(code ?? 1));
  } else {
    const l = launcher(process.platform, distro, command, dir);
    const child = spawn(l.cmd, l.args, { stdio: [fs.openSync(script, "r"), "inherit", "inherit"] });
    child.on("error", (e) => fail(l, e));
    child.on("exit", (code) => process.exit(code ?? 1));
  }
} catch (e) { console.error(e.message); process.exit(2); }
