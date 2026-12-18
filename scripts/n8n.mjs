// `npm run n8n`: startet n8n lokal und gesperrt (nur 127.0.0.1, ohne Telemetrie). Installation: npm install -g n8n
import { spawn } from "node:child_process";

const env = {
  ...process.env,
  N8N_LISTEN_ADDRESS: "127.0.0.1",
  N8N_HOST: "localhost",
  N8N_PORT: "5678",
  N8N_DIAGNOSTICS_ENABLED: "false",
  N8N_PERSONALIZATION_ENABLED: "false",
  N8N_VERSION_NOTIFICATIONS_ENABLED: "false",
};
const child = spawn("n8n", ["start"], { stdio: "inherit", env, shell: process.platform === "win32" });
child.on("error", (e) => {
  console.error(e.code === "ENOENT" ? "n8n fehlt: npm install -g n8n (einmalig, lokal, kostenlos für private Nutzung)" : `n8n nicht startbar: ${e.message}`);
  process.exit(1);
});
child.on("exit", (code) => {
  // Mit shell:true meldet die Windows-Shell fehlende Befehle als Exit 1/9009 statt ENOENT.
  if (code === 9009 || code === 127) console.error("n8n fehlt: npm install -g n8n (einmalig, lokal, kostenlos für private Nutzung)");
  process.exit(code ?? 1);
});
