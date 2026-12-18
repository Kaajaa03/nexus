// `npm run desktop`: Electron-Entwicklungsumgebung ausrichten (NEX-35).
// Optionaler Teil des Setups: installiert Electron in desktop/ (eigener package.json/Lock),
// fragt sonst nur nach. Windows zuerst (Hauptnutzer); auf anderen Plattformen gleich, soweit trivial.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktop = path.join(root, "desktop");

const installed = fs.existsSync(path.join(desktop, "node_modules", "electron"));
if (installed) {
  console.log("Electron ist installiert → starten mit `npm run desktop:start` (Windows: Repo-Ordner öffnen, dev-Stack läuft).");
  process.exit(0);
}

if (process.env.NEXUS_DESKTOP_SETUP === "1") {
  console.log("\n== npm install (desktop)");
  const r = spawnSync("npm install", { cwd: desktop, stdio: "inherit", shell: true });
  if (r.status !== 0) {
    console.error("npm install in desktop/ fehlgeschlagen — die Hülle bleibt optional, Web-App läuft unverändert weiter.");
    process.exit(0);
  }
  console.log("\nElectron installiert → starten mit `npm run desktop:start`.");
  process.exit(0);
}

if (process.env.NEXUS_DESKTOP_SETUP === "0") {
  console.log("Electron-Hülle übersprungen (NEXUS_DESKTOP_SETUP=0).");
  process.exit(0);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const answer = await new Promise((resolve) => rl.question("Electron-Hülle installieren? (Tray + Hotkey um die Web-App, ~90 MB, [j/N] ) ", resolve));
rl.close();
if (!/^\s*j(ah)?\s*$/i.test(answer)) {
  console.log("Übersprungen. Später: `npm run desktop` (oder NEXUS_DESKTOP_SETUP=1 bei der Automation).");
  process.exit(0);
}
const r = spawnSync("npm install", { cwd: desktop, stdio: "inherit", shell: true });
if (r.status !== 0) {
  console.error("npm install in desktop/ fehlgeschlagen — die Hülle bleibt optional, Web-App läuft unverändert weiter.");
  process.exit(0);
}
console.log("\nElectron installiert → starten mit `npm run desktop:start`.");
