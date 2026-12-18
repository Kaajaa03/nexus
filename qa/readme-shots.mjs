// README-Bilder und Tour-GIF: eigener Stack (8812/5192), Temp-Vault mit Demo-Daten, Fake-Claude-CLI, echte API.
// Ausführen: node qa/readme-shots.mjs  → docs/assets/readme/*.png und tour.gif (ffmpeg nötig, Pfad per NEXUS_FFMPEG)
import { spawn, spawnSync } from "node:child_process";
import { createConnection } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FFMPEG = process.env.NEXUS_FFMPEG || "C:/ffmpeg-master-latest-win64-gpl-shared/bin/ffmpeg.exe";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp0 = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-pw-"));
// Playwright braucht für Video sein eigenes ffmpeg; statt Download das lokale ffmpeg unter dem erwarteten Namen bereitstellen
if (process.platform === "win32" && fs.existsSync(FFMPEG)) {
  const rev = JSON.parse(fs.readFileSync(path.join(root, "qa", "node_modules", "playwright-core", "browsers.json"), "utf8")).browsers.find((b) => b.name === "ffmpeg")?.revision;
  const pwDir = path.join(tmp0, "pw"); const fd = path.join(pwDir, `ffmpeg-${rev}`); fs.mkdirSync(fd, { recursive: true });
  for (const f of fs.readdirSync(path.dirname(FFMPEG))) if (/[.](dll|exe)$/i.test(f)) fs.copyFileSync(path.join(path.dirname(FFMPEG), f), path.join(fd, f === "ffmpeg.exe" ? "ffmpeg-win64.exe" : f));
  fs.writeFileSync(path.join(fd, "INSTALLATION_COMPLETE"), "");
  process.env.PLAYWRIGHT_BROWSERS_PATH = pwDir;
}
const { chromium } = await import("playwright");
const API = 8812, WEB = 5192;
const BASE = `http://127.0.0.1:${WEB}`, A = `http://127.0.0.1:${API}`;
const out = path.join(root, "docs", "assets", "readme");
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-shots-"));

// subst-Laufwerk auf das Temp-Verzeichnis: keine Benutzerpfade im Bild
let drive = "";
if (process.platform === "win32") {
  for (const L of [..."ZYXWVUTSRQ"]) {
    if (fs.existsSync(`${L}:\\`)) continue;
    spawnSync("subst", [`${L}:`, tmp], { stdio: "ignore" });
    if (fs.existsSync(`${L}:\\`)) { drive = `${L}:`; break; }
  }
}
const R = (...p) => path.join(drive ? drive + "/" : tmp, ...p);
const vault = R("Vault");
const note = (p, body) => { fs.mkdirSync(path.dirname(path.join(vault, p)), { recursive: true }); fs.writeFileSync(path.join(vault, p), body); };

const D = 86400000, H = 3600000, T = Date.now();
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const today = ymd(T);

// ── Demo-Vault ──
note("Home.md", "# Home\n\n[[Maschine/Projekte/Website-Relaunch]] · [[Maschine/Projekte/Homelab]] · [[Maschine/Projekte/Podcast]]\n\n## Heute\n- Kontaktformular testen, danach [[Maschine/Entscheidungen/Hosting]] festhalten\n- Backup-Skript im Homelab prüfen lassen\n");
note("Maschine/Projekte/Website-Relaunch.md", "---\ntype: projekt\nstatus: aktiv\nprioritaet: hoch\ntags: [website, relaunch, design]\ncreated: 2026-10-12\nupdated: " + today + "\n---\n# Website-Relaunch\n\nNeue Seite mit statischem Generator, Start geplant in drei Wochen.\n\n- [x] Sitemap und Texte abgestimmt\n- [x] Designsystem festgelegt\n- [ ] Kontaktformular testen\n- [ ] Redirects für alte URLs anlegen\n\nHosting: [[Maschine/Entscheidungen/Hosting]]. Lernnotiz: [[Maschine/Wissen/Statische Seiten]]\n\n## Findings\n- Bilder als WebP halbieren die Ladezeit.\n");
note("Maschine/Projekte/Homelab.md", "---\ntype: projekt\nstatus: aktiv\nprioritaet: mittel\ntags: [homelab, backup, server]\ncreated: 2026-09-03\nupdated: " + today + "\n---\n# Homelab\n\nKleiner Server für Medien, Backups und Tests.\n\n- [x] Netzwerk getrennt (VLAN für Geräte)\n- [ ] Backup-Rotation dokumentieren\n- [ ] Monitoring für Festplatten einrichten\n\nSiehe [[Maschine/Entscheidungen/Backup-Strategie]] und [[Maschine/Wissen/Restic Grundlagen]].\n\n## Findings\n- Nächtliche Backups laufen stabil, Restore wurde einmal getestet.\n");
note("Maschine/Projekte/Podcast.md", "---\ntype: projekt\nstatus: aktiv\nprioritaet: niedrig\ntags: [podcast, audio]\ncreated: 2026-08-20\nupdated: " + today + "\n---\n# Podcast\n\nZweiwöchentliche Folge über Technik im Alltag.\n\n- [x] Folge 11 veröffentlicht\n- [ ] Shownotes für Folge 12 schreiben\n- [ ] Intro-Skript überarbeiten\n\nTechnik: [[Maschine/Wissen/Audio-Setup]]\n\n## Findings\n- Kürzere Intros halten die Hörer länger.\n");
note("Maschine/Entscheidungen/Hosting.md", "---\ntype: entscheidung\nstatus: fertig\ntags: [website, hosting]\ncreated: 2026-11-02\n---\n# Hosting\n\nEntscheidung: Die Seite liegt auf einem europäischen Static-Hoster, weil Deployments per Git reichen.\n\nZurück zu [[Maschine/Projekte/Website-Relaunch]]\n");
note("Maschine/Entscheidungen/Backup-Strategie.md", "---\ntype: entscheidung\nstatus: fertig\ntags: [backup, homelab]\ncreated: 2026-10-05\n---\n# Backup-Strategie\n\nEntscheidung: Nachts inkrementell mit Restic, wöchentlich eine Kopie extern, weil das Zurückspielen einfach bleibt.\n\nZurück zu [[Maschine/Projekte/Homelab]]\n");
note("Maschine/Entscheidungen/Redaktionsplan.md", "---\ntype: entscheidung\nstatus: fertig\ntags: [podcast]\ncreated: 2026-09-14\n---\n# Redaktionsplan\n\nEntscheidung: Eine Folge alle zwei Wochen, dienstags, damit die Vorbereitung planbar bleibt.\n\nZurück zu [[Maschine/Projekte/Podcast]]\n");
note("Maschine/Wissen/Statische Seiten.md", "---\ntype: wissen\ntags: [website]\n---\n# Statische Seiten\n\nStatische Seiten sind schnell, sicher und billig zu hosten. Formulare brauchen einen externen Dienst.\n\nVerwandt: [[Maschine/Projekte/Website-Relaunch]]\n");
note("Maschine/Wissen/Restic Grundlagen.md", "---\ntype: wissen\ntags: [backup]\n---\n# Restic Grundlagen\n\nRestic legt verschlüsselte, deduplizierte Snapshots an. Mit `restic check` prüft man das Repository.\n\nVerwandt: [[Maschine/Projekte/Homelab]]\n");
note("Maschine/Wissen/Audio-Setup.md", "---\ntype: wissen\ntags: [podcast, audio]\n---\n# Audio-Setup\n\nDynamisches Mikrofon, Interface mit Phantomspeisung, Aufnahme in 48 kHz.\n\nVerwandt: [[Maschine/Projekte/Podcast]]\n");
note("Maschine/Learnings/Kurze Intros.md", "---\ntype: learning\ntags: [podcast]\n---\n# Kurze Intros\n\nIntros unter 20 Sekunden werden seltener übersprungen.\n");
for (let i = 1; i <= 4; i++) {
  const d = ymd(T - i * D);
  note(`Maschine/Journal/${d}.md`, `---\ntype: journal\ncreated: ${d}\n---\n# ${d}\n\n${["Backup-Läufe der Woche gesichtet, alles grün.", "Designsystem für die Website abgeschlossen.", "Folge 11 geschnitten und veröffentlicht.", "Hosting verglichen, Entscheidung steht."][i - 1]} Weiter mit [[Maschine/Projekte/${["Homelab", "Website-Relaunch", "Podcast", "Website-Relaunch"][i - 1]}]].\n`);
}
note(`Mensch/Daily/${today}.md`, `---\ntype: daily\ncreated: ${today}\n---\n# ${today}\n\n- Kontaktformular der neuen Seite testen\n\n## Agent-Log\n- 08:12 Wochenübersicht der Projekte gelesen\n- 08:40 Notiz Hosting verlinkt\n`);

// ── Git-Repos für lokale Agent-Läufe ──
const git = (dir, ...a) => spawnSync("git", ["-C", dir, ...a], { encoding: "utf8" });
const repo = (name, files) => {
  const dir = R(name); fs.mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), c);
  git(dir, "add", "."); git(dir, "-c", "user.name=demo", "-c", "user.email=demo@example.invalid", "commit", "-qm", "Start");
  return dir;
};
const homelab = repo("homelab", { "backup.sh": "#!/bin/sh\nrestic backup /srv/data\nrestic forget --keep-daily 7 --prune\n" });
const podcast = repo("podcast", { "intro.md": "# Intro\n\nHallo und willkommen zu einer neuen Folge.\n" });
const tdir = R("transcripts", "website-relaunch");
fs.mkdirSync(path.join(tdir, "x"), { recursive: true });
for (const [nm, d] of [["homelab", homelab], ["podcast", podcast]]) {
  const f = path.join(tdir, `${nm}.jsonl`); fs.writeFileSync(f, JSON.stringify({ type: "system", cwd: d }) + "\n");
  const old = new Date(T - 2 * D); fs.utimesSync(f, old, old);
}

// ── Coach-Transkripte (viel Opus, wenige echte Prompts, ungenutzte Skills) ──
const now = new Date().toISOString();
const tl = (o) => JSON.stringify(o);
const tLines = [
  tl({ type: "user", sessionId: "demo", timestamp: now, isSidechain: false, message: { role: "user", content: "Bitte analysiere das Projekt Homelab und fasse den Stand zusammen" } }),
  tl({ type: "user", sessionId: "demo", timestamp: now, isSidechain: false, message: { role: "user", content: "Schreibe dazu eine kurze Notiz mit den offenen Punkten" } }),
  ...Array.from({ length: 30 }, () => tl({ type: "assistant", sessionId: "demo", timestamp: now, isSidechain: false, message: { model: "claude-opus-5-5", usage: { input_tokens: 5, output_tokens: 3000, cache_read_input_tokens: 1000, cache_creation_input_tokens: 10 }, content: [{ type: "tool_use", name: "Skill", input: { skill: "pdf-export" } }] } })),
  tl({ type: "assistant", sessionId: "demo", timestamp: now, isSidechain: false, message: { model: "claude-sonnet-5-5", usage: { input_tokens: 5, output_tokens: 10000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, content: [] } }),
];
fs.writeFileSync(path.join(tdir, "demo.jsonl"), tLines.join("\n"));
const sub = path.join(tdir, "demo", "subagents"); fs.mkdirSync(sub, { recursive: true });
const iso = (t) => new Date(t).toISOString();
const aLine = (ts, model, o) => tl({ type: "assistant", timestamp: iso(ts), message: { model, usage: { input_tokens: 4200, output_tokens: o, cache_read_input_tokens: 900, cache_creation_input_tokens: 60 }, content: [] } });
let sk = 0;
const einsatz = (id, agent, model, desc, ago, o) => {
  fs.writeFileSync(path.join(sub, `${id}.jsonl`), [tl({ type: "user", timestamp: iso(T - ago - 60000), message: { role: "user", content: desc } }), aLine(T - ago, model, o), aLine(T - ago + 150000, model, Math.round(o * 0.55))].join("\n"));
  fs.writeFileSync(path.join(sub, `${id}.meta.json`), JSON.stringify({ agentType: agent, description: desc, model, finished: true }));
  { const m = new Date(T - (++sk) * 45000); fs.utimesSync(path.join(sub, `${id}.jsonl`), m, m); }
};
einsatz("s-a1", "architect", "claude-opus-5-5", "Struktur der neuen Website: Seitenbaum und Navigation entwerfen", 26 * H, 5200);
einsatz("s-a2", "architect", "claude-opus-5-5", "Backup-Konzept: Rotation und externe Kopie abwägen", 3 * D, 4400);
einsatz("s-c1", "coder", "claude-sonnet-5-5", "Kontaktformular der Seite umsetzen", 20 * H, 3100);
einsatz("s-c2", "coder", "claude-sonnet-5-5", "Redirect-Liste für alte URLs erzeugen", 2 * D, 2800);
einsatz("s-c3", "coder", "claude-sonnet-5-5", "Shownotes-Vorlage für den Podcast anlegen", 6 * D, 3300);
einsatz("s-c4", "coder", "claude-sonnet-5-5", "Skript zum Prüfen der Festplatten-Gesundheit", 12 * D, 2600);
const adir = R("agents"); fs.mkdirSync(adir, { recursive: true });
fs.writeFileSync(path.join(adir, "coder.md"), "---\nname: coder\ndescription: Setzt klar umrissene Code-Aufgaben um\nmodel: sonnet\ntools: Read, Edit, Bash\n---\nText\n");
fs.writeFileSync(path.join(adir, "architect.md"), "---\nname: architect\ndescription: Architektur und schwieriges Debugging\nmodel: opus\ntools: Read, Grep\n---\nText\n");
const sdir = R("skills"); for (const s of ["pdf-export", "vault-lint", "release-notes", "meeting-summary", "code-review", "image-resize"]) fs.mkdirSync(path.join(sdir, s), { recursive: true });
fs.writeFileSync(path.join(sdir, "pdf-export", "SKILL.md"), "---\nname: pdf-export\ndescription: Exportiert Berichte als PDF Datei.\n---\nDemo\n");
fs.writeFileSync(path.join(sdir, "vault-lint", "SKILL.md"), "---\nname: vault-lint\ndescription: Prüft den Vault auf kaputte Links und verwaiste Notizen.\n---\nDemo\n");

// ── Fake-Claude-CLI: stream-json für Agent-Läufe, sonst kurze Antwort aus stdin ──
const fdir = R("fakeclaude"); fs.mkdirSync(fdir, { recursive: true });
fs.writeFileSync(path.join(fdir, "fake.mjs"), `import fs from "node:fs";
if (process.argv.includes("auth")) { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
if (process.argv.includes("stream-json")) {
  const out = (o) => console.log(JSON.stringify(o));
  out({ type: "system", subtype: "init", session_id: "demo-" + process.pid });
  let first = !process.argv.includes("--resume");
  const slow = /podcast$/.test(process.cwd().replace(/[\\\\/]+$/, ""));
  const { createInterface } = await import("node:readline");
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    if (first) {
      first = false;
      out({ type: "assistant", message: { content: [{ type: "text", text: slow ? "Ich lese zuerst das Intro." : "Ich lese zuerst das Backup-Skript und prüfe, was bei Fehlern passiert." }] } });
      const f = process.cwd() + (slow ? "/intro.md" : "/backup.sh");
      out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t0", name: "Read", input: { file_path: f } }] } });
      out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t0", content: "..." }] } });
      if (slow) { await new Promise((r) => setTimeout(r, 900000)); process.exit(0); }
      await new Promise((r) => setTimeout(r, 800));
      out({ type: "assistant", message: { content: [{ type: "text", text: "Das Skript bricht bei einem Fehler von restic nicht ab. Ich ergänze Fehlerbehandlung und eine Prüfung am Ende." }] } });
      fs.writeFileSync("backup.sh", "#!/bin/sh\\nset -eu\\n\\nrestic backup /srv/data || { echo \\"Backup fehlgeschlagen\\" >&2; exit 1; }\\nrestic forget --keep-daily 7 --prune\\nrestic check --read-data-subset=5%\\necho \\"Backup ok\\"\\n");
      out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Edit", input: { file_path: f } }] } });
      out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "Datei geändert" }] } });
      out({ type: "result", result: "backup.sh abgesichert: Abbruch bei restic-Fehler (set -eu), Meldung mit Exit-Code 1, danach eine Stichproben-Prüfung des Repositories. Geprüft: Skript läuft im Trockenlauf durch. Offen: Benachrichtigung per Mail bei Fehlern.", is_error: false, num_turns: 6, duration_ms: 38400, total_cost_usd: 0.0412 });
    } else {
      const antwort = "Ja, im Trockenlauf geprüft: Bei einem erzwungenen restic-Fehler endet das Skript mit Exit-Code 1 und der Meldung. Offen bleibt die Benachrichtigung per Mail.";
      out({ type: "assistant", message: { content: [{ type: "text", text: antwort }] } });
      out({ type: "result", result: antwort, is_error: false, num_turns: 1, duration_ms: 2100, total_cost_usd: 0.004 });
    }
  }
  process.exit(0);
}
const input = fs.readFileSync(0, "utf8");
console.log("Die Notiz sagt: Nachts inkrementell mit Restic [1]. Grund: Zurückspielen bleibt einfach [1]. (Eingabe " + input.length + " Zeichen)");
`);
fs.writeFileSync(path.join(fdir, "fake-claude.cmd"), '@node "%~dp0fake.mjs" %*\r\n');
fs.writeFileSync(path.join(fdir, "fake-claude"), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });

// ── Demo-Aufgaben direkt im dataDir ──
const dataDir = R("data"); fs.mkdirSync(dataDir, { recursive: true });
let n = 0;
const st = (...items) => items.map(([title, done]) => ({ id: `st-${++n}`, title, done }));
const task = (id, title, status, extra = {}) => ({ id, title, status, created: T - 4 * D, updated: T - 2 * H, origin: { runId: "manuell", source: "", quote: "" }, assignee: "Nutzer", ...extra });
const tasks = [
  task("t-form", "Kontaktformular der neuen Seite testen", "offen", { prio: "hoch", due: ymd(T + D), project: "Website-Relaunch", steps: st(["Formular mit gültigen Daten absenden", true], ["Fehlermeldungen bei leeren Feldern prüfen", true], ["Eingang der Mail kontrollieren", false], ["Mobile Ansicht ansehen", false]), description: "Vor dem Start einmal komplett durchspielen." }),
  task("t-redirect", "Redirects für alte URLs anlegen", "offen", { prio: "mittel", due: ymd(T + 4 * D), project: "Website-Relaunch", steps: st(["Alte URLs exportieren", true], ["Zuordnung in Tabelle pflegen", false], ["Weiterleitungen testen", false]) }),
  task("t-hosting", "Entscheidung zum Hosting festhalten", "offen", { prio: "hoch", due: ymd(T - D), project: "Website-Relaunch", created: T - 6 * D }),
  task("t-rotation", "Backup-Rotation dokumentieren", "offen", { prio: "mittel", due: ymd(T + 3 * D), repeat: "wöchentlich", project: "Homelab", steps: st(["Aufbewahrungsfristen auflisten", false], ["Restore-Ablauf beschreiben", false]) }),
  task("t-smart", "Monitoring für Festplatten einrichten", "offen", { prio: "niedrig", project: "Homelab" }),
  task("t-shownotes", "Shownotes für Folge 12 schreiben", "offen", { prio: "niedrig", due: ymd(T + 6 * D), project: "Podcast", steps: st(["Kapitelmarken setzen", true], ["Links sammeln", false], ["Text schreiben", false]) }),
  task("t-domains", "Domain-Verlängerungen prüfen", "offen", { prio: "mittel", due: ymd(T + 12 * D), repeat: "monatlich" }),
  task("t-vlan", "Netzwerk-Segmentierung ins Wiki übernehmen", "erledigt", { project: "Homelab", created: T - 6 * D, updated: T - 5 * H, doneAt: T - 5 * H, evidence: "Seite im Wiki angelegt, Skizze angehängt.", prio: "mittel" }),
  task("t-design", "Designsystem der Seite festlegen", "erledigt", { project: "Website-Relaunch", created: T - 7 * D, updated: T - 1 * D, doneAt: T - 1 * D, evidence: "Farben, Schriften und Abstände in der Notiz Designsystem.", prio: "hoch" }),
  task("t-folge11", "Folge 11 veröffentlichen", "erledigt", { project: "Podcast", created: T - 5 * D, updated: T - 3 * D, doneAt: T - 3 * D, evidence: "Folge ist live, Link im Journal.", prio: "mittel" }),
  task("t-sitemap", "Sitemap abstimmen", "erledigt", { project: "Website-Relaunch", created: T - 8 * D, updated: T - 2 * D, doneAt: T - 2 * D, evidence: "Freigabe per Mail erhalten.", prio: "mittel" }),
];
fs.writeFileSync(path.join(dataDir, "tasks.json"), JSON.stringify(tasks));

const env = { ...process.env, NEXUS_PORT: String(API), NEXUS_WEB_PORT: String(WEB), NEXUS_VAULT: vault, NEXUS_DATA: dataDir, PAPERCLIP_URL: "http://127.0.0.1:1", NEXUS_PAPERCLIP_START: "", NEXUS_ADO_ORG: "", NEXUS_ADO_PROJECT: "", NEXUS_ADO_TOKEN: "", NEXUS_ADO_PIPELINES: "", NEXUS_GITHUB_TOKEN: "", NEXUS_MCP_GITHUB_CMD: "", NEXUS_VAULT_WRITE: "1", NEXUS_N8N_URL: "http://127.0.0.1:5699", N8N_API_KEY: "", NEXUS_TRANSCRIPTS_DIR: R("transcripts"), NEXUS_SKILLS_DIR: sdir, NEXUS_CLAUDE_AGENTS_DIR: adir, NEXUS_CLAUDE_EXE: path.join(fdir, process.platform === "win32" ? "fake-claude.cmd" : "fake-claude") };
const busy = (port) => new Promise((r) => { const s = createConnection(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); r(true); }); s.once("error", () => r(false)); });
const cleanupDrive = () => { if (drive) spawnSync("subst", [drive, "/D"], { stdio: "ignore" }); };
if ((await busy(API)) || (await busy(WEB))) { console.log(`FAIL Port ${API}/${WEB} belegt`); cleanupDrive(); process.exit(1); }

// dev.mjs startet Vite ohne --bypass-lock; läuft schon ein Vite für das Projekt (Dev-Server), bräche er ab. Deshalb API und Web direkt starten.
const senv = { ...env, NEXUS_API: A };
const kids = [spawn("npm run dev", { cwd: path.join(root, "server"), env: senv, shell: true, stdio: "ignore", detached: process.platform !== "win32" }), spawn("npx vite --bypass-lock", { cwd: path.join(root, "web"), env: senv, shell: true, stdio: "ignore", detached: process.platform !== "win32" })];
const kill = () => {
  for (const k of kids) {
    if (!k.pid) continue;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(k.pid), "/T", "/F"], { stdio: "ignore" });
    else { try { process.kill(-k.pid, "SIGTERM"); } catch { /* schon tot */ } }
  }
  cleanupDrive();
};
process.on("exit", kill);
const up = async () => { for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) return true; } catch { /* warten */ } await new Promise((r) => setTimeout(r, 1000)); } return false; };
if (!(await up())) { console.log("FAIL Stack startet nicht"); kill(); process.exit(1); }

const api = async (method, p, body) => { const r = await fetch(A + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return r.json().catch(() => ({})); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await fn(); if (v) return v; } catch { /* weiter */ } await sleep(300); } return null; };
const taskState = async (id) => (await api("GET", "/api/tasks")).find((t) => t.id === id)?.work?.state;

// Agent-Lauf 1 (fertig → Prüfen), Agent-Lauf 2 (bleibt „läuft“ für die Halle)
const t1 = await api("POST", "/api/tasks", { title: "Homelab: Backup-Skript auf Fehlerbehandlung prüfen", description: "backup.sh soll bei einem Fehler von restic abbrechen und das melden.", dispatch: false, prio: "hoch", due: today, project: "Homelab" });
const s1 = await api("POST", `/api/tasks/${t1.id}/start`, { agent: "coder", cwd: homelab });
console.log("start 1:", s1.error ?? s1.work?.state);
const t2 = await api("POST", "/api/tasks", { title: "Podcast: Intro-Skript überarbeiten", description: "Intro auf unter 20 Sekunden kürzen.", dispatch: false, prio: "mittel", project: "Podcast" });
const s2 = await api("POST", `/api/tasks/${t2.id}/start`, { agent: "architect", cwd: podcast });
console.log("start 2:", s2.error ?? s2.work?.state);
if (!(await waitFor(async () => (await taskState(t1.id)) === "fertig"))) { console.log("FAIL Lauf 1 wird nicht fertig"); kill(); process.exit(1); }

// Automationen
const autos = [
  { name: "Morgenbriefing", enabled: true, trigger: { type: "daily", at: "08:30" }, steps: [{ type: "ask", question: "Was hat sich zuletzt geändert und was ist offen?", retries: 1 }, { type: "approve", message: "Briefing als Notiz ablegen?" }, { type: "note", path: "Briefings/{{date}} Briefing.md", template: "# Briefing {{date}}\n\n{{answer}}\n" }] },
  { name: "Wochenrückblick Vault", enabled: true, trigger: { type: "manual" }, steps: [{ type: "ask", question: "Was wurde diese Woche erledigt?" }, { type: "approve", message: "Rückblick als Notiz ablegen?" }, { type: "note", path: "Rückblicke/{{date}}.md", template: "# Rückblick {{date}}\n\n{{answer}}\n" }] },
  { name: "Backup-Wächter", enabled: false, trigger: { type: "interval", everyMinutes: 1440 }, steps: [{ type: "task", title: "Backup-Protokoll der letzten Nacht ansehen" }] },
];
const saved = [];
for (const a of autos) saved.push(await api("PUT", "/api/automations", a));
await api("POST", `/api/automations/${saved[0].id}/run`, { ignoreOff: true });
await sleep(1500);

// ── Screenshots ──
const browser = await chromium.launch({ channel: "msedge" });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
const pg = await ctx.newPage();
const errs = [];
pg.on("pageerror", (e) => errs.push(String(e)));
const loading = () => pg.evaluate(() => /lädt\s*(…|\.\.\.)|wird geladen/i.test(document.body.innerText));
const settle = async (ms = 700) => { await waitFor(async () => !(await loading()), 15000); await pg.waitForTimeout(ms); };
const shot = async (name, opt = {}) => { await settle(); await pg.screenshot({ path: path.join(out, name), ...opt }); console.log("OK", name, (await loading()) ? "(lädt noch!)" : ""); };
const tab = async (label) => { await pg.locator("nav.tabs button", { hasText: new RegExp(`^${label}$`) }).click(); };

await pg.goto(BASE + "/");
await pg.waitForSelector(".ha");
await pg.waitForTimeout(3500);
await shot("halle.png");

await pg.keyboard.press("Control+k");
await pg.waitForSelector(".np-sug li");
await pg.keyboard.type("Kontaktformular", { delay: 40 });
await pg.locator(".np-sug li", { hasText: "Aufgabe:" }).first().waitFor({ timeout: 8000 });
await pg.waitForTimeout(500);
await shot("befehlszeile.png");
await pg.keyboard.press("Escape");
await pg.keyboard.press("Control+a");
await pg.keyboard.press("Delete");
await pg.evaluate(() => document.activeElement?.blur());

await pg.keyboard.press("?");
await pg.getByRole("dialog", { name: "Tastenkürzel" }).waitFor({ timeout: 5000 });
await shot("shortcuts.png");
await pg.keyboard.press("Escape");

await tab("Arbeit");
await pg.waitForSelector(".np-ab-card");
await pg.waitForTimeout(1200);
await pg.locator(".np-ab-filter").scrollIntoViewIfNeeded();
await pg.evaluate(() => { const f = document.querySelector(".np-ab-filter"); window.scrollTo(0, f.getBoundingClientRect().top + window.scrollY - 90); });
await shot("arbeit.png");

const input = pg.getByLabel("Neue Aufgabe");
await input.fill("Backup prüfen !hoch bis freitag wöchentlich");
await pg.locator(".np-qa-prev").waitFor({ timeout: 5000 });
await pg.waitForTimeout(500);
const box = await pg.locator(".tk-add").boundingBox();
const pad = 12;
await shot("quickadd.png", { clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: Math.min(1600 - Math.max(0, box.x - pad), box.width + 2 * pad), height: box.height + 2 * pad } });
await input.fill("");

await pg.locator(".np-ab-card", { hasText: "Backup-Skript auf Fehlerbehandlung prüfen" }).first().click();
await pg.waitForSelector(".np-rv", { timeout: 10000 });
await pg.getByLabel("Ergebnis gelesen").check().catch(() => {});
await pg.locator(".np-ab-detail .btn", { hasText: "Änderungen ansehen" }).click().catch(() => {});
await pg.waitForSelector(".np-wk-diff pre", { timeout: 8000 }).catch(() => {});
await pg.locator(".np-rv").scrollIntoViewIfNeeded().catch(() => {});
await shot("arbeit-review.png");

await tab("Wissen");
await pg.waitForTimeout(1500);
await shot("wissen.png");
await tab("Automationen");
await pg.waitForSelector(".au-grid");
await pg.waitForTimeout(1200);
await shot("automationen.png");
await tab("Verlauf");
await pg.waitForSelector(".np-vl-day h2");
await pg.waitForSelector('section[aria-label="Wochenrückblick"]');
await pg.waitForTimeout(1000);
await shot("verlauf.png");
await tab("Coach");
await pg.waitForTimeout(2200);
await shot("coach.png");
await ctx.close();
if (errs.length) console.log("pageerror:", errs.slice(0, 3));

// ── Tour-GIF ──
const vdir = path.join(tmp, "video"); fs.mkdirSync(vdir, { recursive: true });
const vctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, recordVideo: { dir: vdir, size: { width: 1280, height: 720 } } });
const vp = await vctx.newPage();
const pause = (ms = 1200) => vp.waitForTimeout(ms);
await vp.goto(BASE + "/");
await vp.waitForSelector(".ha");
await vp.waitForTimeout(2500);
await vp.keyboard.press("Control+k");
await vp.waitForSelector(".np-sug li");
await pause(500);
await vp.keyboard.type("Kontaktformular", { delay: 90 });
const hit = vp.locator(".np-sug li", { hasText: "Aufgabe:" }).first();
await hit.waitFor({ timeout: 8000 });
await pause(1300);
await hit.click();
await vp.waitForSelector(".np-ab-detail .np-ab-d h2");
await pause(1500);
const vin = vp.getByLabel("Neue Aufgabe");
await vin.click();
await vin.pressSequentially("Backup prüfen !hoch bis freitag wöchentlich", { delay: 55 });
await vp.locator(".np-qa-prev").waitFor({ timeout: 5000 });
await pause(2000);
await vin.fill("");
await vp.locator("nav.tabs button", { hasText: /^Verlauf$/ }).click();
await vp.waitForSelector('section[aria-label="Wochenrückblick"]');
await pause(1800);
await vp.locator("nav.tabs button", { hasText: /^Coach$/ }).click();
await pause(2200);
const vid = vp.video();
await vctx.close();
const webm = await vid.path();
await browser.close();

const gif = path.join(out, "tour.gif");
const pal = path.join(tmp, "palette.png");
// hqdn3d + mpdecimate: Video-Rauschen weg, stehende Bilder werden zu langen Frames (hält das GIF unter ~4 MB)
const vf = "fps=12,hqdn3d=8:6:14:12,mpdecimate=hi=2048:lo=1024:frac=1,scale=1280:-1:flags=lanczos";
let r = spawnSync(FFMPEG, ["-y", "-i", webm, "-vf", `${vf},palettegen=max_colors=48:stats_mode=diff`, pal], { encoding: "utf8" });
if (r.status === 0) r = spawnSync(FFMPEG, ["-y", "-i", webm, "-i", pal, "-lavfi", `${vf}[x];[x][1:v]paletteuse=dither=none:diff_mode=rectangle`, "-fps_mode", "vfr", gif], { encoding: "utf8" });
console.log(r.status === 0 ? `OK tour.gif ${(fs.statSync(gif).size / 1048576).toFixed(2)} MB` : "FAIL ffmpeg " + (r.stderr ?? "").slice(-300));

await api("POST", `/api/tasks/${t2.id}/cancel`);
kill();
console.log("FERTIG");
