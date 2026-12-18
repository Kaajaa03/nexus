// `npm run setup`: Config anlegen (nie überschreiben), Abhängigkeiten installieren, Doctor ausführen.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureConfig } from "./lib/proc.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
try {
  console.log(`nexus.config.json: ${ensureConfig(root)}`);
} catch (e) {
  console.error(`Setup bricht ab: ${e.message}`);
  process.exit(1);
}
for (const dir of ["server", "web"]) {
  console.log(`\n== npm ci (${dir})`);
  const r = spawnSync("npm ci", { cwd: path.join(root, dir), stdio: "inherit", shell: true });
  if (r.status !== 0) {
    console.error(`npm ci in ${dir} fehlgeschlagen (Exit ${r.status}). Oben steht die Ursache; häufig: kein Netz, package-lock.json fehlt oder npm nicht im PATH.`);
    process.exit(1);
  }
}
console.log("\n== desktop (optional)");
spawnSync("node scripts/desktop.mjs", { cwd: root, stdio: "inherit", shell: true });
console.log("\n== doctor");
const doc = spawnSync("node scripts/doctor.mjs", { cwd: root, stdio: "inherit", shell: true });
process.exit(doc.status ?? 1);
