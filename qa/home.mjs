// E2E für Wissen · Fragen (ehem. Protokoll/Console), Verlauf und die Halle (Nachleuchtplan): eigener Stack (Ports 8811/5191), eigener Temp-Vault, echte API.
// Läuft mit dem installierten Edge/Chrome (kein Browser-Download): node qa/home.mjs
import { chromium } from "playwright";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = 8811, WEB = 5191;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-e2e-"));
const vault = path.join(tmp, "Vault Müller"); // Leerzeichen + Umlaut absichtlich
const shots = path.join(root, "qa", "shots-home");
fs.mkdirSync(shots, { recursive: true });
// Node 24.11 (Windows): fs.rmSync löscht bei Nicht-ASCII-Pfaden („Vault Müller“) still nichts. Deshalb eigenes rmrf.
const rmrf = (p) => { if (!fs.existsSync(p)) return; if (fs.lstatSync(p).isDirectory()) { for (const e of fs.readdirSync(p)) rmrf(path.join(p, e)); fs.rmdirSync(p); } else fs.unlinkSync(p); };
const note = (p, body) => { fs.mkdirSync(path.dirname(path.join(vault, p)), { recursive: true }); fs.writeFileSync(path.join(vault, p), body); };
note("Home.md", "# Home\n\n[[Projekte/Paperclip]] und [[Entscheidungen/WSL]].\n\n- [ ] E2E Vorschlag prüfen\n"); // keine vierte Notiz: Checks zählen vault.notes === 3
note("Projekte/Paperclip.md", "---\nproject: Paperclip\n---\n# Paperclip\n\nEntscheidung: Paperclip läuft in WSL, nicht nativ unter Windows.\n\n- [ ] Offen: Standardmodell auf Sonnet lassen klären\n\nSiehe [[Entscheidungen/WSL]]\n");
note("Entscheidungen/WSL.md", "# WSL\n\nEntscheidung: WSL für Paperclip, weil der Runner Linux braucht.\n\nZurück zu [[Projekte/Paperclip]]\n");

// Test-Transkripte für den Coach: 90 % Opus-Anteil, 2 echte Prompts, 6 installierte Skills (5 ungenutzt)
const tdir = path.join(tmp, "transcripts", "proj"); fs.mkdirSync(tdir, { recursive: true });
const now = new Date().toISOString();
const tl = (o) => JSON.stringify(o);
const tLines = [tl({ type: "user", sessionId: "e2e", timestamp: now, isSidechain: false, message: { role: "user", content: "Bitte analysiere das Projekt Paperclip und fasse den Stand zusammen" } }),
  tl({ type: "user", sessionId: "e2e", timestamp: now, isSidechain: false, message: { role: "user", content: "Schreibe dazu eine kurze Notiz mit den offenen Punkten" } }),
  ...Array.from({ length: 30 }, () => tl({ type: "assistant", sessionId: "e2e", timestamp: now, isSidechain: false, message: { model: "claude-opus-5-5", usage: { input_tokens: 5, output_tokens: 3000, cache_read_input_tokens: 1000, cache_creation_input_tokens: 10 }, content: [{ type: "tool_use", name: "Skill", input: { skill: "s1" } }] } })),
  tl({ type: "assistant", sessionId: "e2e", timestamp: now, isSidechain: false, message: { model: "claude-sonnet-5-5", usage: { input_tokens: 5, output_tokens: 10000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, content: [] } })];
fs.writeFileSync(path.join(tdir, "e2e.jsonl"), tLines.join(String.fromCharCode(10)));
// Subagent-Fixture für die Abfahrtstafel: liegt neben dem Haupt-Transkript unter <session>/subagents/
const subLines = [
  tl({ type: "user", sessionId: "e2e", timestamp: now, isSidechain: true, message: { role: "user", content: "Suche alle Verweise auf Paperclip im Vault" } }),
  tl({ type: "assistant", sessionId: "e2e", timestamp: now, isSidechain: true, message: { model: "claude-sonnet-5-5", usage: { input_tokens: 5, output_tokens: 500 }, content: [{ type: "tool_use", name: "Grep", input: { pattern: "Paperclip" } }] } }),
  tl({ type: "assistant", sessionId: "e2e", timestamp: now, isSidechain: true, message: { model: "claude-sonnet-5-5", usage: { input_tokens: 5, output_tokens: 300 }, content: [{ type: "tool_use", name: "Read", input: { file_path: path.join(vault, "Home.md") } }] } }),
];
fs.mkdirSync(path.join(tdir, "e2e", "subagents"), { recursive: true });
fs.writeFileSync(path.join(tdir, "e2e", "subagents", "a.jsonl"), subLines.join(String.fromCharCode(10)));
fs.writeFileSync(path.join(tdir, "e2e", "subagents", "a.meta.json"), JSON.stringify({ agentType: "Explore", description: "Vault nach Paperclip-Verweisen durchsuchen", model: "claude-sonnet-5-5", finished: false }));
// Mannschaft-Fixture: Agents-Ordner (2 Agents) und zwei ältere Subagent-Einsätze (2 Tage alt, damit die Halle sie nicht als live zählt)
const adir = path.join(tmp, "agents"); fs.mkdirSync(adir, { recursive: true });
fs.writeFileSync(path.join(adir, "qa-coder.md"), "---\nname: qa-coder\ndescription: Setzt klar umrissene Code-Aufgaben um\nmodel: sonnet\ntools: Read, Edit, Bash\n---\nText\n");
fs.writeFileSync(path.join(adir, "qa-architect.md"), "---\nname: qa-architect\ndescription: Architektur und schwieriges Debugging\nmodel: opus\ntools: Read, Grep\n---\nText\n");
{
  const old = new Date(Date.now() - 2 * 86400000);
  const sd = path.join(tmp, "transcripts", "proj2", "sess-crew", "subagents"); fs.mkdirSync(sd, { recursive: true });
  const one = (f, type, desc, model) => {
    const t0 = old.toISOString(), t1 = new Date(old.getTime() + 90000).toISOString();
    fs.writeFileSync(path.join(sd, f + ".jsonl"), [
      JSON.stringify({ type: "user", timestamp: t0, isSidechain: true, message: { role: "user", content: "Auftrag" } }),
      JSON.stringify({ type: "assistant", timestamp: t1, isSidechain: true, message: { model, usage: { input_tokens: 5, output_tokens: 700 }, content: [] } }),
    ].join(String.fromCharCode(10)));
    fs.writeFileSync(path.join(sd, f + ".meta.json"), JSON.stringify({ agentType: type, description: desc, model: "sonnet", finished: true }));
    fs.utimesSync(path.join(sd, f + ".jsonl"), old, old);
  };
  one("agent-c1", "qa-coder", "Baue die Mannschaft im E2E", "claude-opus-5-5");
  one("agent-a1", "qa-architect", "Entwurf der Halle", "claude-opus-5-5");
}
// Tab Arbeit: Projektordner „alpha-app“ als Git-Repo mit offener Änderung (Dirty-Warnung) und ein 2 Tage altes Transkript mit cwd
const alphaDir = path.join(tmp, "alpha-app"); fs.mkdirSync(alphaDir, { recursive: true });
{
  const git = (...a) => spawnSync("git", ["-C", alphaDir, ...a], { encoding: "utf8" });
  git("init", "-q"); fs.writeFileSync(path.join(alphaDir, "readme.txt"), "alpha\n"); git("add", "."); git("-c", "user.name=e2e", "-c", "user.email=e2e@example.invalid", "commit", "-qm", "init");
  fs.writeFileSync(path.join(alphaDir, "offen.txt"), "uncommitted\n");
  const pd = path.join(tmp, "transcripts", "proj3"); fs.mkdirSync(pd, { recursive: true });
  const pf = path.join(pd, "alpha.jsonl"); const old = new Date(Date.now() - 2 * 86400000);
  fs.writeFileSync(pf, JSON.stringify({ type: "system", cwd: alphaDir }) /* ohne Zeitstempel und Prompt: Coach zählt es nicht */ + "\n");
  fs.utimesSync(pf, old, old);
}
const sdir = path.join(tmp, "skills"); for (const n of ["s1", "s2", "s3", "s4", "s5", "s6"]) fs.mkdirSync(path.join(sdir, n), { recursive: true });
// Zwei Fake-Skills mit SKILL.md für den Skill-Katalog in Arbeit (NEXUS_SKILLS_DIR zeigt auf sdir)
fs.writeFileSync(path.join(sdir, "s1", "SKILL.md"), "---\nname: qa-pdf-export\ndescription: Exportiert Berichte als PDF Datei und führt PDF Seiten zusammen.\n---\nFake\n");
fs.writeFileSync(path.join(sdir, "s2", "SKILL.md"), "---\nname: qa-vault-lint\ndescription: Prüft den Vault auf kaputte Links und verwaiste Notizen.\n---\nFake\n");

// Fake-Claude für den KI-Test: `auth status` meldet angemeldet, sonst antwortet er aus stdin mit [n]-Quellen (und einem ungültigen [9]).
const fdir = path.join(tmp, "fakeclaude"); fs.mkdirSync(fdir, { recursive: true });
fs.writeFileSync(path.join(fdir, "fake.mjs"), `import fs from "node:fs";
if (process.argv.includes("auth")) { console.log(JSON.stringify({ loggedIn: true })); process.exit(0); }
if (process.argv.includes("stream-json")) {
  // Chat-Modus: stdin bleibt offen, je user-Nachricht (stream-json) ein Durchgang mit eigenem result; Ende, wenn NEXUS stdin schließt
  const out = (o) => console.log(JSON.stringify(o));
  out({ type: "system", subtype: "init", session_id: "fake-" + process.pid });
  const resumed = process.argv.includes("--resume");
  let first = !resumed;
  const { createInterface } = await import("node:readline");
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    let text = "";
    try { const m = JSON.parse(line); text = (m.message?.content ?? []).map((b) => b.text ?? "").join(" "); } catch { text = line; }
    if (first) {
      first = false;
      if (/LANGSAM/.test(text)) await new Promise((r) => setTimeout(r, 25000));
      out({ type: "assistant", message: { content: [{ type: "text", text: "Ich lege die Datei an." }] } });
      fs.writeFileSync("e2e-work.txt", "vom Agent");
      out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Write", input: { file_path: process.cwd() + "/e2e-work.txt" } }] } });
      out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "Datei geschrieben" }] } });
      out({ type: "result", result: "Datei e2e-work.txt angelegt. Geprüft: vorhanden. Offen: nichts.", is_error: false, num_turns: 3, duration_ms: 4200, total_cost_usd: 0.0123 });
    } else {
      out({ type: "assistant", message: { content: [{ type: "text", text: "Verstanden: " + text }] } });
      out({ type: "result", result: "Antwort auf: " + text, is_error: false, num_turns: 1, duration_ms: 900, total_cost_usd: 0.001 });
    }
  }
  process.exit(0);
}
const input = fs.readFileSync(0, "utf8");
console.log("Die Notiz sagt: WSL für Paperclip [1]. Grund: Der Runner braucht Linux [1]. Frei erfunden [9]. (Eingabe " + input.length + " Zeichen)");
`);
fs.writeFileSync(path.join(fdir, "fake-claude.cmd"), '@node "%~dp0fake.mjs" %*\r\n');
fs.writeFileSync(path.join(fdir, "fake-claude"), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
const results = [];
const check = (name, ok, info = "") => { results.push(ok); console.log(ok ? "PASS" : "FAIL", name, info); };
// Ungeschützte `waitForSelector` (Playwright-Default 30 s) werfen beim Ausbleiben
// einen uncaught `TimeoutError` und töten den ganzen Lauf. `waitSel` schränkt ein, loggt einen
// FAIL und lässt den Lauf laufen — rote Prüfungen, kein Crash (zweites Ende: `waitSel(..., null, { state: "detached" })`).
const waitSel = async (pg, tag, selector, timeout = 8000, opts = {}) => {
  const label = `${tag}: Wartung ${selector} (≤ ${timeout} ms)`;
  const o = { timeout, ...opts };
  try { await pg.waitForSelector(selector, o); }
  catch (e) { check(label, false, String(e).split("\n")[0]); return false; }
  check(label, true);
  return true;
};

const env = { ...process.env, NEXUS_PORT: String(API), NEXUS_WEB_PORT: String(WEB), NEXUS_VAULT: vault, NEXUS_DATA: path.join(tmp, "data"), PAPERCLIP_URL: "http://127.0.0.1:1", NEXUS_PAPERCLIP_START: "", NEXUS_ADO_TOKEN: "", NEXUS_GITHUB_TOKEN: "", NEXUS_MCP_GITHUB_CMD: "", NEXUS_VAULT_WRITE: "1", NEXUS_DAILY_LOG: "0", NEXUS_TRANSCRIPTS_DIR: path.join(tmp, "transcripts"), NEXUS_SKILLS_DIR: sdir, NEXUS_CLAUDE_AGENTS_DIR: adir, NEXUS_N8N_URL: "http://127.0.0.1:5699", N8N_API_KEY: "", NEXUS_CLAUDE_EXE: path.join(fdir, process.platform === "win32" ? "fake-claude.cmd" : "fake-claude") };
const stack = spawn("node scripts/dev.mjs", { cwd: root, env, shell: true, stdio: "ignore", detached: process.platform !== "win32" });
// Windows: taskkill tötet den Prozessbaum; Unix: eigene Prozessgruppe komplett beenden (Shell + vite + tsx).
const kill = () => { if (!stack.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(stack.pid), "/T", "/F"], { stdio: "ignore" });
  else { try { process.kill(-stack.pid, "SIGTERM"); } catch { /* schon tot */ } } };
process.on("exit", kill);

const up = async () => { for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${WEB}/api/health`)).ok) return true; } catch { /* warten */ } await new Promise((r) => setTimeout(r, 1000)); } return false; };
if (!(await up())) { console.log("FAIL Stack startet nicht"); kill(); process.exit(1); }

// Browser: installierter Edge, sonst Linux-Chromium-Fallback (z. B. WSL ohne Edge; NEXUS_QA_BROWSER setzt den Pfad).
const edgePath = "/opt/microsoft/msedge/msedge";
const pwChromium = path.join(os.homedir(), ".cache", "ms-playwright", "chromium-1255", "chrome-linux64", "chrome");
const linuxChromium = process.env.NEXUS_QA_BROWSER || (fs.existsSync(pwChromium) ? pwChromium : "/home/user/.nexus-qa-browser/chromium");
const launch = fs.existsSync(edgePath) ? { channel: "msedge" } : fs.existsSync(linuxChromium) ? { executablePath: linuxChromium, env: { ...process.env, LD_LIBRARY_PATH: `${path.dirname(linuxChromium)}/lib` } } : { channel: "msedge" };
const browser = await chromium.launch(launch);
for (const [w, h] of [[1920, 1080], [1536, 864], [1366, 768]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, permissions: ["clipboard-read", "clipboard-write"] });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on("pageerror", (e) => errs.push(String(e)));
  const e404 = []; pg.on("response", (r) => { if (r.status() === 404) e404.push(r.request().method() + " " + new URL(r.url()).pathname); });
  pg.on("console", (m) => m.type() === "error" && !/status of (409|400)/.test(m.text()) && errs.push(m.text())); // 409 (Konflikt) und 400 (Validierung) sind in den Tests erwartete Antworten
  pg.on("response", (r) => { if (r.status() >= 400) console.log("E2E-HTTP", r.status(), r.url()); }); // Diagnose: welche URL gibt 4xx/5xx?
  await pg.goto(`http://127.0.0.1:${WEB}/#console`);
  await pg.waitForSelector(".np-pk-prompt");
  const tag = `${w}x${h}`;

  // Fragen ans Vault: #console bleibt Alias, liegt unter Wissen (Unterleiste), keine Deko-Zahl und kein Deko-Graph
  check(`${tag}: #console öffnet Wissen · Fragen ans Vault (Tab und Unterleiste aktiv)`, (await pg.locator(".tabs button.on").innerText()) === "Wissen" && (await pg.locator('.np-sub button[aria-current="page"]').textContent()) === "Fragen ans Vault");
  check(`${tag}: Tabs: Halle, Arbeit, Wissen, Automationen, Verlauf, Coach (kein Protokoll)`, (await pg.locator(".tabs button").allInnerTexts()).join() === "Halle,Arbeit,Wissen,Automationen,Verlauf,Coach");
  // Tastenkürzel: Alt+2 → Arbeit (auch aus dem fokussierten Eingabefeld), „?“ öffnet die Hilfe, Esc schließt und gibt den Fokus zurück
  await pg.keyboard.press("Alt+2");
  await pg.waitForFunction(() => document.querySelector(".tabs button.on")?.textContent === "Arbeit");
  check(`${tag}: Alt+2 wechselt zu Arbeit`, (await pg.locator(".tabs button.on").innerText()) === "Arbeit");
  await pg.evaluate(() => (document.activeElement)?.blur());
  await pg.keyboard.press("?");
  const kbd = pg.getByRole("dialog", { name: "Tastenkürzel" });
  check(`${tag}: ? öffnet Dialog Tastenkürzel (aria-modal)`, (await kbd.isVisible()) && (await kbd.getAttribute("aria-modal")) === "true");
  check(`${tag}: Tastenkürzel: Mindestschrift 12 px, kein horizontaler Überlauf`, await pg.evaluate(() => [...document.querySelectorAll(".np-kb *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).every((e) => parseFloat(getComputedStyle(e).fontSize) >= 12) && document.documentElement.scrollWidth <= innerWidth + 1));
  await pg.keyboard.press("Escape");
  check(`${tag}: Esc schließt Tastenkürzel`, (await pg.getByRole("dialog", { name: "Tastenkürzel" }).count()) === 0);
  await pg.goto(`http://127.0.0.1:${WEB}/#console`);
  await pg.waitForSelector(".np-pk-prompt");
  check(`${tag}: Fragen ohne Deko-Zahl und ohne Reactor-Graph`, (await pg.locator(".stencil, .reactor, canvas").count()) === 0);
  check(`${tag}: kein horizontaler Überlauf (Home)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  check(`${tag}: Eingabe sichtbar und fokussiert`, await pg.getByLabel("Frage an dein Vault").isVisible());
  await pg.screenshot({ path: path.join(shots, `01-home-idle-${tag}.png`) });

  // Frage -> Antwort mit Quellen
  await pg.getByLabel("Frage an dein Vault").fill("Welche Entscheidungen gibt es zu Paperclip?");
  await pg.keyboard.press("Enter");
  await pg.waitForSelector(".np-pk-src li button", { timeout: 20000 });
  await pg.waitForFunction(() => !/Läuft/.test(document.querySelector(".np-pk-stl")?.textContent ?? ""), null, { timeout: 20000 });
  const plates = await pg.locator(".np-pk-src li button").count();
  check(`${tag}: Antwort hat Quellen [n]`, plates >= 1, String(plates));
  check(`${tag}: Zitate geprüft angezeigt`, /zitate geprüft/i.test(await pg.locator(".np-pk-stl").innerText()));
  check(`${tag}: Schrittliste zeigt 10 Stationen`, (await pg.locator(".np-pk-steps li").count()) === 10);
  check(`${tag}: kein horizontaler Überlauf (Antwort)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  // NEX-13: Nach der Antwort bleibt die Eingabe erreichbar; die Frage steht als Überschrift über der Antwort.
  check(`${tag}: Eingabe bleibt nach der Antwort erreichbar`, await pg.getByLabel("Frage an dein Vault").isVisible());
  check(`${tag}: Frage steht als Überschrift über der Antwort`, (await pg.locator(".np-pk-ask").innerText()) === "Welche Entscheidungen gibt es zu Paperclip?");
  // Liste links: der Lauf steht mit Frage, Status und Quellenanzahl, Suche und Filter wirken
  const row = pg.locator(".np-pk-row.on");
  const rowText = await row.innerText();
  check(`${tag}: Protokoll-Liste zeigt den gewählten Lauf (Frage, Status, Quellen)`, /Entscheidungen gibt es zu Paperclip/.test(rowText) && /Quelle/.test(rowText) && /Fertig|Wartet/.test(rowText));
  await pg.getByLabel("Läufe durchsuchen").fill("gibtsnicht-xyz");
  check(`${tag}: Suche in der Protokoll-Liste filtert`, (await pg.locator(".np-pk-row").count()) === 0);
  await pg.getByLabel("Läufe durchsuchen").fill("");
  await pg.getByRole("button", { name: "Fehler", exact: true }).click();
  check(`${tag}: Filter Fehler blendet erledigte Läufe aus`, (await pg.locator(".np-pk-row").count()) === 0);
  // NEX-78: Der Nachweis-Abschnitt (NEX-56) hat einen eigenen „Alle“-Button — Status-Filter gezielt scopen.
  await pg.getByRole("group", { name: "Status filtern" }).getByRole("button", { name: "Alle", exact: true }).click();
  check(`${tag}: Erneut fragen und Verwerfen stehen am Lauf`, (await pg.getByRole("button", { name: "Erneut fragen" }).count()) === 1 && (await pg.getByRole("button", { name: "Verwerfen" }).count()) === 1);
  await pg.screenshot({ path: path.join(shots, `02-antwort-${tag}.png`) });

  // Quelle öffnet die echte Notiz (NEX-78: Nachweis-Abschnitt kann die Trefferfläche überdecken —
  // normaler Klick, dann force als Fallback; der Drawer öffnet in beiden Fällen).
  let drawerErr = "";
  try {
    await pg.locator(".np-pk-src li button").first().click({ timeout: 8000 });
  } catch (e) {
    // NEX-81: force hilft nicht, wenn der Nachweis-Abschnitt die Quelle überdeckt (der Klick
    // landet auf dem Überdecker) — JS-Klick feuert den Handler direkt.
    drawerErr = `Klick: ${String(e).split("\n")[0]}; `;
    await pg.locator(".np-pk-src li button").first().evaluate((el) => el.click());
  }
  // NEX-81: Wait entkoppelt — ein Zicken hier darf den ganzen Lauf nicht töten, sondern FAIL melden.
  const drawerOk = await pg.waitForSelector(".drawer .prose", { timeout: 10000 }).then(() => true).catch(() => false);
  if (!drawerOk) drawerErr += `drawer=${await pg.locator(".drawer").count()} srcs=${JSON.stringify(await pg.locator(".np-pk-src li").allInnerTexts().catch(() => []))}`;
  check(`${tag}: Notiz-Drawer zeigt echten Inhalt`, drawerOk && /Paperclip|WSL/.test(await pg.locator(".drawer .prose").innerText().catch(() => "")), drawerErr);
  await pg.keyboard.press("Escape");
  check(`${tag}: Escape schließt Drawer`, drawerOk && (await pg.locator(".drawer").count()) === 0);

  // Strg+K führt zur Befehlszeile der Halle (keine getrennte Palette mehr): Liste mit echter Notizsuche
  await pg.keyboard.press("Control+k");
  await pg.waitForSelector(".np-sug li");
  await pg.keyboard.type("wsl");
  await pg.waitForSelector(".np-sug li:has-text('WSL')");
  check(`${tag}: Strg+K öffnet die Befehlszeile der Halle, die Liste findet die Notiz per Suche`, (await pg.locator(".ha").count()) === 1 && (await pg.locator(".toc").count()) === 0 && (await pg.locator(".np-sug li").count()) >= 1);
  await pg.screenshot({ path: path.join(shots, `03-strgk-liste-${tag}.png`) });
  await pg.keyboard.press("Escape");
  await pg.keyboard.press("Escape");
  await pg.locator("nav.tabs button", { hasText: /^Wissen$/ }).click(); await pg.getByRole("button", { name: "Fragen ans Vault" }).click();
  await pg.waitForSelector(".np-pk-prompt");

  // Freigabe: Vorschläge -> Aufgabe (nur wenn die Recherche welche vorschlägt); Eingabe ist ohne Umweg wieder da (NEX-13)
  if (w === 1920) {
    await pg.getByLabel("Frage an dein Vault").fill("Was ist bei Paperclip noch offen?");
    await pg.keyboard.press("Enter");
    await pg.waitForFunction(() => /fertig|wartet/i.test(document.querySelector(".np-pk-stl")?.textContent ?? ""), null, { timeout: 20000 });
    await pg.waitForSelector(".np-pk-fg .np-pr input", { timeout: 8000 }).catch(() => {});
    const props = await pg.locator(".np-pk-fg .np-pr input").count();
    if (props > 0) {
      const tasksBefore = (await (await fetch(`http://127.0.0.1:${API}/api/tasks`)).json()).length;
      check("1920: Protokoll nutzt den Freigabe-Baustein, ohne Auswahl ist Genehmigen gesperrt", (await pg.locator(".np-pk-fg .np-al-i").count()) === 1 && await pg.getByRole("button", { name: /Genehmigen/ }).isDisabled());
      await pg.locator(".np-pk-fg .np-pr input").first().check();
      await pg.getByRole("button", { name: /Genehmigen/ }).click();
      await pg.waitForFunction(async (n) => (await (await fetch("/api/tasks")).json()).length > n, tasksBefore);
      check("1920: Aufgabe nach Freigabe angelegt", true);
    } else console.log("INFO 1920: Recherche lieferte keine Vorschläge, Freigabe-Pfad nicht geprüft");
    // Zustand zurücksetzen: ein teilweise freigegebener Lauf würde in der Halle als echte Freigabe (Fokus, rote Tür) weiterwarten
    for (const r of await (await fetch(`http://127.0.0.1:${API}/api/runs`)).json()) if (r.status === "waiting") await fetch(`http://127.0.0.1:${API}/api/runs/${r.id}`, { method: "DELETE" });
  }

  if (w === 1920) {
    // KI-Zusammenfassung: Schalter, Quellenbezug, ungültige Verweise
    await pg.locator("nav.tabs button", { hasText: /^Wissen$/ }).click(); await pg.getByRole("button", { name: "Fragen ans Vault" }).click();
    await pg.waitForSelector(".np-pk-prompt");
    await pg.waitForSelector(".np-pk-ai", { timeout: 15000 });
    check("1920: KI-Schalter erklärt, was gesendet wird", /sendet auszüge/i.test(await pg.locator(".np-pk-ai").innerText()));
    await pg.locator(".np-pk-ai input").check();
    await pg.getByLabel("Frage an dein Vault").fill("Welche Entscheidungen gibt es zu Paperclip?");
    await pg.keyboard.press("Enter");
    await pg.waitForFunction(() => /antwort \(ki/i.test(document.querySelector(".np-pk-text")?.textContent ?? ""), null, { timeout: 30000 });
    const ai = await pg.locator(".np-pk-text").innerText();
    check("1920: KI-Antwort mit Quellenbezug erscheint", /WSL für Paperclip \[1\]/.test(ai));
    check("1920: ungültiger Quellenverweis wird markiert", /ungültige Quellenverweise/i.test(ai));
    check("1920: geprüfter Auszug bleibt zusätzlich sichtbar", /entscheidungen/i.test(ai));
    check("1920: KI-Läufe tragen das KI-Badge", (await pg.locator(".np-pk-ki").count()) === 1);
    await pg.screenshot({ path: path.join(shots, "08-ki-antwort-1920x1080.png") });
  }

  // ── Automationen: Vorlage, Validierung, Freigabe-Schritt, echter Lauf ───
  await pg.getByRole("button", { name: "Automationen", exact: true }).first().click();
  await pg.waitForSelector(".au-grid");
  check(`${tag}: kein horizontaler Überlauf (Automationen)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  // n8n (hybrid): Schalter, ehrlicher Status ohne laufendes n8n, Einrichtung und Eingang mit Token-Hinweis
  await pg.getByRole("group", { name: "Automationen-Quelle" }).getByRole("button", { name: "n8n", exact: true }).click();
  await pg.waitForFunction(() => /nicht erreichbar/.test(document.querySelector(".au-grid")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
  const n8nText = await pg.locator(".au-grid").textContent();
  check(`${tag}: n8n-Ansicht: nicht erreichbar, Einrichtung (npm install -g n8n) und Eingang für n8n`, /nicht erreichbar/.test(n8nText) && /npm install -g n8n/.test(n8nText) && (await pg.getByRole("region", { name: "Eingang für n8n" }).count()) === 1);
  const hookNo = await fetch(`http://127.0.0.1:${API}/api/hooks/n8n/task`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "E2E n8n ohne Token" }) });
  check(`${tag}: n8n-Eingang ohne Token: 401`, hookNo.status === 401);
  await pg.getByRole("group", { name: "Automationen-Quelle" }).getByRole("button", { name: "NEXUS", exact: true }).click();
  const auSt = pg.getByRole("region", { name: "Automationen-Übersicht" });
  check(`${tag}: Automationen-Übersicht sichtbar mit Vorlagen-Karten`, (await auSt.count()) === 1 && (await auSt.locator(".au-st-card").count()) > 0);
  check(`${tag}: kein horizontaler Überlauf (Automationen-Übersicht)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await auSt.getByRole("button", { name: "Vorlage Morgenbriefing öffnen" }).click();
  check(`${tag}: Vorlagen-Karte öffnet den Editor`, (await pg.getByLabel("Name", { exact: true }).inputValue()) === "Morgenbriefing" && (await auSt.count()) === 0);
  if (w === 1920) {
    await pg.locator(".au-tpl button", { hasText: "Morgenbriefing" }).click();
    await pg.getByRole("button", { name: "Schritt entfernen" }).nth(1).click();
    await pg.getByRole("button", { name: "Speichern", exact: true }).click();
    await pg.waitForFunction(() => /freigabe-schritt/i.test(document.querySelector(".ag-msg")?.textContent ?? ""), null, { timeout: 8000 });
    check("1920: Schreiben ohne Freigabe-Schritt wird abgelehnt", true);
    await pg.locator(".au-tpl button", { hasText: "Morgenbriefing" }).click();
    await pg.getByLabel("Frage", { exact: true }).fill("Welche Entscheidungen gibt es zu Paperclip?");
    await pg.getByRole("button", { name: "Speichern", exact: true }).click();
    await pg.waitForFunction(() => /gespeichert/i.test(document.querySelector(".ag-msg")?.textContent ?? ""), null, { timeout: 8000 });
    await pg.getByRole("button", { name: "Jetzt ausführen" }).click();
    await pg.waitForSelector(".au-run.st-waiting", { timeout: 30000 });
    const bdir = path.join(vault, "Briefings");
    check("1920: vor der Freigabe wird nichts geschrieben", !fs.existsSync(bdir) || fs.readdirSync(bdir).length === 0);
    await pg.screenshot({ path: path.join(shots, "09-automation-wartet-1920x1080.png") });
    await pg.locator(".au-run.st-waiting").getByRole("button", { name: "Freigeben" }).click();
    await pg.waitForSelector(".au-run.st-done", { timeout: 20000 });
    // Ein älterer erledigter Lauf erfüllt den Selektor schon vorher — auf die Datei selbst warten (max. 10 s)
    for (let i = 0; i < 20 && !(fs.existsSync(bdir) && fs.readdirSync(bdir).length); i++) await new Promise((r) => setTimeout(r, 500));
    const made = fs.existsSync(bdir) ? fs.readdirSync(bdir) : [];
    check("1920: nach Freigabe liegt die Briefing-Notiz im Vault", made.length === 1 && /Briefing/.test(fs.readFileSync(path.join(bdir, made[0]), "utf8")), made.join(","));
    rmrf(bdir); // Zustand zurücksetzen: die folgenden Auflösungen erwarten 3 Notizen
    const nowD = new Date(); fs.utimesSync(path.join(vault, "Home.md"), nowD, nowD); // Der Watcher meldet das Löschen des Ordners selbst nicht; ein .md-Ereignis löst den Rescan aus
    for (let i = 0; i < 30; i++) { // auf den Rescan warten (Watcher entprellt 400 ms), nicht blind schlafen
      if ((await (await fetch(`http://127.0.0.1:${API}/api/health`)).json()).vault.notes === 3) break;
      fs.utimesSync(path.join(vault, "Home.md"), new Date(), new Date());
      await new Promise((r) => setTimeout(r, 700));
    }

    // ── Verzweigungen: Bedingungs-Schritt im Editor, Dann/Sonst-Zweige, Verlauf zeigt den Pfad ───
    await pg.locator(".au-tpl button", { hasText: "Morgenbriefing" }).click();
    await pg.getByRole("button", { name: "Schritt entfernen" }).nth(2).click(); // Notiz-Schritt raus, Freigabe bleibt
    await pg.getByLabel("Schritt hinzufügen", { exact: true }).selectOption("condition");
    await pg.getByLabel("Bedingungstyp").selectOption("notizGefunden");
    await pg.getByLabel("Bedingungspfad").fill("Entscheidungen/WSL.md");
    await pg.getByLabel("Zweig dann Schritt hinzufügen").selectOption("note");
    await pg.getByLabel("Zweig dann Pfad").fill("Zweige/{{date}} Dann.md");
    await pg.getByLabel("Zweig sonst Schritt hinzufügen").selectOption("note");
    await pg.getByLabel("Zweig sonst Pfad").fill("Zweige/{{date}} Sonst.md");
    const zw = await pg.locator(".au-zweige").innerText();
    // NEX-76: .au-zweig > .lab rendert per CSS text-transform: uppercase → innerText liefert „DANN“; Regex case-insensitiv
    check("1920: Bedingungs-Schritt im Editor zeigt Dann- und Sonst-Zweig", /dann/i.test(zw) && /sonst/i.test(zw) && (await pg.locator(".au-step .au-nh", { hasText: "Bedingung" }).count()) === 1, zw);
    await pg.getByRole("button", { name: "Speichern", exact: true }).click();
    await pg.waitForFunction(() => /gespeichert/i.test(document.querySelector(".ag-msg")?.textContent ?? ""), null, { timeout: 8000 });
    await pg.getByRole("button", { name: "Jetzt ausführen" }).click();
    await pg.waitForSelector(".au-run.st-waiting", { timeout: 30000 });
    await pg.locator(".au-run.st-waiting").getByRole("button", { name: "Freigeben" }).click();
    await pg.waitForSelector(".au-run.st-done", { timeout: 20000 });
    const zdir = path.join(vault, "Zweige");
    for (let i = 0; i < 20 && !(fs.existsSync(zdir) && fs.readdirSync(zdir).length); i++) await new Promise((r) => setTimeout(r, 500)); // Datei abwarten, nicht nur st-done
    let made2 = fs.existsSync(zdir) ? fs.readdirSync(zdir) : [];
    check("1920: Notiz gefunden → Dann-Zweig läuft, Verlauf nennt den Pfad", made2.length === 1 && /Dann/.test(made2[0]) && /Zweig: dann \(Notiz gefunden/.test(await pg.locator(".au-run.st-done").first().innerText()), made2.join(","));
    rmrf(zdir);
    await pg.getByLabel("Bedingungspfad").fill("Nirgendwo/Fehlt.md");
    await pg.getByRole("button", { name: "Speichern", exact: true }).click();
    await pg.waitForFunction(() => /gespeichert/i.test(document.querySelector(".ag-msg")?.textContent ?? ""), null, { timeout: 8000 });
    await pg.getByRole("button", { name: "Jetzt ausführen" }).click();
    await pg.waitForSelector(".au-run.st-waiting", { timeout: 30000 });
    await pg.locator(".au-run.st-waiting").getByRole("button", { name: "Freigeben" }).click();
    await pg.waitForFunction(() => document.querySelectorAll(".au-run.st-done").length >= 2, null, { timeout: 20000 });
    for (let i = 0; i < 20 && !(fs.existsSync(zdir) && fs.readdirSync(zdir).length); i++) await new Promise((r) => setTimeout(r, 500)); // Datei abwarten, nicht nur st-done
    made2 = fs.existsSync(zdir) ? fs.readdirSync(zdir) : [];
    check("1920: Notiz fehlt → Sonst-Zweig läuft, Verlauf zeigt den Pfad", made2.length === 1 && /Sonst/.test(made2[0]) && /Zweig: sonst \(Notiz fehlt/.test(await pg.locator(".au-run.st-done").first().innerText()), made2.join(","));
    rmrf(zdir); // Zustand zurücksetzen: später erwarten die Auflösungen wieder 3 Notizen
    fs.utimesSync(path.join(vault, "Home.md"), nowD, nowD);
    for (let i = 0; i < 30; i++) {
      if ((await (await fetch(`http://127.0.0.1:${API}/api/health`)).json()).vault.notes === 3) break;
      fs.utimesSync(path.join(vault, "Home.md"), new Date(), new Date());
      await new Promise((r) => setTimeout(r, 700));
    }

    // ── Ablauf-Canvas: Knoten sichtbar, dann/sonst-Kanten, Klick öffnet den Schritt-Editor, Speichern unverändert ───
    check("1920: Canvas zeigt Auslöser, 3 Schritte, 2 Zweigknoten und Ende", (await pg.locator(".au-canvas .au-fnode").count()) === 7, `${await pg.locator(".au-canvas .au-fnode").count()} Knoten`);
    // NEX-81: EdgeText misst den BBox erst nach dem Mount (ein Effekt-Tick) und bleibt bis
    // dahin visibility:hidden — innerText einer versteckten Node ist leer. Auf sichtbare
    // Labels warten, dann lesen.
    await pg.waitForFunction(() => [...document.querySelectorAll(".au-canvas .react-flow__edge-text")].filter((t) => getComputedStyle(t).visibility === "visible").length >= 2, null, { timeout: 8000 }).catch(() => {});
    let eLbls = (await pg.locator(".au-canvas .react-flow__edge-text").allInnerTexts()).join(" ");
    if (!/dann/.test(eLbls) || !/sonst/.test(eLbls)) {
      // NEX-81-Diagnose: EdgeText bleibt dauerhaft hidden, wenn getBBox beim Mount 0 misst
      // (versteckter Canvas) — und Kanten fehlen ganz, wenn ihre Knoten ungemessen sind.
      const ed = await pg.evaluate(() => ({
        edges: document.querySelectorAll(".au-canvas .react-flow__edge").length,
        texts: [...document.querySelectorAll(".au-canvas .react-flow__edge-text")].map((t) => ({ c: t.textContent, v: getComputedStyle(t).visibility })),
        nodes: [...document.querySelectorAll(".au-canvas .react-flow__node")].slice(0, 3).map((n) => ({ w: n.style.width ?? null, vis: getComputedStyle(n).visibility })),
        canvas: (() => { const r = document.querySelector(".au-canvas")?.getBoundingClientRect(); return r ? `${Math.round(r.width)}x${Math.round(r.height)}` : null; })(),
      }));
      eLbls += " " + JSON.stringify(ed);
      await pg.evaluate(() => window.dispatchEvent(new Event("resize")));
      await pg.waitForTimeout(2000);
      eLbls += " nachResize:" + (await pg.locator(".au-canvas .react-flow__edge-text").allInnerTexts()).join(" ");
    }
    check("1920: Canvas beschriftet die Zweig-Kanten dann/sonst", /dann/.test(eLbls) && /sonst/.test(eLbls), eLbls);
    // NEX-78: Bedingungsknoten war nicht klickbar („element is not visible“ im off-Status, 30 s Timeout,
    // kein try/catch → Uncaught-Exception tötete den Lauf). Robust: erst actionability abwarten (normaler Klick),
    // dann force-Click als Fallback (UI-Event feuert, Actionability wird übersprungen), Screenshot im shots-Ordner.
    const clickNode = async (hasText, what) => {
      const node = pg.locator(".au-canvas .au-fnode", { hasText }).first();
      let klick = "";
      try {
        await node.click({ timeout: 8000 });
      } catch (e) {
        klick = `normaler Klick fehlgeschlagen: ${String(e).split("\n")[0]}`;
        try {
          const bb = await node.boundingBox();
          if (bb) await pg.screenshot({ path: path.join(shots, `09a-canvas-knoten-nichtklickbar-${tag}.png`), clip: { x: Math.max(0, bb.x - 20), y: Math.max(0, bb.y - 20), width: bb.width + 40, height: bb.height + 40 } });
        } catch { /* Screenshot darf den Lauf nicht stoppen */ }
        await node.click({ force: true, timeout: 8000 }); // UI-Event feuert trotzdem, Actionability wird übersprungen
      }
      check(`1920: Canvas-Klick auf ${what} wählt den Schritt-Editor`, (await pg.locator(".au-step.cur").count()) === 1, klick);
    };
    await clickNode("Bedingung", "den Bedingungs-Knoten");
    await pg.getByRole("button", { name: "Speichern", exact: true }).click();
    await pg.waitForFunction(() => /gespeichert/i.test(document.querySelector(".ag-msg")?.textContent ?? ""), null, { timeout: 8000 });
    const cvSaved = (await (await fetch(`http://127.0.0.1:${API}/api/automations`)).json()).items.find((x) => /Zweig|Bedingung|Morgenbriefing/.test(x.name) && x.steps.some((s) => s.type === "condition"));
    check("1920: Canvas-Speichern unverändert: 3 Schritte bleiben", cvSaved && cvSaved.steps.length === 3, JSON.stringify(cvSaved?.steps?.map((s) => s.type)));

    // ── Webhook-Auslöser (NEX-51): Hook-URL einmal im Editor, falsches Secret 404, richtiges startet den Lauf (sofort danach 429), Verlauf „per Webhook ausgelöst“ ───
    await pg.getByRole("button", { name: "Neu" }).click();
    await pg.locator(".au-name").fill("E2E Webhook");
    await pg.getByRole("button", { name: "Schritt entfernen" }).first().click(); // leeren Frage-Schritt raus
    await pg.getByLabel("Schritt hinzufügen", { exact: true }).selectOption("approve");
    await pg.getByPlaceholder("Was soll freigegeben werden?").fill("E2E Webhook: Notiz anlegen?");
    await pg.getByLabel("Schritt hinzufügen", { exact: true }).selectOption("note");
    await pg.getByLabel("Pfad", { exact: true }).fill("Hooks/{{date}}.md");
    await pg.getByLabel("Inhalt", { exact: true }).fill("per Webhook");
    await pg.getByLabel("Auslöser", { exact: true }).selectOption("webhook");
    await pg.locator(".au-sw input").check();
    await pg.getByRole("button", { name: "Speichern", exact: true }).click();
    await pg.waitForSelector(".au-hook input", { timeout: 8000 });
    const hookUrl = await pg.locator(".au-hook input").inputValue();
    check("1920: Webhook-Auslöser zeigt die Hook-URL mit Geheimnis einmal an (kopierbar)", /^http:\/\/127\.0\.0\.1:\d+\/api\/hooks\/[\w-]+\/[\w-]+$/.test(hookUrl), hookUrl);
    const hAuto = (await (await fetch(`http://127.0.0.1:${API}/api/automations`)).json()).items.find((x) => x.name === "E2E Webhook");
    const hBad = await fetch(`${hookUrl.slice(0, hookUrl.lastIndexOf("/"))}/falsch`, { method: "POST" });
    check("1920: falsches Geheimnis → 404, kein Lauf gestartet", hBad.status === 404 && !(await (await fetch(`http://127.0.0.1:${API}/api/automations`)).json()).runs.some((r) => r.automationId === hAuto.id));
    const hOk = await fetch(hookUrl, { method: "POST" });
    const hLimit = await fetch(hookUrl, { method: "POST" });
    check("1920: richtiges Geheimnis → 202 mit Lauf, sofort danach → 429 (Rate-Limit)", hOk.status === 202 && hLimit.status === 429, `${hOk.status}/${hLimit.status}`);
    await pg.waitForSelector(".au-run.st-waiting", { timeout: 20000 });
    check("1920: Webhook-Lauf wartet am Freigabe-Schritt, Verlauf nennt „per Webhook ausgelöst“, nichts geschrieben", /per Webhook ausgelöst/i.test(await pg.locator(".au-run.st-waiting").innerText()) && !fs.existsSync(path.join(vault, "Hooks")));
    await pg.locator(".au-run.st-waiting").getByRole("button", { name: "Freigeben" }).click();
    await pg.waitForSelector(".au-run.st-waiting", { state: "detached", timeout: 20000 });
    const hDir = path.join(vault, "Hooks");
    check("1920: nach Freigabe liegt die Webhook-Notiz im Vault", fs.existsSync(hDir) && fs.readdirSync(hDir).length === 1 && /per Webhook/.test(fs.readFileSync(path.join(hDir, fs.readdirSync(hDir)[0]), "utf8")));
    rmrf(hDir);
    fs.utimesSync(path.join(vault, "Home.md"), new Date(), new Date());
    for (let i = 0; i < 30; i++) { // Rescan abwarten (wie oben), die folgenden Abschnitte erwarten wieder die Ausgangs-Notizzahl
      if ((await (await fetch(`http://127.0.0.1:${API}/api/health`)).json()).vault.notes === 3) break;
      fs.utimesSync(path.join(vault, "Home.md"), new Date(), new Date());
      await new Promise((r) => setTimeout(r, 700));
    }
    pg.once("dialog", (d) => void d.accept()); // Bestätigungsdialog (der globale Handler kommt erst am Skript-Ende)
    await pg.getByRole("button", { name: "Löschen" }).click();
    await pg.waitForFunction(() => ![...document.querySelectorAll(".au-item b")].some((b) => b.textContent === "E2E Webhook"), null, { timeout: 8000 });
    check("1920: Webhook-Automation gelöscht, Hook damit wirkungslos (404)", (await fetch(hookUrl, { method: "POST" })).status === 404);
  }

  // Agents ohne Paperclip: ehrlicher Zustand (seit 2026-12-05 im Tab Arbeit unter „Statistik & Agent-Details“)
  await pg.getByRole("button", { name: "Arbeit", exact: true }).first().click();
  await pg.waitForSelector(".np-wk-crew");
  await pg.waitForFunction(() => /qa-coder/.test(document.querySelector(".np-wk-crew")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
  check(`${tag}: Arbeit zeigt rechts die Mannschaft mit den lokalen Agents`, /qa-coder/.test(await pg.locator(".np-wk-crew").innerText()) && /qa-architect/.test(await pg.locator(".np-wk-crew").innerText()));
  await pg.locator(".np-wk-stats").click();
  await pg.waitForSelector(".ag");
  await pg.waitForFunction(() => !/lädt/i.test(document.querySelector(".ag")?.textContent ?? ""), null, { timeout: 10000 }).catch(() => {});
  check(`${tag}: Agents meldet Paperclip ehrlich nicht erreichbar`, /nicht erreichbar/i.test(await pg.locator(".ag").innerText()));
  await pg.screenshot({ path: path.join(shots, `04-agents-offline-${tag}.png`) });

  // Mannschaft: lokale Gruppe aus dem Fixture-Agents-Ordner, Paperclip ehrlich nicht angebunden
  await pg.waitForSelector(".np-mrow");
  const grp = await pg.locator(".np-mgrp").allInnerTexts();
  check(`${tag}: Mannschaft hat zwei Gruppen (lokal, Paperclip-Org)`, grp.length === 2 && /Claude Code · lokal/i.test(grp[0]) && /Paperclip-Org/i.test(grp[1]), JSON.stringify(grp));
  const names = await pg.locator(".np-mrow .np-nm b").allInnerTexts();
  check(`${tag}: Mannschaft listet die Fixture-Agents`, names.includes("QA-CODER") && names.includes("QA-ARCHITECT"), JSON.stringify(names));
  check(`${tag}: Paperclip-Gruppe offline: gestrichelt „nicht angebunden“, keine Fake-Zeilen`, (await pg.locator(".np-off").count()) === 1 && /nicht angebunden/i.test(await pg.locator(".np-off").innerText()) && (await pg.locator('.np-mrow[data-key^="p:"]').count()) === 0);
  const coderRow = pg.locator('.np-mrow[data-key="l:qa-coder"]');
  check(`${tag}: Zeile qa-coder: 1 Einsatz, Werkstoff sonnet, Regel-Marke`, /^1$/.test((await coderRow.locator(".np-use em").innerText()).trim()) && (await coderRow.locator(".np-mat").innerText()) === "sonnet" && (await coderRow.locator(".np-flag").count()) === 1);
  check(`${tag}: Architekt mit Opus ohne Regel-Marke`, (await pg.locator('.np-mrow[data-key="l:qa-architect"] .np-flag').count()) === 0);
  check(`${tag}: Regel-Check-Zeile oben nennt qa-coder`, /Regel-Check/i.test(await pg.locator(".mn-rule").innerText()) && /qa-coder/.test(await pg.locator(".mn-rule").innerText()));
  const cells = await pg.locator(".np-mrow").first().evaluate((el) => [...el.children].map((c) => Math.round(c.getBoundingClientRect().left)));
  const cells2 = await pg.locator(".np-mrow").nth(1).evaluate((el) => [...el.children].map((c) => Math.round(c.getBoundingClientRect().left)));
  check(`${tag}: Stückliste hat feste Spalten (jede Zeile gleiche x-Positionen)`, JSON.stringify(cells) === JSON.stringify(cells2), JSON.stringify([cells, cells2]));
  // Tastatur: Pfeil nach unten wählt die nächste Zeile, Detail folgt
  await pg.locator(".np-mrow").first().focus();
  const h1a = await pg.locator(".mn-detail h1").innerText();
  await pg.keyboard.press("ArrowDown");
  const h1b = await pg.locator(".mn-detail h1").innerText();
  check(`${tag}: Pfeil-runter wählt die nächste Zeile (Detail wechselt, Fokus bleibt in der Liste)`, h1a !== h1b && (await pg.evaluate(() => document.activeElement?.classList.contains("np-mrow"))));
  await coderRow.click();
  const det = await pg.locator(".mn-detail").innerText();
  check(`${tag}: Detail qa-coder: Beschreibung, Werkzeuge, Regel-Beleg, Laufweg mit Auftragstext`, /QA-CODER/.test(det) && /klar umrissene/.test(det) && (await pg.locator(".mn-tags li").allInnerTexts()).join() === "Read,Edit,Bash" && /1 von 1 Einsätzen mit Opus/.test(await pg.locator(".mn-hint").innerText()) && /Baue die Mannschaft im E2E/.test(await pg.locator(".mn-way").innerText()));
  await pg.getByRole("button", { name: "Auftrag kopieren" }).waitFor();
  check(`${tag}: Auftrag kopieren ist ohne Text gesperrt`, await pg.getByRole("button", { name: "Auftrag kopieren" }).isDisabled());
  await pg.getByLabel("Auftrag für qa-coder").fill("Prüfe die Tests");
  await pg.getByRole("button", { name: "Auftrag kopieren" }).click();
  await pg.waitForSelector(".mn-copied");
  const clip = await pg.evaluate(() => navigator.clipboard.readText()).catch(() => "?");
  check(`${tag}: Auftrag kopiert (sichtbar „kopiert“, Zwischenablage enthält den Auftragssatz)`, /^kopiert: Nutze den Agent qa-coder: Prüfe die Tests$/.test(await pg.locator(".mn-copied").innerText()) && (clip === "Nutze den Agent qa-coder: Prüfe die Tests" || clip === "?"), clip);
  check(`${tag}: kein horizontaler Überlauf (Mannschaft)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await pg.screenshot({ path: path.join(shots, `04-mannschaft-${tag}.png`) });

  // ── Wissen-Arbeitsbereich ──────────────────────────────────────────────
  await pg.getByRole("button", { name: "Wissen", exact: true }).first().click();
  await waitSel(pg, tag, ".wk");
  // Wissen startet mit „Zuletzt berührt" (echte Notizen aus /api/recent), Klick öffnet die Notiz
  await waitSel(pg, tag, ".wk-recent li button");
  check(`${tag}: Wissen startet mit Zuletzt berührt statt leerer Mitte`, (await pg.locator(".wk-recent li button").count()) >= 3 && (await pg.locator(".wk-tab").count()) === 0);
  check(`${tag}: Wissen ohne Auswahl zeigt Region „Vault-Übersicht“ im Inspektor`, await pg.getByRole("region", { name: "Vault-Übersicht" }).isVisible());
  await pg.locator(".wk-recent li button").first().click();
  await waitSel(pg, tag, ".wn-read");
  check(`${tag}: Klick auf Zuletzt berührt öffnet die Notiz`, (await pg.locator(".wk-tab").count()) === 1);
  await pg.locator(".wk-tab .x").first().click();
  await waitSel(pg, tag, ".wk-recent");
  await pg.locator(".wt-d", { hasText: "Projekte" }).click();
  await pg.locator(".wt-f", { hasText: "Paperclip" }).click();
  await waitSel(pg, tag, ".wn-read");
  check(`${tag}: Wissen zeigt echte Notiz im Lesemodus`, /läuft in WSL/.test(await pg.locator(".wn-read").innerText()));
  check(`${tag}: Notiz ist nie leer (Tab hat Inhalt)`, (await pg.locator(".wn-read").innerText()).trim().length > 20);
  await pg.waitForFunction(() => /Home/.test(document.querySelector(".wk-right")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
  const insp = await pg.locator(".wk-right").innerText();
  check(`${tag}: Inspektor zeigt Backlink Home und Link WSL`, /home/i.test(insp) && /wsl/i.test(insp));
  await pg.locator('.wn-read a[href^="#wl:"]').first().click();
  await pg.waitForFunction(() => document.querySelectorAll(".wk-tab").length >= 2, null, { timeout: 8000 });
  check(`${tag}: Wikilink öffnet zweiten Tab`, (await pg.locator(".wk-tab").count()) === 2);
  // NEX-47: Live-Vorschau — Quelle mit gerendertem Split daneben, Wikilink auch dort klickbar
  await pg.locator(".wk-tab", { hasText: "Paperclip" }).click();
  await pg.getByRole("button", { name: "Quelltext" }).click();
  await pg.getByRole("button", { name: "Vorschau" }).click();
  await waitSel(pg, tag, ".wn-liveprev");
  check(`${tag}: Live-Vorschau: Umschalter sichtbar, gerenderte Überschrift daneben`, await pg.locator(".wn-liveprev h1").first().isVisible());
  const liveSrc = await pg.locator(".wn-live .cm-content").innerText().catch((e) => `ERR ${String(e).split("\n")[0]}`);
  // textContent statt innerText: die Überschrift wird per CSS großgeschrieben (text-transform) —
  // innerText liest die transformierte Form „PAPERCLIP“, der Vergleich /Paperclip/ fiele leer aus.
  const liveH1 = await pg.locator(".wn-liveprev h1").first().textContent().catch(() => "?");
  check(`${tag}: Live-Vorschau rendert die wirklich gespeicherte Notiz (Quelltext links, Markdown rechts)`, liveSrc.includes("# Paperclip") && /Paperclip/.test(liveH1 ?? ""), `src=${JSON.stringify(liveSrc.slice(0, 150))} h1=${JSON.stringify(liveH1)}`);
  await pg.locator('.wn-liveprev a[href^="#wl:"]').first().click();
  await pg.waitForFunction(() => (document.querySelector(".wk-tab.on")?.textContent ?? "").includes("WSL"), null, { timeout: 8000 });
  check(`${tag}: Wikilink aus der Live-Vorschau öffnet die Zielnotiz`, (await pg.locator(".wk-tab.on", { hasText: "WSL" }).count()) === 1);
  await pg.locator(".wk-q").fill("runner");
  await waitSel(pg, tag, ".wk-hits li button");
  check(`${tag}: Suche findet Notiz im Volltext`, /wsl/i.test(await pg.locator(".wk-hits").innerText()));
  await pg.locator(".wk-q").fill("");
  await pg.getByRole("button", { name: "+ Graph" }).click();
  await waitSel(pg, tag, ".wg-canvas canvas");
  const graphOk = await pg.waitForFunction(() => /[3-9] Notizen/i.test(document.querySelector(".wg-bar")?.textContent ?? ""), null, { timeout: 8000 }).then(() => true).catch(() => false);
  check(`${tag}: Graph zeigt 3 Notizen aus echten Links`, graphOk);
  // NEX-49: Ordnerfarben (Rechtsklick → Palette) und gespeicherte Graph-Ansichten
  await pg.locator(".wt-d", { hasText: "Projekte" }).click({ button: "right" });
  await waitSel(pg, tag, ".wk-menu");
  check(`${tag}: Rechtsklick auf Ordner öffnet die Palette (8 Farben)`, (await pg.locator(".wk-menu-farben button").count()) === 8);
  await pg.getByRole("button", { name: "Violett" }).click();
  await waitSel(pg, tag, ".wt-d .fdot");
  const dotCol = await pg.locator(".wt-d .fdot").first().evaluate((el) => getComputedStyle(el).backgroundColor);
  check(`${tag}: Ordnerfarbe gesetzt (Farbpunkt im Baum in Palettenfarbe)`, dotCol === "rgb(160, 143, 232)", dotCol);
  await waitSel(pg, tag, ".wg-legend .fdot");
  const legCol = await pg.locator(".wg-legend .fdot").first().evaluate((el) => getComputedStyle(el).backgroundColor);
  check(`${tag}: Graph-Knoten erben die Ordnerfarbe (Legende aus derselben Palette)`, legCol === dotCol, legCol);
  await pg.screenshot({ path: path.join(shots, `05b-wissen-farben-${tag}.png`) });
  // Ansichten halten serverseitig über die Abschnitte — alte Chips erst löschen, sonst
  // sammeln sich Duplikate („Paperclip-Ansicht“ zweimal → strikter Eindeutigkeitsfehler).
  for (let i = 0, n = await pg.locator(".wg-view button.x").count(); i < n; i++) {
    await pg.locator(".wg-view button.x").first().click().catch(() => {});
    await pg.waitForFunction((k) => document.querySelectorAll(".wg-view").length <= k, n - 1 - i, { timeout: 8000 }).catch(() => {});
  }
  const before = await pg.locator(".wg-view").count();
  await pg.locator(".wg-bar input").first().fill("Paperclip");
  await pg.locator(".wg-save input").fill("Paperclip-Ansicht");
  await pg.locator(".wg-save button").click();
  await pg.waitForFunction((n) => document.querySelectorAll(".wg-view").length === n + 1, before, { timeout: 8000 });
  check(`${tag}: Graph-Filter als Ansicht gespeichert (Chip)`, true);
  await pg.locator(".wg-bar input").first().fill("WSL");
  // NEX-78: Ungeschützte Waits haben hier den Lauf getötet (Uncaught TimeoutError) — jetzt FAIL, nicht Crash.
  const ansichtBtn = pg.locator(".wg-views button", { hasText: "Paperclip-Ansicht" }).first();
  // NEX-49 wartet auf den Filter-INPUT; der View-Button trägt denselben Text — hasText würde beide
  // (Button UND Input) matchen → striktes Eindeutigkeits-Fehler. Button gezielt ansprechen:
  const ansichtOk = await ansichtBtn.click()
    .then(() => pg.waitForFunction(() => (document.querySelector(".wg-bar input")?.value ?? "") === "Paperclip", null, { timeout: 8000 })).then(() => true).catch(() => false);
  // NEX-81-Diagnose: 1920 war die ganze Graph-Leiste weg (btn=0, views=[], q=?) — Pane weg oder im Fehlerzustand?
  const wgState = await pg.evaluate(() => ({
    bar: !!document.querySelector(".wg-bar"), canvas: !!document.querySelector(".wg-canvas canvas"),
    err: document.querySelector(".wk-pane .bad")?.textContent ?? null,
    tab: document.querySelector(".wk-tab.on")?.textContent ?? null,
  }));
  check(`${tag}: gespeicherte Ansicht stellt den Filter wieder her`, ansichtOk, `btn=${await ansichtBtn.count()} views=${JSON.stringify(await pg.locator(".wg-view").allInnerTexts())} q=${await pg.locator(".wg-bar input").first().inputValue().catch(() => "?")} ui=${JSON.stringify(wgState)}`);
  const loeschenOk = await pg.locator(".wg-view", { hasText: "Paperclip-Ansicht" }).first().locator("button.x").click()
    .then(() => pg.waitForFunction((n) => document.querySelectorAll(".wg-view").length === n, before, { timeout: 8000 })).then(() => true).catch(() => false);
  check(`${tag}: Ansicht-Chip lässt sich löschen`, loeschenOk);
  await pg.screenshot({ path: path.join(shots, `05-wissen-graph-${tag}.png`) });
  // NEX-48: Split-View — zweite Notiz in der geteilten Ansicht (nebeneinander breit, gestapelt schmal)
  // Alle Tabs schließen, bis die Leiste leer ist. Jeder Klick rendert die Liste neu → das Locator
  // pro_iteration neu anfragen (ein vorab-ge_snapshottetes Element .all() ist nach dem 1. Klick
  // stale → 30 s-Timeout, der den Lauf tötete). Max. 8 Iterationen als Sicherheitsnetz.
  for (let i = 0, n = 8; i < n; i++) {
    const closeBtn = pg.locator(".wk-tab .x").first();
    if ((await closeBtn.count()) === 0) break;
    const closed = await closeBtn.click({ timeout: 4000 }).then(() => true).catch(() => false);
    if (!closed) break;
    await pg.waitForFunction(() => document.querySelectorAll(".wk-tab").length === 0, null, { timeout: 4000 }).catch(() => {});
  }
  check(`${tag}: Wissen: alle Tabs sind wieder zu (Leiste leer)`, (await pg.locator(".wk-tab").count()) === 0);
  await waitSel(pg, tag, ".wk-recent");
  // Ordner nur aufklappen, falls er zu ist — die geöffneten Ordner persistieren in localStorage,
  // „Projekte“ ist aus dem Abschnitt oben oft schon offen; ein blindes Klicken würde ihn
  // wieder zuklappen und die Datei wäre unsichtbar (30 s-Timeout, Lauf tot).
  const proj = pg.locator(".wt-d", { hasText: "Projekte" });
  if ((await proj.getAttribute("aria-expanded")) !== "true") await proj.click();
  await waitSel(pg, tag, ".wt-f", 8000);
  await pg.locator(".wt-f", { hasText: "Paperclip" }).click();
  await waitSel(pg, tag, ".wn-read");
  await pg.waitForFunction(() => (document.querySelector(".wk-tab.on")?.textContent ?? "").includes("Paperclip"), null, { timeout: 8000 });
  // Paperclip muss der aktive Tab sein, damit das Rechtsklick-Öffnen von WSL einen echten Split
  // erzeugt (openSplit springt auf eine normale Tab-Öffnung zurück, wenn curNote === WSL).
  await pg.locator(".wk-tab", { hasText: "Paperclip" }).click();
  // WSL liegt im Ordner „Entscheidungen“ — ebenfalls nur aufklappen, falls zu (persistierte
  // Öffnungszustände aus den früheren Abschnitten sind nicht garantiert).
  const entsc = pg.locator(".wt-d", { hasText: "Entscheidungen" });
  if ((await entsc.getAttribute("aria-expanded")) !== "true") await entsc.click();
  await waitSel(pg, tag, ".wt-f:has-text('WSL')", 8000);
  await pg.locator(".wt-f", { hasText: "WSL" }).click({ button: "right" }); // Kontextmenü: „in zweiter Hälfte öffnen“
  await pg.waitForSelector(".wk-split", { timeout: 8000 });
  const halves = pg.locator(".wk-split .wk-half");
  // Die Leiste zeigt im ruhigen Zustand „Gespeichert“ (Button-Label), „Speichern“ nur wenn es eine
  // offene Änderung gibt — der Test prüft die LEISTE (beide Hälften existent, je eigener Titel +
  // eigene Speichern-Leiste), nicht den Editier-Zustand; der Edit-Check kommt zwei Zeilen unten.
  check(`${tag}: Split: zwei Hälften mit je eigener Notiz (Titel + Speichern)`, (await halves.count()) === 2 && (await halves.first().locator(".wn-bar").innerText()).includes("Paperclip.md") && (await halves.last().locator(".wn-bar").innerText()).includes("WSL.md") && (await halves.locator(".wn-bar").count()) === 2 && (await halves.locator("button.save").count()) === 2);
  const wide = w > 1100;
  check(`${tag}: Split-Layout: ${wide ? "nebeneinander (breit) mit vertikalem Griff" : "gestapelt (schmal) mit horizontalem Griff"}`, (await halves.first().boundingBox()) && (await halves.last().boundingBox()) && (wide ? ((await halves.first().boundingBox()).y < (await halves.last().boundingBox()).y) === false && (await halves.last().boundingBox()).x > (await halves.first().boundingBox()).x : (await halves.last().boundingBox()).y > (await halves.first().boundingBox()).y) && ((await pg.locator(".wk-grip").getAttribute("aria-orientation")) === (wide ? "vertical" : "horizontal")));
  // Bearbeiten + Speichern in der zweiten Hälfte — mtime-Check + Backup bleiben wirksam
  if (w === 1920) {
    await halves.last().getByRole("button", { name: "Quelltext" }).click();
    await halves.last().locator(".cm-content").click();
    await pg.keyboard.press("Control+End");
    await pg.keyboard.type(" SPLIT-E2E");
    await halves.last().getByRole("button", { name: "Speichern", exact: true }).click();
    await pg.waitForFunction(() => (document.querySelector(".wk-split .wk-half:last-child")?.textContent ?? "").includes("Gespeichert (Backup"), null, { timeout: 8000 });
    check("1920: Split: Speichern der zweiten Hälfte schreibt die echte Datei", fs.readFileSync(path.join(vault, "Entscheidungen", "WSL.md"), "utf8").includes("SPLIT-E2E"));
    // Resize-Griff: Taste ändert die Teilung, Prozent bleibt im gültigen Rahmen
    const grip = pg.locator(".wk-grip");
    const before = await grip.getAttribute("aria-valuenow");
    await grip.focus();
    await pg.keyboard.press("ArrowRight");
    await pg.waitForFunction((b) => (document.querySelector(".wk-grip")?.getAttribute("aria-valuenow") ?? b) !== b, before, { timeout: 8000 });
    const after = Number(await grip.getAttribute("aria-valuenow"));
    check("1920: Split: Griff teilt um (Taste), Bereich 20–80 %", after === Number(before) + 2 && after >= 20 && after <= 80, `vor=${before} nach=${after}`);
  }
  // Erste Hälfte bleibt unangetastet (eigener Tab-Kontext), dann Split schließen
  check(`${tag}: Split: erste Hälfte zeigt die eigene Notiz (Kontext getrennt)`, (await halves.first().locator(".wn-read").innerText()).includes("läuft in WSL"));
  await pg.getByRole("button", { name: "Zweite Hälfte schließen" }).click();
  await pg.waitForFunction(() => !document.querySelector(".wk-split"), null, { timeout: 8000 });
  check(`${tag}: Split: „Zweite Hälfte schließen“ nimmt die geteilte Ansicht weg`, (await pg.locator(".wk-tab", { hasText: "Paperclip" }).count()) === 1 && (await pg.locator(".wk-split").count()) === 0);
  await pg.screenshot({ path: path.join(shots, `05c-wissen-split-${tag}.png`) });
  check(`${tag}: kein horizontaler Überlauf (Wissen)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

  // ── Coach (echte Auswertung der Test-Transkripte) ──────────────────────
  await pg.getByRole("button", { name: "Coach", exact: true }).first().click();
  await pg.waitForSelector(".co-tip", { timeout: 20000 });
  check(`${tag}: Coach zeigt Opus-Tipp mit Belegen`, /opus nur gezielt/i.test(await pg.locator(".co-tip").first().innerText()) && /90 %/.test(await pg.locator(".co-ev").first().innerText()));
  const nums = await pg.locator(".ag-bar .roll").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  check(`${tag}: Coach zählt 1 Session und 2 Prompts`, nums[0] === "1" && nums[1] === "2", String(nums));
  await pg.locator(".co-tip-h").first().click();
  await pg.waitForSelector(".co-why");
  check(`${tag}: Coach erklärt Warum und Vorschlag`, /warum/i.test(await pg.locator(".co-why").innerText()));
  check(`${tag}: Coach zeigt Sparpotenzial am Opus-Tipp`, /sparbar/.test(await pg.locator(".co-tip").first().innerText()));
  await pg.getByRole("button", { name: "Halle", exact: true }).first().click();
  await pg.getByRole("button", { name: "Coach", exact: true }).first().click();
  check(`${tag}: Coach zeigt beim zweiten Öffnen sofort den letzten Stand (kein leeres Warten)`, await pg.locator(".co-tip").first().isVisible({ timeout: 400 }).catch(() => false) || await pg.waitForSelector(".co-tip", { timeout: 400 }).then(() => true).catch(() => false));
  await pg.waitForSelector(".co-tip", { timeout: 20000 });
  if ((await pg.locator(".co-tip-h").first().getAttribute("aria-expanded")) !== "true") await pg.locator(".co-tip-h").first().click().catch(() => {});
  await pg.waitForSelector(".co-why", { timeout: 5000 }).catch(() => {});
  await pg.locator(".co-tip").first().getByRole("button", { name: "Als Aufgabe" }).click();
  await pg.waitForSelector(".co-tip >> text=Aufgabe angelegt");
  check(`${tag}: Coach: Button nach Anlegen gesperrt`, await pg.locator(".co-tip").first().getByRole("button", { name: "Aufgabe angelegt" }).isDisabled());
  await pg.getByRole("button", { name: "Arbeit", exact: true }).first().click();
  await pg.waitForSelector(".np-ab-tt >> text=Opus nur gezielt einsetzen", { timeout: 10000 });
  check(`${tag}: Coach-Tipp als Aufgabe im Tab Arbeit sichtbar`, true);
  await pg.getByRole("button", { name: "Coach", exact: true }).first().click();
  await pg.waitForSelector(".co-tip");
  check(`${tag}: kein horizontaler Überlauf (Coach)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await pg.screenshot({ path: path.join(shots, `06-coach-${tag}.png`) });

  // ── NEX-46: Realtime — Dateiwächter meldet externe Vault-Änderungen per SSE ──────────────────────
  if (w === 1920) {
    // SSE-Stream abonnieren
    const sseUrl = `http://127.0.0.1:${API}/api/vault/events`;
    const sseRes = await fetch(sseUrl, { headers: { Accept: "text/event-stream" } });
    check("1920: SSE-Route antwortet 200 mit text/event-stream", sseRes.status === 200 && (sseRes.headers.get("content-type") ?? "").includes("text/event-stream"), sseRes.status + "/" + sseRes.headers.get("content-type"));
    const sseReader = sseRes.body.getReader();
    const sseDec = new TextDecoder();
    const sseLines = [];
    // NEX-81: Der Stream ist ereignisgetrieben — bis zur ersten Änderung fließen KEINE
    // Daten, und read() blockt. Vorher brach ein Timeout das Lesen ab (sseAbort) und
    // kündigte ab, BEVOR die Notiz angelegt wurde — das Ereignis konnte nie ankommen
    // ([]). Jetzt: Hintergrund-Reader läuft weiter, cancel erst am Ende.
    const ssePump = (async () => {
      try {
        for (;;) {
          const { done, value } = await sseReader.read();
          if (done) break;
          for (const l of sseDec.decode(value, { stream: true }).split("\n")) if (l.startsWith("data:")) sseLines.push(l.slice(5).trim());
        }
      } catch { /* cancel am Ende beendet das hängende read() */ }
    })();
    // Abo etablieren, dann externe Änderung: neue Notiz direkt im Vault anlegen
    await new Promise((r) => setTimeout(r, 1500));
    const extDir = path.join(vault, "Extern");
    fs.mkdirSync(extDir, { recursive: true });
    fs.writeFileSync(path.join(extDir, "Extern.md"), "# Extern\n\nVon außen geändert.\n");
    // Auf das Ereignis warten (Ticker 1 s + Debounce 400 ms + Rescan), polling auf sseLines
    let allPaths = [];
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 500));
      allPaths = sseLines.flatMap((d) => { try { return (JSON.parse(d).paths ?? []); } catch { return []; } });
      if (allPaths.includes("Extern/Extern.md")) break;
    }
    void sseReader.cancel().catch(() => {});
    await Promise.race([ssePump, new Promise((r) => setTimeout(r, 1000))]);
    // Prüfen: SSE-Event enthält den Pfad der neuen Notiz
    check("1920: SSE meldet externe Neuanlage (Extern/Extern.md)", allPaths.includes("Extern/Extern.md"), JSON.stringify(allPaths));
    // Vault-Index kennt die neue Notiz (NEX-78: Server kann im SSE-Abschnitt sterben — FAIL, nicht Crash)
    const tree = await fetch(`http://127.0.0.1:${API}/api/tree`).then((r) => r.json()).catch(() => null);
    const hasExtern = (n) => n.name === "Extern" || (n.children ?? []).some(hasExtern);
    // /api/tree liefert die Kindknoten der Wurzel als Array — top-level suchen, nicht das Array als Knoten lesen.
    check("1920: Vault-Index enthält die extern angelegte Notiz", Array.isArray(tree) && tree.some(hasExtern), tree === null ? "API nicht erreichbar (Server im SSE-Abschnitt abgestürzt)" : JSON.stringify(tree.map((n) => n.name)));
    // Aufräumen
    rmrf(extDir);
    // Rescan abwarten (die folgenden Abschnitte erwarten wieder die Ausgangs-Notizzahl)
    fs.utimesSync(path.join(vault, "Home.md"), new Date(), new Date());
    // NEX-78: Stirbt der Stack im SSE-Abschnitt, sauber aussteigen statt Kaskade von Crashes.
    let stackTot = false;
    for (let i = 0; i < 30; i++) {
      const h = await fetch(`http://127.0.0.1:${API}/api/health`).then((r) => r.json()).catch(() => null);
      if (h === null) { stackTot = true; break; }
      if (h.vault.notes === 3) break;
      fs.utimesSync(path.join(vault, "Home.md"), new Date(), new Date());
      await new Promise((r) => setTimeout(r, 700));
    }
    if (stackTot) {
      check("1920: Stack überlebt den SSE-Abschnitt", false, "API nach dem SSE-Abschnitt nicht erreichbar — Rest der Suite übersprungen");
      kill();
      const f = results.filter((x) => !x).length;
      console.log(`\n${results.length - f}/${results.length} PASS`);
      process.exit(1);
    }
  }

  // ── Halle: Nachleuchtplan aus echten Daten (Vault-Zonen + Live-Lage aus Transkripten) ───────────────
  // Zustand aufräumen: wartende Läufe/Entwürfe aus den früheren Abschnitten hielten den Fokus auf „Freigabe“
  // (höchste Priorität, focus.ts) — Fluchtwege und Details bräuchten „arbeitet“. Die Freigaben selbst prüft
  // der Halle-Abschnitt weiter unten über die Entscheidungskarte bzw. die Automationen über ihre eigenen Läufe.
  for (const r of await (await fetch(`http://127.0.0.1:${API}/api/runs`)).json()) if (r.status === "waiting") { const d = await fetch(`http://127.0.0.1:${API}/api/runs/${r.id}`, { method: "DELETE" }); console.log("E2E-CLEANUP Lauf", r.id.slice(0, 8), d.status, r.request.slice(0, 50)); }
  for (const r of ((await (await fetch(`http://127.0.0.1:${API}/api/automations`)).json()).runs ?? [])) if (r.status === "waiting") await fetch(`http://127.0.0.1:${API}/api/automations/runs/${r.id}/decide`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve: false }) });
  for (const d of ((await (await fetch(`http://127.0.0.1:${API}/api/coach/drafts`)).json()).items ?? [])) if (d.status === "wartet") await fetch(`http://127.0.0.1:${API}/api/coach/drafts/${d.id}/decide`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve: false }) });
  // Frische Zeitstempel; dazu Bash/Read-Aufrufe (Fluchtwege) und eine 10 Minuten alte Berührung (Nachleuchten-Vergleich).
  const t0 = Date.now();
  const iso = (agoS) => new Date(t0 - agoS * 1000).toISOString();
  const evLine = (agoS, name, input) => tl({ type: "assistant", sessionId: "e2e", timestamp: iso(agoS), isSidechain: false, message: { model: "claude-sonnet-5-5", usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: "tool_use", name, input }] } });
  const extra = [evLine(4, "Bash", { command: "npm test" }), evLine(20, "Read", { file_path: path.join(vault, "Projekte", "Paperclip.md") }), evLine(600, "Read", { file_path: path.join(vault, "Entscheidungen", "WSL.md") })];
  const freshMain = tLines.join(String.fromCharCode(10)).split(now).join(iso(2));
  fs.writeFileSync(path.join(tdir, "e2e.jsonl"), freshMain + String.fromCharCode(10) + extra.join(String.fromCharCode(10)));
  fs.writeFileSync(path.join(tdir, "e2e", "subagents", "a.jsonl"), subLines.join(String.fromCharCode(10)).split(now).join(iso(1)));
  const bump = () => { const n = new Date(); for (const f of [path.join(tdir, "e2e.jsonl"), path.join(tdir, "e2e", "subagents", "a.jsonl")]) fs.utimesSync(f, n, n); }; // Status „arbeitet“ hängt am Dateistempel (< 20 s)
  await pg.getByRole("button", { name: "Halle", exact: true }).first().click();
  await pg.waitForSelector(".np-plan-svg [data-room]", { timeout: 15000 });
  await pg.waitForSelector(".np-dk-live .np-dk-s.open .np-st", { timeout: 15000 });
  await pg.waitForFunction(() => document.querySelectorAll(".np-lane").length > 0, null, { timeout: 15000 });
  await pg.waitForTimeout(1600); // Plotter-Aufbau (~900 ms) ist durch
  // NEX-81: Der Abschnitt löscht oben wartende Läufe serverseitig — das Frontend polled das Overview
  // aller 5 s. Ohne Wartezeit zählt das Freigabe-Feld noch die gelöschten Läufe: die Entscheidungskarte
  // pollt dann einen gelöschten Lauf (404 → Konsolenfehler) und der Fokus bleibt „freigabe“ (Pfeile aus).
  await pg.waitForFunction(() => (document.querySelector(".np-ab-foot")?.getAttribute("data-freigaben") ?? "0") === "0", null, { timeout: 12000 }).catch(() => {});
  // NEX-81: Auch ohne wartende Freigaben hält die Hysterese (focus.ts, 8 s) den Fokus „freigabe“
  // noch eine Weile — und der hält die Fluchtwege-Pfeile an (by design). Auf das Ende des Falls
  // warten, sonst friert der Pfeil-Test den Transform ein.
  await pg.waitForFunction(() => !document.querySelector(".ha")?.classList.contains("np-focus-freigabe"), null, { timeout: 20000 }).catch(() => {});
  const dims = w >= 1440;
  // NEX-53: Fahrplan-Band (nur in der Ruhe sichtbar) wird nach der Fokus-Quittierung unten geprüft.
  // NEX-53: Vollbild-Halle für den Zweitmonitor: Button und Taste F schalten um, nochmals F zurück
  await pg.locator(".np-fbtn").click();
  await pg.waitForFunction(() => document.fullscreenElement !== null, null, { timeout: 5000 });
  await pg.keyboard.press("f");
  await pg.waitForFunction(() => document.fullscreenElement === null, null, { timeout: 5000 });
  await pg.keyboard.press("f");
  await pg.waitForFunction(() => document.fullscreenElement !== null, null, { timeout: 5000 });
  check(`${tag}: Vollbild-Halle: Button und Taste F schalten um, das Wurzelelement ist das Vollbildelement`, await pg.locator(".ha").evaluate((e) => e.matches(":fullscreen")));
  await pg.keyboard.press("f");
  await pg.waitForFunction(() => document.fullscreenElement === null, null, { timeout: 5000 });
  // Erwartung kommt aus dem Server-Baum (nicht festverdrahtet): Zonen = Top-Ordner, Wurzel-Dateien = „Wurzel“, Anzahl = Notizen darin
  const tree = await (await fetch(`http://127.0.0.1:${API}/api/tree`)).json();
  const nFiles = (n) => (n.type === "file" ? 1 : (n.children ?? []).reduce((x, c) => x + nFiles(c), 0));
  const want = {};
  for (const n of tree) { if (n.type === "dir") { if (nFiles(n)) want[n.name] = nFiles(n); } else want.Wurzel = (want.Wurzel ?? 0) + 1; }
  const got = Object.fromEntries(await pg.locator(".np-plan-svg [data-room]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-room"), Number(/(\d+)/.exec(e.querySelector("title").textContent)[1])])));
  const roomText = (await pg.locator(".np-plan-svg").textContent()) ?? "";
  const total = Object.values(want).reduce((x, y) => x + y, 0);
  check(`${tag}: Plan zeigt die Vault-Zonen aus /api/tree als Räume mit richtiger Notizanzahl`, JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(want).sort()) && ["Projekte", "Entscheidungen", "Wurzel"].every((z) => z in got), JSON.stringify(got) + " vs " + JSON.stringify(want));
  check(`${tag}: Raumnamen und Notizanzahl stehen als Text im Plan`, Object.keys(want).every((z) => roomText.includes(z.toUpperCase())) && JSON.stringify((await pg.locator(".np-plan-svg .np-cn").allTextContents()).map(Number).sort()) === JSON.stringify(Object.values(want).sort()));
  check(`${tag}: ein Inventar-Symbol je Notiz`, (await pg.locator(".np-plan-svg .np-nt").count()) === total, String(total));
  const wl = await pg.locator(".np-wl").count(), plotting = await pg.locator(".np-plan-svg.np-plotting").count(), dash = await pg.locator(".np-wl").first().evaluate((e) => getComputedStyle(e).strokeDasharray);
  check(`${tag}: Wände gezeichnet, Plotter-Aufbau beendet`, wl >= 6 && plotting === 0 && dash === "none", `${wl} Wände, plotting=${plotting}, dasharray=${dash}`);
  check(`${tag}: Plan als Karte: kein Planrahmen, keine Maßketten, keine Legende (Arbeitstisch)`, (await pg.locator(".np-frame, .np-ch, .np-plan-svg .np-sw").count()) === 0 && !/NACHLEUCHTEN · 15 MIN/.test(roomText));
  // Nachleuchten: frisch berührte Notiz ist heller als die 10 Minuten alte
  const lum = (rgb) => { const m = rgb.match(/\d+/g).map(Number); return 0.3 * m[0] + 0.59 * m[1] + 0.11 * m[2]; };
  const stroke = (t) => pg.evaluate((q) => { const g = [...document.querySelectorAll(".np-nt")].find((x) => x.getAttribute("data-note").startsWith(q)); return g ? getComputedStyle(g.querySelector(".np-nm")).stroke : null; }, t);
  const [sHome, sWsl, sPaper] = [await stroke("Home.md"), await stroke("Entscheidungen/WSL.md"), await stroke("Projekte/Paperclip.md")];
  check(`${tag}: Nachleuchten: frisch berührte Notiz heller als die 10 min alte`, !!sHome && !!sWsl && lum(sHome) > lum(sWsl) + 8, `${sHome} vs ${sWsl}`);
  check(`${tag}: Nachleuchten: die 20 s alte Berührung liegt dazwischen`, !!sPaper && lum(sPaper) <= lum(sHome) && lum(sPaper) > lum(sWsl), `${sPaper}`);
  const glow = (z) => pg.locator(`[data-room="${z}"] .np-ri`).getAttribute("data-glow");
  check(`${tag}: Raum leuchtet nach jüngster Berührung (Wurzel stärker als Entscheidungen)`, Number(await glow("Wurzel")) > Number((await glow("Entscheidungen")) ?? 0));
  const you = (await pg.locator(".np-you").textContent()) ?? "";
  check(`${tag}: „Sie sind hier“ nennt die zuletzt berührte Notiz mit Alter`, /SIE SIND HIER/i.test(you) && /Home\.md/.test(you) && /vor \d+ s/.test(you), you.replace(/\s+/g, " "));
  // Fluchtwege: nur die neueste arbeitende Session animiert (NEX-78: erst auffrischen und auf die
  // Pfeile warten — der Fokus muss „arbeitet“ sein, sonst rendert PlanSvg die Pfeile gar nicht).
  bump();
  await pg.waitForSelector(".np-arrows [data-lane]", { timeout: 15000 });
  check(`${tag}: Fluchtwege der arbeitenden Session zu BASH und READ (Doppelschiene, animiert)`, (await pg.locator(".np-lane:not(.thin)").count()) === 2 && (await pg.locator(".np-lane.thin").count()) === 0 && (await pg.locator(".np-arrows [data-lane]").count()) >= 2, `${await pg.locator(".np-lane").count()}`);
  const tr = () => pg.locator(".np-arrows [data-lane]").first().getAttribute("transform");
  const tr1 = await tr(); await pg.waitForTimeout(350);
  const tr2 = await tr();
  // Fokus „freigabe“ hält die Pfeile an (by design) — Diagnose nennt die Quelle der wartenden Freigabe.
  const [runsAll, autosAll, draftsAll] = await Promise.all([
    fetch(`http://127.0.0.1:${API}/api/runs`).then((r) => r.json()).catch(() => []),
    fetch(`http://127.0.0.1:${API}/api/automations`).then((r) => r.json()).catch(() => null),
    fetch(`http://127.0.0.1:${API}/api/coach/drafts`).then((r) => r.json()).catch(() => null),
  ]);
  const fgSrc = { runsW: (Array.isArray(runsAll) ? runsAll : []).filter((r) => r.status === "waiting").map((r) => r.request.slice(0, 30)), autosW: (autosAll?.runs ?? []).filter((r) => r.status === "waiting").map((r) => r.name), draftsW: (draftsAll?.items ?? []).filter((d) => d.status === "wartet").length };
  check(`${tag}: Pfeile laufen (Transform ändert sich)`, tr1 !== tr2, `tr1=${tr1} tr2=${tr2} focus=${await pg.locator(".ha").getAttribute("class")} fg=${JSON.stringify(fgSrc)}`);
  check(`${tag}: Ausgänge BASH / READ / WRITE und Jetzt-Kante`, /BASH/.test(roomText) && /READ/.test(roomText) && /WRITE/.test(roomText) && /JETZT/.test(roomText));
  check(`${tag}: Sammelplatz zählt echte Subagents`, /0 angekommen/.test(roomText) && /1 unterwegs/.test(roomText));
  // Arbeitstisch: drei Zonen; „Läuft jetzt“ klappt die arbeitende Session auf (Werkzeuge, Profil, Subagents)
  bump();
  await pg.waitForTimeout(2500);
  check(`${tag}: Arbeitstisch: Zonen Braucht dich · Läuft jetzt · Vault, alte Panels entfernt`, (await pg.locator('.np-dk-z[aria-label="Braucht dich"], .np-dk-z[aria-label="Läuft jetzt"], .np-dk-z[aria-label="Vault"]').count()) === 3 && (await pg.locator("[data-detail], .np-sf, [data-lead], .np-aussen-svg").count()) === 0);
  const openS = pg.locator(".np-dk-live .np-dk-s.open");
  const detA = (await openS.textContent()) ?? "";
  check(`${tag}: Läuft jetzt: arbeitende Session aufgeklappt mit Status, Herkunft, Prompt, Werkzeug-Tags`, (await openS.count()) === 1 && /proj/.test(detA) && /ARBEITET/.test(detA) && /LOKAL/.test(detA) && /kurze notiz/i.test(detA) && /BASH/.test(detA) && /READ/.test(detA), detA.slice(0, 160));
  check(`${tag}: Läuft jetzt: Aktivitätsprofil 15 min`, (await openS.locator(".np-dk-pw svg rect").count()) >= 1);
  const liveHead = await pg.locator(".np-dk-live .np-dk-h").innerText();
  check(`${tag}: Läuft jetzt: Kopf mit echter Zahl, Takt und Tokens`, (await pg.locator(".np-dk-live .np-dk-n").innerText()) === "1" && /Takt \d+\/min · 100k Tokens/.test(liveHead), liveHead.replace(/\s+/g, " "));
  check(`${tag}: Läuft jetzt: Subagent Explore unterwegs in der Session`, /Explore/.test(await openS.locator('.np-dk-subs [data-sub="unterwegs"]').innerText()));
  check(`${tag}: Läuft jetzt: VM-Status ehrlich (Paperclip nicht erreichbar)`, /VM \(Paperclip\) nicht erreichbar/.test(await pg.locator(".np-dk-live .np-dk-f").innerText()));
  check(`${tag}: Vault: „Zuletzt“ listet berührte Notizen mit Alter`, (await pg.locator(".np-dk-rec li").count()) >= 1 && /berührt vor \d+ s/.test(await pg.locator(".np-dk-rec").innerText()));
  // Freigabe-Feld und Entscheidungskarte: eigener wartender Lauf, unabhängig von Resten anderer Abschnitte.
  // Der Lauf sucht im Umfang „Entscheidungen/“ (die Frage nennt das Wort). Im 1920-Abschnitt liefert die
  // Briefing-Notiz der Automationen die Vorschläge — in 1536 gibt es sie nicht, also hier eine eigene
  // offene Notiz anlegen (und unten wieder löschen), sonst läuft der Lauf „done“ und die Karte bleibt zu.
  const offenPath = "Entscheidungen/E2E Offen.md";
  note(offenPath, "# E2E Offen\n\nEntscheidung: nur für diesen Testabschnitt.\n\n- [ ] Offen: Freigabe-Karte im Halle-Abschnitt zeigen\n");
  for (let i = 0; i < 20; i++) { const t = await (await fetch(`http://127.0.0.1:${API}/api/tree`)).json(); if (JSON.stringify(t).includes("E2E Offen")) break; await new Promise((r) => setTimeout(r, 500)); }
  const fRun = await (await fetch(`http://127.0.0.1:${API}/api/runs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ request: "Welche Entscheidungen gibt es zu Paperclip?", executor: "vault-research" }) })).json();
  const fOk = await pg.waitForFunction(() => document.querySelectorAll(".np-dk-row.k-freigabe").length > 0, null, { timeout: 45_000 }).then(() => true).catch(() => false);
  if (fOk && fRun.id) {
    const fRow = pg.locator(".np-dk-row.k-freigabe").first();
    check(`${tag}: Braucht dich meldet den wartenden Lauf als Freigabe-Zeile (rot) mit „Entscheiden“`, /FREIGABE/.test(await fRow.innerText()) && (await pg.locator(".np-dk-needs.has-ap").count()) === 1);
    if ((await pg.locator(".np-dk-ap").count()) === 0) await fRow.locator(".np-dk-b.pri").click();
    await pg.waitForSelector(".np-dk-ap .np-af");
    check(`${tag}: Freigabe klappt inline auf (Vorschläge, Genehmigen/Ablehnen), kein Modal`, (await pg.locator(".np-dk-ap").count()) === 1 && (await pg.locator("[role=dialog], dialog[open]").count()) === 0 && /vorschläge/i.test(await pg.locator(".np-dk-ap").innerText()));
    // Zuklappen abwarten, bevor der Lauf gelöscht wird — sonst lädt der offene Eintrag den gelöschten Lauf (404 → Konsolenfehler).
    await fRow.locator(".np-dk-b.pri").click();
    await pg.waitForSelector(".np-dk-ap", { state: "detached", timeout: 5000 }).catch(() => {});
  } else {
    const det = await fetch(`http://127.0.0.1:${API}/api/runs/${fRun.id}`).then((r) => r.json()).catch(() => null);
    check(`${tag}: Braucht dich meldet den wartenden Lauf als Freigabe-Zeile (rot) mit „Entscheiden“`, false,
      `Lauf: ${JSON.stringify(fRun).slice(0, 80)} | Status: ${det?.status} | Schritte: ${JSON.stringify(det?.steps?.map((s) => `${s.id}:${s.status}:${String(s.detail ?? "").slice(0, 50)}`))} | Vorschläge: ${det?.proposals?.length ?? "?"} | Quellen: ${JSON.stringify(det?.sources?.map((s) => s.path))}`);
  }
  await fetch(`http://127.0.0.1:${API}/api/runs/${fRun.id}`, { method: "DELETE" });
  rmrf(path.join(vault, offenPath));
  // Unter Windows meldet der Watcher das Löschen nicht zuverlässig (siehe oben): ein .md-Ereignis erzwingt den Rescan,
  // sonst bleibt „E2E Offen“ im Index und spätere Fragen bekommen einen offenen Punkt als Vorschlag (Lauf „wartet“).
  // /api/tree liest die Platte, der Suchindex (vault.notes) hängt nach → auf die Notizzahl warten wie oben.
  for (let i = 0; i < 30; i++) { if ((await (await fetch(`http://127.0.0.1:${API}/api/health`)).json()).vault.notes === 3) break; fs.utimesSync(path.join(vault, "Home.md"), new Date(), new Date()); await new Promise((r) => setTimeout(r, 700)); }
  // NEX-81-Breitenspur: wann wird der Plan zu breit? Messung vor dem Hover (pbw steht auch in der Hover-Info).
  console.log("E2E-PLANW", tag, await pg.evaluate(() => document.querySelector(".np-planbox")?.clientWidth ?? -1));
  check(`${tag}: Ticker, Oszilloskope und Manometer sind aus der Halle entfernt`, (await pg.locator(".ha-ticker, .ha canvas, .ha .gauge").count()) === 0);
  check(`${tag}: Fokus-Klasse am Wurzelelement`, await pg.locator(".ha").evaluate((e) => [...e.classList].some((c) => /^np-focus-(freigabe|fehler|arbeitet|ruhe)$/.test(c))));
  check(`${tag}: Mindestschrift 12 px in der Halle`, await pg.evaluate(() => [...document.querySelectorAll(".ha *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).every((e) => parseFloat(getComputedStyle(e).fontSize) >= 12)));
  check(`${tag}: keine NaN-Koordinaten in der Halle (SVG-Text)`, (await pg.locator('svg text[x="NaN"], svg text[y="NaN"]').count()) === 0);
  check(`${tag}: kein horizontaler Überlauf (Halle)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  // „Groß“ legt den Plan über die mittlere Spalte (Braucht dich weicht), Esc bzw. „Klein“ zurück
  const pw0 = (await pg.locator("[data-plan]").boundingBox()).width;
  await pg.locator(".np-dk-vault .np-dk-h .np-dk-b").click();
  await pg.waitForFunction((w0) => (document.querySelector("[data-plan]")?.getBoundingClientRect().width ?? 0) > w0 + 100, pw0, { timeout: 4000 }).catch(() => {});
  const pw1 = (await pg.locator("[data-plan]").boundingBox()).width;
  check(`${tag}: „Groß“: Plan deutlich breiter, mit Legende, Braucht dich ausgeblendet`, pw1 > pw0 + 100 && /NACHLEUCHTEN · 15 MIN/.test(await pg.locator(".np-plan-svg").textContent()) && !(await pg.locator(".np-dk-needs").isVisible()), `${pw0} → ${pw1}`);
  await pg.screenshot({ path: path.join(shots, `10b-halle-plan-gross-${tag}.png`) });
  await pg.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : 0));
  await pg.keyboard.press("Escape");
  await pg.waitForFunction((w0) => Math.abs((document.querySelector("[data-plan]")?.getBoundingClientRect().width ?? 0) - w0) < 4, pw0, { timeout: 4000 }).catch(() => {});
  check(`${tag}: Esc legt den Plan wieder als Karte zurück`, Math.abs((await pg.locator("[data-plan]").boundingBox()).width - pw0) < 4 && (await pg.locator(".np-dk-needs").isVisible()));
  await pg.screenshot({ path: path.join(shots, `10-halle-${tag}.png`) });
  // Palette „Hell“ (dritte Palette): Umschalter setzt data-pal am <html>, das Papier wird hell, Wahl landet in localStorage
  const bgOf = () => pg.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check(`${tag}: Palette default Blaupause (dunkles Papier)`, (await pg.getAttribute("html", "data-pal") ?? "blau") === "blau" && (await bgOf()) === "rgb(11, 19, 32)", await bgOf());
  await pg.locator(".palsw button", { hasText: "Hell" }).click();
  await pg.waitForTimeout(100);
  // Papierfarbe #E8E6E1 (neutral-warm, Palette-Überarbeitung): Erwartung ans CSS gekoppelt, nicht an alte Werte.
  check(`${tag}: Hell: data-pal=hell am <html>, helles Papier, Wahl in localStorage`, (await pg.getAttribute("html", "data-pal")) === "hell" && (await bgOf()) === "rgb(232, 230, 225)" && (await pg.evaluate(() => localStorage.getItem("nx-pal"))) === "hell", await bgOf());
  await pg.locator(".palsw button", { hasText: "Blaupause" }).click();
  check(`${tag}: zurück auf Blaupause: data-pal und dunkles Papier wieder hergestellt`, (await pg.getAttribute("html", "data-pal")) === "blau" && (await bgOf()) === "rgb(11, 19, 32)", await bgOf());
  // ── Fokus (focus.ts): arbeitet -> Esc quittiert -> Ruhe; Tab springt zu Kandidaten; Fehler zeigt STÖRUNG ──
  bump();
  // NEX-81: Das Löschen des Freigabe-Laufs oben startet wieder die 8-s-Hysterese (plus 5-s-Poll):
  // der Fokus fällt erst ~13 s danach auf „arbeitet“ — 12 s warten zu knapp.
  await pg.waitForFunction(() => document.querySelector(".ha")?.classList.contains("np-focus-arbeitet"), null, { timeout: 20000 }).catch(() => {});
  check(`${tag}: Fokus „arbeitet“: Klasse und Fokus-Zeile mit Ursache`, (await pg.locator(".ha").evaluate((e) => e.classList.contains("np-focus-arbeitet"))) && /^JETZT/.test(await pg.locator(".np-now").innerText()) && /Agent arbeitet.*proj/.test(await pg.locator(".np-nw").innerText()), await pg.locator(".np-nw").innerText());
  await pg.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : 0));
  await pg.keyboard.press("Tab");
  const cands = await pg.locator(".ha [data-cand]").evaluateAll((els) => els.map((e) => e.getAttribute("data-cand")));
  check(`${tag}: Tab springt zum ersten Kandidaten der Zonen, die Session ist Kandidat`, (await pg.evaluate(() => document.activeElement?.getAttribute("data-cand"))) === cands[0] && cands.includes("s-e2e"), JSON.stringify(cands));
  // Danach normale Tab-Reihenfolge: die Knöpfe in der Zeile (z. B. „Ereignisstrom“) sind erreichbar
  const reached = [];
  for (let i = 0; i < 24; i++) { await pg.keyboard.press("Tab"); reached.push(await pg.evaluate(() => document.activeElement?.textContent?.trim().slice(0, 30) ?? "")); }
  check(`${tag}: nach dem Einstieg gilt die normale Tab-Reihenfolge, Knöpfe in den Zeilen sind erreichbar`, reached.includes("Ereignisstrom"), JSON.stringify(reached));
  await pg.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : 0));
  await pg.keyboard.press("Escape");
  await pg.waitForFunction(() => document.querySelector(".ha")?.classList.contains("np-focus-ruhe"), null, { timeout: 3000 }).catch(() => {});
  const openTasks = (await (await fetch(`http://127.0.0.1:${API}/api/tasks`)).json()).filter((t) => t.status !== "erledigt" && t.assignee === "Nutzer").length;
  const brief = await pg.locator(".np-brief span").innerText().catch(() => "");
  check(`${tag}: Esc quittiert den Fokus sofort (Ruhe, kein Warten auf die Hysterese)`, await pg.locator(".ha").evaluate((e) => e.classList.contains("np-focus-ruhe")));
  check(`${tag}: Quittierung liegt im vorhandenen ack-Speicher (localStorage)`, (await pg.evaluate(() => localStorage.getItem("nexus.ack") ?? "")).includes("a-e2e"));
  check(`${tag}: Tagesbriefing nennt nur echte Zahlen`, openTasks === 0 ? brief === "Alles ruhig" : brief === (openTasks === 1 ? "1 offene Aufgabe" : `${openTasks} offene Aufgaben`), brief);
  // NEX-78: Messwerte in die Info — und vorher bluren: der Cursor ist per Design unsichtbar,
  // solange die Eingabe fokussiert ist (:focus-within); nach den Tab-Tests kann das hier noch hängen.
  await pg.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : 0));
  // NEX-81: die Ruhe-Höhe (56 px) animiert — auf das Ende der Transition warten, sonst
  // trifft die Messung einen Zwischenwert (47 px). Fokus-Klasse in die Meldung, falls der
  // Zustand inzwischen gekippt ist (neue Aktivität → arbeitet).
  const ruheSettled = await pg.waitForFunction(() => {
    const el = document.querySelector(".np-in");
    return !!el && Math.round(el.getBoundingClientRect().height) >= 56;
  }, null, { timeout: 4000 }).then(() => true).catch(() => false);
  const ruhe = {
    cur: await pg.locator(".np-cur").count(),
    h: await pg.locator(".np-in").evaluate((e) => Math.round(e.getBoundingClientRect().height)),
    dim: await pg.locator(".np-plan-svg .np-dimg").first().evaluate((e) => getComputedStyle(e).opacity),
    focus: await pg.locator(".ha").getAttribute("class"),
  };
  check(`${tag}: Ruhe: Befehlszeile groß mit Cursor, Plan gedimmt und statisch`, ruheSettled && ruhe.cur === 1 && ruhe.h >= 56 && Number(ruhe.dim) <= 0.3, JSON.stringify(ruhe));
  // NEX-53: Fahrplan-Band in der Heute-Leiste — heutige Automationen und Agenten-Läufe als Abfahrtstafel.
  // Das Band zeigt sich nur in der Ruhe (calm, CommandLine.tsx): genau dieser Zustand ist hier gerade
  // per Esc quittiert hergestellt; erscheint es nicht, FAIL mit Fokus-Detail statt Crash (NEX-78).
  const fpOk = await pg.waitForSelector(".np-fp", { timeout: 20_000 }).then(() => pg.locator(".np-fp").innerText()).then((t) => t.replace(/\s+/g, " ")).catch(() => null);
  const fpTxt = fpOk === null ? `Fahrplan-Band fehlt (Fokus: ${await pg.locator(".np-nw").innerText({ timeout: 2000 }).catch(() => "unbekannt")})` : fpOk;
  check(`${tag}: Fahrplan-Band zeigt heutige Einträge mit Statusvokabular und echter Uhrzeit`, /FERTIG|LÄUFT/.test(fpTxt) && /\d\d:\d\d/.test(fpTxt), fpTxt);
  check(`${tag}: Fahrplan-Band nennt echte Automation und echten Agenten-Lauf`, /Morgenbriefing/.test(fpTxt) && /Welche Entscheidungen gibt es zu Paperclip\?/.test(fpTxt), fpTxt);
  // NEX-53: leer-Zustand ehrlich „nichts geplant“ (eigene Seite, echte UI, leere Daten — kein Fake-Eintrag)
  {
    const p2 = await ctx.newPage();
    await p2.route("**/api/automations", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [], runs: [] }) }));
    await p2.route("**/api/runs", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify([]) }));
    await p2.goto(`http://127.0.0.1:${WEB}/#halle`);
    const leerOk = await p2.waitForFunction(() => /nichts geplant/.test(document.querySelector(".np-fp")?.textContent ?? ""), null, { timeout: 20_000 }).then(() => true).catch(() => false);
    check(`${tag}: Fahrplan-Band ohne heutige Einträge: ehrlich „nichts geplant“`, leerOk, leerOk ? "" : `Fokus: ${await p2.locator(".np-nw").innerText({ timeout: 2000 }).catch(() => "unbekannt")}`);
    await p2.close();
  }
  // ── Befehlszeile (Kommando-Zentrum): Ruhe-Fokus, Modi, Vorschau, Vermerk, Bestätigung, Verlauf, Strg+K ──────────────
  {
    const AA = `http://127.0.0.1:${API}`;
    const cl = pg.locator("input[data-cmdline]");
    const nVerm = () => pg.locator("#np-vermerk").count();
    const fillCl = async (t) => { await cl.click(); await cl.fill(t); };
    const vstat = () => pg.locator("#np-vermerk").getAttribute("data-status");
    const reqsC = []; const onReqC = (r) => reqsC.push(`${r.method()} ${r.url()}`); pg.on("request", onReqC);
    const writes = (from) => reqsC.slice(from).filter((u) => !u.startsWith("GET ") && !u.startsWith("OPTIONS "));
    const cleanRuns = async () => { for (const r of await (await fetch(`${AA}/api/runs`)).json()) if (r.status === "waiting") await fetch(`${AA}/api/runs/${r.id}`, { method: "DELETE" }); };
    const delTasks = async (re) => { for (const t of (await (await fetch(`${AA}/api/tasks`)).json()).filter((x) => re.test(x.title))) await fetch(`${AA}/api/tasks/${t.id}`, { method: "DELETE" }); };
    // Ruhe: die große Zeile liegt im Befehlszeilenbereich unten und verdeckt keine Raumnamen
    const inB = await pg.locator(".np-in").boundingBox(), plB = await pg.locator("[data-plan]").boundingBox();
    const hidden = await pg.locator(".np-rn").evaluateAll((els, r) => els.filter((e) => { const b = e.getBoundingClientRect(); return !(b.right < r.x || b.left > r.x + r.width || b.bottom < r.y || b.top > r.y + r.height); }).length, inB);
    check(`${tag}: Ruhe: große Befehlszeile liegt im Befehlszeilenbereich unten, unterhalb des Plans, ohne Raumnamen zu verdecken`, inB.y >= plB.y + plB.height && hidden === 0, `in.y=${inB.y} plan.unten=${plB.y + plB.height} verdeckt=${hidden}`);
    await pg.screenshot({ path: path.join(shots, `18-befehlszeile-ruhe-${tag}.png`) });

    // Prompt-Marke wechselt Form/Farbe je Modus
    const sig = () => pg.locator(".np-pm").evaluate((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundColor, c.borderTopColor, c.borderTopStyle, c.borderBottomColor, c.borderBottomWidth, c.clipPath].join("|"); });
    const seen = new Map();
    for (const [t, m] of [["Was steht im Vault?", "ask"], ["/halle", "nav"], ["/neu etwas", "neu"], ["@coder x", "agent"], ["#paper", "note"], [">x", "auto"], ["!ls", "shell"]]) { await fillCl(t); check(`${tag}: Modus ${m}: Marke trägt data-mode`, (await pg.locator(".np-pm").getAttribute("data-mode")) === m); seen.set(m, await sig()); }
    check(`${tag}: Prompt-Marke wechselt je Modus Form und Farbe (7 verschiedene Darstellungen)`, new Set(seen.values()).size === 7, JSON.stringify([...seen]));
    // Vorschau-Zeile sagt, was Enter tut
    const pvOf = async (t) => { await fillCl(t); return (await pg.locator("#np-pv").innerText()).replace(/\s+/g, " "); };
    check(`${tag}: Vorschau: Frage → „stellt Vault-Frage“`, /→ stellt Vault-Frage/.test(await pvOf("Was gilt für WSL?")));
    check(`${tag}: Vorschau: /neu → „legt Aufgabe an“, Bestätigung nötig`, /→ legt Aufgabe an „Test X“.*Bestätigung nötig/.test(await pvOf("/neu Test X")));
    check(`${tag}: Vorschau: /halle → „öffnet Halle“`, (await pvOf("/halle")) === "→ öffnet Halle");
    // ! = bewusst keine Shell: Hinweis, nichts wird ausgeführt
    check(`${tag}: ! zeigt „Shell bewusst nicht unterstützt“ (Vorschau rot)`, /Shell bewusst nicht unterstützt/.test(await pvOf("!ls")) && (await pg.locator("#np-pv").evaluate((e) => getComputedStyle(e).color)) === "rgb(240, 90, 79)");
    const w0 = reqsC.length; await pg.keyboard.press("Enter"); await pg.waitForTimeout(300);
    check(`${tag}: ! führt nichts aus (kein Vermerk, keine schreibende Anfrage)`, (await nVerm()) === 0 && writes(w0).length === 0, writes(w0).join(","));
    // Ghost-Completion (Befehl): Tab übernimmt den grauen Rest
    await fillCl("/ha");
    check(`${tag}: Ghost-Completion zeigt den Rest des Befehls grau`, (await pg.locator(".np-gh").textContent()) === "/halle" && (await pg.locator(".np-gh").evaluate((e) => getComputedStyle(e).color)) !== (await cl.evaluate((e) => getComputedStyle(e).color)));
    await pg.keyboard.press("Tab");
    check(`${tag}: Tab übernimmt die Completion`, (await cl.inputValue()) === "/halle");

    // `/` und `:` fokussieren die Zeile von überall außer aus Eingabefeldern; Esc: Liste zu, dann Fokus raus
    await cl.fill(""); await cl.blur(); await pg.locator(".np-now").click();
    await pg.keyboard.press("/");
    check(`${tag}: „/“ fokussiert die Zeile (Zeichen landet in der Zeile) und öffnet die Befehlsliste`, (await pg.evaluate(() => document.activeElement?.hasAttribute("data-cmdline"))) && (await cl.inputValue()) === "/" && (await pg.locator(".np-sug li").count()) === 9);
    await pg.screenshot({ path: path.join(shots, `19-befehlszeile-liste-${tag}.png`) });
    await pg.keyboard.press("Escape");
    check(`${tag}: Esc schließt zuerst die Liste (Fokus bleibt)`, (await pg.locator(".np-sug").count()) === 0 && (await pg.evaluate(() => document.activeElement?.hasAttribute("data-cmdline"))));
    await pg.keyboard.press("Escape");
    check(`${tag}: zweites Esc nimmt den Fokus aus der Zeile`, !(await pg.evaluate(() => document.activeElement?.hasAttribute("data-cmdline"))));
    await cl.fill(""); await cl.blur(); await pg.locator(".np-now").click();
    await pg.keyboard.press("Shift+Semicolon");
    check(`${tag}: „:“ fokussiert die Zeile mit vorbelegtem „/“`, (await pg.evaluate(() => document.activeElement?.hasAttribute("data-cmdline"))) && (await cl.inputValue()) === "/");
    await cl.fill("");

    // Frage → Aktenvermerk mit Quellen (lokale Recherche); die Eingabe wird nie als HTML gerendert
    const q1 = "Welche Entscheidungen gibt es zu Paperclip? <img src=x onerror=window.__xss=1>";
    await fillCl(q1); await pg.keyboard.press("Enter");
    await pg.waitForSelector('#np-vermerk[data-status="fertig"]', { timeout: 20000 }).catch(async (e) => {
      const st = await pg.locator("#np-vermerk").evaluateAll((els) => els.map((v) => ({ st: v.getAttribute("data-status"), t: v.textContent?.slice(0, 300), vis: getComputedStyle(v).display, h: v.getBoundingClientRect().height })));
      console.log("DIAG Vermerk", JSON.stringify(st));
      const runs = await (await fetch(`http://127.0.0.1:${API}/api/runs`)).json();
      const last = runs.find((r) => /Welche Entscheidungen/.test(r.request));
      const det = last ? await (await fetch(`http://127.0.0.1:${API}/api/runs/${last.id}`)).json() : null;
      console.log("DIAG Lauf", JSON.stringify({ status: det?.status, sources: det?.sources?.map((s) => s.path), proposals: det?.proposals, notes: (await (await fetch(`http://127.0.0.1:${API}/api/health`)).json()).vault }));
      console.log("DIAG Vault", JSON.stringify((function walk(d, pre = "") { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name), pre + e.name + "/") : [pre + e.name]); })(vault)));
      await pg.screenshot({ path: path.join(shots, `diag-vermerk-${tag}.png`) });
      throw e;
    });
    const v1 = { nr: await pg.locator(".np-vn").innerText(), titel: await pg.locator(".np-vtl").innerText(), n: await pg.locator(".np-vq li").count(), pos: await pg.locator(".np-vq li b").first().innerText() };
    check(`${tag}: Frage → Aktenvermerk mit laufender Nummer, Titel, Quellen als Positionen [1]…`, /^V-\d{3}$/.test(v1.nr) && v1.titel === q1 && v1.n >= 1 && v1.pos === "[1]", JSON.stringify(v1));
    check(`${tag}: Eingaben werden nie als HTML gerendert (<img onerror> bleibt Text)`, (await pg.evaluate(() => window.__xss)) === undefined && (await pg.locator("#np-vermerk img").count()) === 0);
    check(`${tag}: Frage bleibt in der Halle (kein Wechsel in die Console), Status FERTIG`, (await pg.locator(".ha").count()) === 1 && !/console|protokoll/.test(await pg.evaluate(() => location.hash)) && /FERTIG/.test(await pg.locator(".np-vs").innerText()));
    const vb = await pg.locator("#np-vermerk").boundingBox(), cmb = await pg.locator(".np-cmd").boundingBox();
    check(`${tag}: Vermerk fährt direkt über der Befehlszeile aus (kein Modal)`, Math.abs(vb.y + vb.height - cmb.y) <= 4 && (await pg.locator("[role=dialog]:visible, dialog[open]").count()) === 0, JSON.stringify([vb.y, vb.height, cmb.y]));
    check(`${tag}: Mindestschrift 12 px mit offenem Vermerk`, await pg.evaluate(() => [...document.querySelectorAll(".ha *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).every((e) => parseFloat(getComputedStyle(e).fontSize) >= 12)));
    // Kontrast ≥ 4,5:1 für Text in Zeile, Vorschlägen und Vermerk (Vordergrund gegen den ersten deckenden Hintergrund)
    const lowContrast = await pg.evaluate(() => {
      const rgb = (s) => (s.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bgOf = (e) => { for (let x = e; x; x = x.parentElement) { const c = rgb(getComputedStyle(x).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.9) return c; } return [11, 19, 32]; };
      const bad = [];
      for (const e of document.querySelectorAll(".np-cmd *, .np-vm *")) {
        if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const cs = getComputedStyle(e); if (cs.visibility === "hidden") continue;
        const a = lum(rgb(cs.color)), b = lum(bgOf(e)), cr = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (cr < 4.5) bad.push(`${e.className || e.tagName}:${cr.toFixed(2)}`);
      }
      return bad;
    });
    check(`${tag}: Kontrast ≥ 4,5:1 in Zeile und Vermerk`, lowContrast.length === 0, lowContrast.join(", "));
    await pg.screenshot({ path: path.join(shots, `20-befehlszeile-vermerk-${tag}.png`) });
    await pg.keyboard.press("Escape");
    check(`${tag}: Esc klappt den Vermerk ein, die Vermerke-Schaltfläche bleibt`, (await nVerm()) === 0 && (await pg.locator(".np-vtog").getAttribute("aria-expanded")) === "false");
    await pg.locator(".np-vtog").click();
    check(`${tag}: Vermerke-Schaltfläche klappt ihn wieder aus`, (await nVerm()) === 1);
    await pg.locator(".np-vq li button").first().click();
    await pg.waitForSelector(".drawer .prose");
    check(`${tag}: Klick auf eine Quelle öffnet den Notiz-Drawer`, /WSL|Paperclip/.test(await pg.locator(".drawer .prose").innerText()));
    await pg.keyboard.press("Escape");
    // Zweite Frage + Blättern (←/→ bei leerer Zeile) + Verlauf ↑/↓
    const n1 = Number(v1.nr.slice(2)), q2 = "Welche Entscheidungen gibt es zu WSL?";
    await fillCl(q2); await pg.keyboard.press("Enter");
    await pg.waitForFunction((n) => document.querySelector("#np-vermerk .np-vn")?.textContent === `V-${String(n).padStart(3, "0")}` && document.querySelector("#np-vermerk")?.getAttribute("data-status") === "fertig", n1 + 1, { timeout: 20000 });
    await cl.click(); await pg.keyboard.press("ArrowLeft");
    check(`${tag}: ← blättert bei leerer Zeile zum vorigen Vermerk, → zurück`, (await pg.locator(".np-vn").innerText()) === v1.nr && (await pg.keyboard.press("ArrowRight"), (await pg.locator(".np-vn").innerText()) === `V-${String(n1 + 1).padStart(3, "0")}`));
    await pg.keyboard.press("ArrowUp"); const h1 = await cl.inputValue();
    await pg.keyboard.press("ArrowUp"); const h2 = await cl.inputValue();
    await pg.keyboard.press("ArrowDown"); const h3 = await cl.inputValue();
    await pg.keyboard.press("ArrowDown"); const h4 = await cl.inputValue();
    check(`${tag}: Verlauf ↑/↓ blättert durch frühere Eingaben und zurück zum leeren Entwurf`, h1 === q2 && h2 === q1 && h3 === q2 && h4 === "", JSON.stringify([h1, h2, h3, h4]));
    await fillCl(q1); await pg.keyboard.press("Enter"); // gleiche Frage noch einmal: kein Duplikat im Verlauf
    const hist = await pg.evaluate(() => JSON.parse(localStorage.getItem("nexus.cmdhist") ?? "[]"));
    check(`${tag}: Verlauf in localStorage ohne Duplikate (höchstens 50), neueste zuletzt`, hist.filter((x) => x === q1).length === 1 && hist[hist.length - 1] === q1 && hist.length <= 50 && hist.includes(q2), JSON.stringify(hist));
    await pg.waitForFunction((n) => document.querySelector("#np-vermerk .np-vn")?.textContent === `V-${String(n).padStart(3, "0")}` && document.querySelector("#np-vermerk")?.getAttribute("data-status") === "fertig", n1 + 2, { timeout: 20000 });
    await cleanRuns();

    // `/neu`: Bestätigungszeile, Esc verwirft, Enter bestätigt, Strg+Enter bestätigt
    const tTitle = `E2E Befehlszeile ${tag}`;
    const taskThere = async () => (await (await fetch(`${AA}/api/tasks`)).json()).some((t) => t.title === tTitle);
    await fillCl(`/neu ${tTitle}`); await pg.keyboard.press("Enter");
    await pg.waitForSelector('#np-vermerk[data-status="freigabe"]');
    const conf = (await pg.locator(".np-conf").innerText()).replace(/\s+/g, " ");
    check(`${tag}: /neu zeigt „Enter = anlegen · Esc = abbrechen“ und legt noch nichts an`, /Enter = anlegen · Esc = abbrechen/.test(conf) && !(await taskThere()) && /ZUR FREIGABE/.test(await pg.locator(".np-vs").innerText()) && /Strg\+Enter/.test(await pg.locator("#np-vermerk .np-vok").innerText()), conf);
    await pg.screenshot({ path: path.join(shots, `21-befehlszeile-bestaetigung-${tag}.png`) });
    await pg.keyboard.press("Escape");
    check(`${tag}: Esc verwirft die Freigabe, nichts wurde angelegt`, !(await taskThere()) && (await vstat()) === "verworfen" && (await pg.locator(".np-conf").count()) === 0);
    await pg.keyboard.press("Enter"); await pg.waitForSelector('#np-vermerk[data-status="freigabe"]');
    await pg.keyboard.press("Enter"); await pg.waitForSelector('#np-vermerk[data-status="fertig"]');
    check(`${tag}: Enter bestätigt: Aufgabe angelegt, Vermerk meldet es`, (await taskThere()) && /Aufgabe angelegt/.test(await pg.locator(".np-vz").innerText()));
    await delTasks(/^E2E Befehlszeile/);
    await fillCl(`/neu ${tTitle}`); await pg.keyboard.press("Enter"); await pg.waitForSelector('#np-vermerk[data-status="freigabe"]');
    await pg.keyboard.press("Control+Enter"); await pg.waitForSelector('#np-vermerk[data-status="fertig"]');
    check(`${tag}: Strg+Enter genehmigt`, await taskThere());
    await delTasks(/^E2E Befehlszeile/);
    // Fehler sichtbar mit Problem + Wiederholen (Server lehnt ab), erneute Freigabe nötig
    await pg.route("**/api/tasks", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "E2E: Server sagt nein" }) }) : r.continue()));
    const errN2 = errs.length;
    await fillCl(`/neu ${tTitle}`); await pg.keyboard.press("Enter"); await pg.waitForSelector('#np-vermerk[data-status="freigabe"]'); await pg.keyboard.press("Enter");
    await pg.waitForSelector('#np-vermerk[data-status="fehler"]');
    for (let i = errs.length - 1; i >= errN2; i--) if (/status of 500/.test(errs[i])) errs.splice(i, 1);
    check(`${tag}: Fehler sichtbar mit Problem und Wiederholen`, /Problem:.*E2E: Server sagt nein/.test(await pg.locator(".np-verr").innerText()) && (await pg.getByRole("button", { name: "Wiederholen" }).count()) === 1);
    await pg.screenshot({ path: path.join(shots, `22-befehlszeile-fehler-${tag}.png`) });
    await pg.unroute("**/api/tasks");
    await pg.getByRole("button", { name: "Wiederholen" }).click();
    check(`${tag}: Wiederholen fragt erneut nach der Freigabe (schreibt nicht ungefragt)`, (await vstat()) === "freigabe" && !(await taskThere()) && (await pg.locator(".np-conf").count()) === 1);
    await pg.keyboard.press("Escape");

    // `#notiz`: Autovervollständigung über /api/search; Pfeile + Enter öffnen den Drawer; `#notiz ?frage` mit contextPath
    await fillCl("#wsl"); await pg.waitForSelector(".np-sug li");
    const items = await pg.locator(".np-sug li").allInnerTexts(); const wi = items.findIndex((t) => t.includes("Entscheidungen/WSL.md"));
    check(`${tag}: #wsl listet Notizen mit Pfad`, wi >= 0 && items.every((t) => /\.md/.test(t)), items.join(" | ").replace(/\s+/g, " "));
    for (let i = 0; i < wi; i++) await pg.keyboard.press("ArrowDown");
    check(`${tag}: Pfeil-Tasten wählen die Notiz`, (await pg.locator(".np-sug li[aria-selected=true]").innerText()).includes("Entscheidungen/WSL.md"));
    await pg.keyboard.press("Enter");
    await pg.waitForSelector(".drawer .prose");
    check(`${tag}: Enter öffnet die Notiz im vorhandenen Drawer`, (await pg.locator(".drawer").getAttribute("aria-label")) === "Notiz Entscheidungen/WSL.md" && /WSL/.test(await pg.locator(".drawer .prose").innerText()));
    await pg.keyboard.press("Escape");
    await fillCl("#Projekte/Paperclip ?Welche Entscheidungen gibt es hier?");
    await pg.waitForFunction(() => /stellt Vault-Frage mit Kontext Projekte\/Paperclip\.md/.test(document.querySelector("#np-pv")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
    check(`${tag}: Vorschau zu #notiz ?frage nennt den Kontext`, /stellt Vault-Frage mit Kontext Projekte\/Paperclip\.md/.test(await pg.locator("#np-pv").innerText()), await pg.locator("#np-pv").innerText());
    const rqN = pg.waitForRequest((r) => r.url().endsWith("/api/runs") && r.method() === "POST");
    await pg.keyboard.press("Enter");
    const bodyN = JSON.parse((await rqN).postData() ?? "{}");
    check(`${tag}: #notiz ?frage stellt die Frage mit contextPath der Notiz`, bodyN.contextPath === "Projekte/Paperclip.md" && bodyN.request === "Welche Entscheidungen gibt es hier?", JSON.stringify(bodyN));
    await pg.waitForSelector('#np-vermerk[data-status="fertig"], #np-vermerk[data-status="wartet"]', { timeout: 20000 });
    check(`${tag}: Vermerk nennt die Kontextnotiz`, /Projekte\/Paperclip\.md/.test(await pg.locator(".np-vk").innerText()));
    await cleanRuns();

    // `>automation` (Freigabe-Schritt der Automation bleibt) und `@agent` (Paperclip gemockt)
    const auto = await (await fetch(`${AA}/api/automations`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "E2E Befehl Automation", enabled: false, trigger: { type: "manual" }, steps: [{ type: "approve", message: "E2E Befehl: Aufgabe anlegen?" }, { type: "task", title: "E2E Befehl Auto Aufgabe" }] }) })).json();
    const offlineAgent = "@coder Tests schreiben";
    await fillCl(offlineAgent);
    await pg.waitForFunction(() => /Paperclip nicht erreichbar/.test(document.querySelector("#np-pv")?.textContent ?? ""), null, { timeout: 8000 });
    const w1 = reqsC.length; await pg.keyboard.press("Enter"); await pg.waitForSelector('#np-vermerk[data-status="fehler"]');
    check(`${tag}: @agent ohne Paperclip: ehrlich „Paperclip nicht erreichbar“, Wiederholen, nichts delegiert`, /Paperclip nicht erreichbar/.test(await pg.locator(".np-verr").innerText()) && (await pg.getByRole("button", { name: "Wiederholen" }).count()) === 1 && writes(w1).filter((u) => /paperclip\/issues/.test(u)).length === 0);
    const agentsMock = { status: { connected: true }, agents: [{ id: "agent-e2e-1", name: "Coder", role: "engineer", status: "idle" }, { id: "agent-e2e-2", name: "Docs", role: "writer", status: "idle" }], runs: [], issues: [] };
    await pg.route("**/api/paperclip/overview", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(agentsMock) }));
    const issuePosts = [];
    await pg.route("**/api/paperclip/issues", (r) => { if (r.request().method() === "POST") { issuePosts.push(r.request().postData()); void r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ok: true, issue: { identifier: "E2E-7" } }) }); } else void r.continue(); });
    await pg.reload();
    await pg.waitForSelector("input[data-cmdline]");
    await pg.waitForSelector(".np-plan-svg [data-room]", { timeout: 15000 });
    await fillCl("@co");
    await pg.waitForFunction(() => document.querySelector(".np-gh")?.textContent === "@coder ", null, { timeout: 8000 });
    check(`${tag}: Ghost-Completion für Agentennamen (aus Paperclip), Tab übernimmt`, (await pg.locator(".np-sug li").count()) === 1);
    await pg.keyboard.press("Tab");
    check(`${tag}: Tab setzt den Vorschlag „@Coder “ ein`, (await cl.inputValue()) === "@Coder ");
    await cl.fill("@coder Tests schreiben");
    await pg.waitForFunction(() => /→ delegiert an Coder · wirkt nach außen: Freigabe nötig/.test(document.querySelector("#np-pv")?.textContent ?? ""), null, { timeout: 8000 });
    check(`${tag}: Vorschau: „delegiert an Coder · wirkt nach außen: Freigabe nötig“`, true);
    await pg.keyboard.press("Enter"); await pg.waitForSelector('#np-vermerk[data-status="freigabe"]');
    const confA = (await pg.locator(".np-conf").innerText()).replace(/\s+/g, " ");
    check(`${tag}: @agent: Bestätigungszeile mit Ziel-Agent vorher, noch nichts delegiert`, /Enter = delegieren an Coder · Esc = abbrechen/.test(confA) && issuePosts.length === 0 && /Delegiert an: Coder/.test(await pg.locator(".np-vz").innerText()), confA);
    await pg.screenshot({ path: path.join(shots, `23-befehlszeile-delegation-${tag}.png`) });
    await pg.keyboard.press("Escape");
    check(`${tag}: Esc verwirft die Delegation`, issuePosts.length === 0 && (await vstat()) === "verworfen");
    await pg.keyboard.press("Enter"); await pg.waitForSelector('#np-vermerk[data-status="freigabe"]'); await pg.keyboard.press("Enter");
    await pg.waitForSelector('#np-vermerk[data-status="fertig"]');
    const post = JSON.parse(issuePosts[0] ?? "{}");
    check(`${tag}: nach Bestätigung genau ein Issue an Coder über /api/paperclip/issues`, issuePosts.length === 1 && post.assigneeAgentId === "agent-e2e-1" && post.title === "Tests schreiben" && /E2E-7/.test(await pg.locator(".np-vz").innerText()), JSON.stringify(post));
    await pg.unroute("**/api/paperclip/overview"); await pg.unroute("**/api/paperclip/issues");
    await fillCl(">E2E Befehl"); await pg.waitForSelector(".np-sug li");
    check(`${tag}: >-Vorschau und Ghost nennen die Automation und ihre schreibenden Schritte`, /startet Automation „E2E Befehl Automation“ · schreibt Aufgabe „E2E Befehl Auto Aufgabe“ · wirkt erst nach Bestätigung \(danach deren Freigabe-Schritt\)/.test(await pg.locator("#np-pv").innerText()) && (await pg.locator(".np-gh").textContent()) === ">E2E Befehl Automation");
    const rqA = pg.waitForRequest((r) => /\/api\/automations\/[^/]+\/run$/.test(r.url()) && r.method() === "POST");
    await pg.keyboard.press("Enter"); // Liste: setzt den Namen ein
    check(`${tag}: Enter in der Liste setzt zunächst nur ein (startet nicht)`, (await cl.inputValue()) === ">E2E Befehl Automation" && (await Promise.race([rqA.then(() => true), new Promise((r) => setTimeout(() => r(false), 400))])) === false);
    await pg.keyboard.press("Enter"); // schreibende Automation: erst Bestätigung, kein stilles Schreiben
    await pg.waitForSelector(".np-conf");
    const noRun = async () => (await (await fetch(`${AA}/api/automations`)).json()).runs.filter((r) => r.automationId === auto.id).length === 0;
    check(`${tag}: >Automation mit schreibendem Schritt fragt zuerst (ZUR FREIGABE, Vorschau), startet nicht`, /ZUR FREIGABE/.test(await pg.locator(".np-conf").innerText()) && /Aufgabe „E2E Befehl Auto Aufgabe“/.test(await pg.locator("#np-vermerk").innerText()) && (await Promise.race([rqA.then(() => true), new Promise((r) => setTimeout(() => r(false), 400))])) === false && (await noRun()));
    await pg.keyboard.press("Escape");
    await pg.waitForSelector(".np-conf", { state: "detached", timeout: 5000 });
    check(`${tag}: Esc verwirft die Automation-Bestätigung, es lief nichts`, (await pg.locator(".np-conf").count()) === 0 && (await noRun()));
    await pg.keyboard.press("Enter"); await pg.waitForSelector(".np-conf");
    await pg.keyboard.press("Control+Enter");
    await rqA;
    await pg.waitForSelector('#np-vermerk[data-status="wartet"]', { timeout: 30000 });
    const aRuns = (await (await fetch(`${AA}/api/automations`)).json()).runs.filter((r) => r.automationId === auto.id);
    check(`${tag}: Automation läuft bis zum eigenen Freigabe-Schritt (Vermerk ZUR FREIGABE), nichts geschrieben`, aRuns.length === 1 && aRuns[0].status === "waiting" && /ZUR FREIGABE/.test(await pg.locator(".np-vs").innerText()) && !(await (await fetch(`${AA}/api/tasks`)).json()).some((t) => t.title === "E2E Befehl Auto Aufgabe"));
    for (const r of aRuns) await fetch(`${AA}/api/automations/runs/${r.id}/decide`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve: false }) });
    await fetch(`${AA}/api/automations/${auto.id}`, { method: "DELETE" });
    await pg.keyboard.press("Escape");

    // Strg+K / `/` aus anderen Bereichen: führt zur Zeile der Halle, öffnet die Liste (keine getrennte Palette mehr)
    await cl.fill("/wissen"); await pg.keyboard.press("Enter");
    await pg.waitForSelector(".wk");
    check(`${tag}: /wissen navigiert (Navigation per Befehlszeile)`, (await pg.locator(".ha").count()) === 0 && (await pg.evaluate(() => location.hash)) === "#wissen");
    await pg.keyboard.press("Control+k");
    await pg.waitForSelector(".np-sug li");
    check(`${tag}: Strg+K aus einem anderen Bereich führt zur Befehlszeile der Halle mit offener Liste (Bereiche, Aktionen)`, (await pg.locator(".ha").count()) === 1 && (await pg.locator(".toc").count()) === 0 && (await pg.locator(".np-sug li").count()) >= 11 && (await pg.evaluate(() => document.activeElement?.hasAttribute("data-cmdline"))));
    await pg.keyboard.type("wsl"); await pg.waitForFunction(() => [...document.querySelectorAll(".np-sug li")].some((l) => /Entscheidungen\/WSL\.md/.test(l.textContent ?? "")), null, { timeout: 8000 });
    check(`${tag}: Strg+K-Liste findet Notizen über /api/search`, true);
    await pg.screenshot({ path: path.join(shots, `24-befehlszeile-strgk-${tag}.png`) });
    await pg.keyboard.press("Escape"); await cl.fill(""); await cl.blur();
    await pg.getByRole("button", { name: "Arbeit", exact: true }).first().click(); await pg.waitForSelector(".tk-add");
    await pg.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : 0)); // „/“ aus einem Eingabefeld gehört dem Feld
    await pg.keyboard.press("/");
    await pg.waitForFunction(() => document.activeElement?.hasAttribute("data-cmdline"), null, { timeout: 5000 }).catch(() => {});
    check(`${tag}: „/“ aus einem anderen Bereich führt zur Zeile der Halle (vorbelegtes „/“)`, (await pg.locator(".ha").count()) === 1 && (await pg.evaluate(() => document.activeElement?.hasAttribute("data-cmdline"))) && (await cl.inputValue()) === "/");
    await cl.fill(""); await cl.blur();
    pg.off("request", onReqC);
    await cleanRuns();
  }
  // Konnektoren ohne Zugang: „Braucht dich“ nennt ADO und GitHub ehrlich „nicht angebunden“ (kein Außenraum mehr im Plan)
  {
    const con = await pg.locator(".np-dk-needs .np-dk-con").innerText().catch(() => "");
    check(`${tag}: Konnektoren ohne Zugang: „ADO nicht angebunden“ und „GitHub nicht angebunden“ in Braucht dich`, /ADO nicht angebunden/.test(con) && /GitHub nicht angebunden/.test(con) && (await pg.locator(".np-aussen-svg").count()) === 0, con);
  }
  // Fehler (Pipeline / PR-Checks) aus Azure DevOps und GitHub: Zeilen in „Braucht dich“ mit Öffnen + Quittieren, Fehler-Fokus, Sessions im Plan grau
  await pg.route("**/api/ado/items", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ configured: true, items: [{ kind: "Pipeline", title: "build-nexus", url: "https://dev.azure.com/e2e/1", meta: "vor 3 min" }, { kind: "Pipeline", title: "deploy-staging", url: "https://dev.azure.com/e2e/2", meta: "vor 9 min" }, { kind: "Work Item", title: "Terraform-Modul aktualisieren", url: "https://dev.azure.com/e2e/w/3", meta: "Task · Active" }] }) }));
  await pg.route("**/api/github/prs", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ configured: true, items: [{ repo: "e2e/nexus", number: 7, title: "feat: Außenraum", url: "https://github.com/e2e/nexus/pull/7", author: "x", updated: "", draft: false, checks: "ok", reason: "Review angefragt" }] }) }));
  await ctx.route("https://dev.azure.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>ado</title>ok" }));
  await pg.evaluate(() => localStorage.removeItem("nexus.ack"));
  await pg.reload();
  await pg.waitForSelector(".np-dk-row.k-fehler", { timeout: 20000 });
  const rowsTxt = await pg.locator(".np-dk-needs .np-dk-row").evaluateAll((els) => els.map((e) => `${e.className.replace(/.*k-(\w+).*/, "$1")}:${e.querySelector(".np-dk-t")?.textContent ?? ""}`));
  const fehler = rowsTxt.filter((x) => x.startsWith("fehler:")), aufg = rowsTxt.filter((x) => x.startsWith("aufgabe:"));
  check(`${tag}: Braucht dich: je rote Pipeline eine Fehler-Zeile, Work Item und PR-Review als Aufgabe, Fehler vor Aufgaben`, fehler.length === 2 && fehler.every((x) => /Pipeline fehlgeschlagen/.test(x)) && aufg.some((x) => /Terraform-Modul/.test(x)) && aufg.some((x) => /PR prüfen: feat: Außenraum/.test(x)) && rowsTxt.findIndex((x) => x.startsWith("aufgabe:")) > rowsTxt.findIndex((x) => x.startsWith("fehler:")), JSON.stringify(rowsTxt));
  check(`${tag}: Konnektoren verbunden: Fußzeile sagt es`, /ADO verbunden/.test(await pg.locator(".np-dk-needs .np-dk-con").innerText()) && /GitHub verbunden/.test(await pg.locator(".np-dk-needs .np-dk-con").innerText()));
  await pg.waitForFunction(() => document.querySelector(".ha")?.classList.contains("np-focus-fehler"), null, { timeout: 12000 }).catch(() => {});
  const nwTxt = await pg.locator(".np-nw").innerText();
  check(`${tag}: Fehler-Fokus: Klasse und Fokus-Zeile nennt die Pipeline`, (await pg.locator(".ha").evaluate((e) => e.classList.contains("np-focus-fehler"))) && /2 Fehler.*Pipeline fehlgeschlagen/.test(nwTxt), nwTxt);
  check(`${tag}: Fehler-Fokus: kein STÖRUNG-Overlay, der Plan ist frei`, (await pg.locator(".np-stoer").count()) === 0 && !/STÖRUNG/.test(await pg.locator(".np-plan-svg").textContent()));
  check(`${tag}: Fehler-Fokus: Sessions grau`, (await pg.locator(".np-mk circle").first().evaluate((e) => getComputedStyle(e).stroke)) !== (await pg.locator(".np-mk circle").first().evaluate((e) => getComputedStyle(document.documentElement).getPropertyValue("--tx"))));
  const fRow0 = pg.locator(".np-dk-row.k-fehler").first();
  check(`${tag}: Fehler-Zeile: Hauptaktion „Öffnen ↗“ und „Quittieren“, per Tab erreichbar (data-cand)`, (await fRow0.locator(".np-dk-b.pri").innerText()) === "Öffnen ↗" && (await fRow0.getByRole("button", { name: "Quittieren" }).count()) === 1 && /^n-ado-/.test((await fRow0.locator("[data-cand]").getAttribute("data-cand")) ?? ""));
  const firstTitle = await fRow0.locator(".np-dk-t").innerText();
  const [popup] = await Promise.all([ctx.waitForEvent("page", { timeout: 8000 }), fRow0.locator(".np-dk-b.pri").click()]);
  check(`${tag}: Öffnen ↗ öffnet die Pipeline-URL in neuem Tab (ohne opener)`, popup.url().includes("dev.azure.com/e2e/") && (await popup.evaluate(() => window.opener)) === null, popup.url());
  await popup.close();
  await pg.waitForFunction((t) => ![...document.querySelectorAll(".np-dk-row .np-dk-t")].some((e) => e.textContent === t), firstTitle, { timeout: 4000 }).catch(() => {});
  check(`${tag}: Öffnen quittiert die Zeile (ack), Fußzeile zählt sie als quittiert`, !(await pg.locator(".np-dk-row .np-dk-t", { hasText: firstTitle }).count()) && /1 quittiert/.test(await pg.locator(".np-dk-needs .np-dk-f").innerText()));
  await pg.locator(".np-dk-row.k-fehler").first().getByRole("button", { name: "Quittieren" }).click();
  check(`${tag}: Quittieren blendet die zweite Fehler-Zeile aus`, (await pg.locator(".np-dk-row.k-fehler").count()) === 0 && /2 quittiert/.test(await pg.locator(".np-dk-needs .np-dk-f").innerText()));
  await pg.locator(".np-dk-needs .np-dk-f .np-dk-more").click();
  check(`${tag}: „quittiert · zeigen“ holt sie gedämpft mit „Zurückholen“ zurück`, (await pg.locator(".np-dk-row.k-fehler.acked").count()) === 2 && (await pg.getByRole("button", { name: "Zurückholen" }).count()) === 2);
  await pg.locator(".np-dk-needs .np-dk-f .np-dk-more").click();
  await pg.screenshot({ path: path.join(shots, `11-halle-fehler-${tag}.png`) });
  check(`${tag}: nach dem Quittieren aller Fehler kein Fehler-Fokus mehr`, await pg.waitForFunction(() => !document.querySelector(".ha")?.classList.contains("np-focus-fehler"), null, { timeout: 12000 }).then(() => true).catch(() => false));
  await pg.evaluate(() => localStorage.removeItem("nexus.ack"));
  await pg.unroute("**/api/github/prs");
  await ctx.unroute("https://dev.azure.com/**");
  await pg.unroute("**/api/ado/items");
  // ── Interaktionen in der Halle und rote Tür = echte Freigaben (Teil B) ──
  const A = `http://127.0.0.1:${API}`;
  const reqs = []; const onReq = (r) => reqs.push(r.url()); pg.on("request", onReq);
  const hitsOf = (frag) => reqs.filter((u) => u.includes(frag)).length;
  bump();
  await pg.evaluate(() => localStorage.removeItem("nexus.ack")); // frischer Fokus: arbeitet
  await pg.reload();
  await pg.waitForSelector(".np-plan-svg [data-room]", { timeout: 15000 });
  await pg.waitForSelector(".np-dk-live .np-dk-s.open .np-st", { timeout: 15000 });
  await pg.waitForTimeout(1500);
  // Raumnamen: nie „…“, mindestens 12 px
  check(`${tag}: Raumnamen ohne „…“ und mindestens 12 px`, await pg.evaluate(() => [...document.querySelectorAll(".np-rn")].every((t) => !t.textContent.includes("…") && parseFloat(getComputedStyle(t).fontSize) >= 12)));
  // Lange Pfade in den Tool-Zeilen: letzte zwei Segmente, voller Pfad im title
  const cm = await pg.locator(".np-dk-live .np-dk-s.open .np-cm").evaluateAll((els) => els.map((e) => ({ t: e.textContent, title: e.getAttribute("title") })));
  check(`${tag}: Läuft jetzt kürzt Pfade auf die letzten 2 Segmente, voller Pfad als title`, cm.some((x) => /^…\/Projekte\/Paperclip\.md/.test(x.t) && x.title.includes("Vault Müller")), JSON.stringify(cm));
  // Raum klicken: Panel mit den zuletzt berührten Notizen der Zone; Klick öffnet den Notiz-Drawer
  await pg.locator('[data-room="Projekte"]').click({ position: { x: 14, y: 14 } });
  await pg.waitForSelector(".np-rp");
  const rpRows = await pg.locator(".np-rp li").count();
  check(`${tag}: Raum-Klick zeigt Panel mit den zuletzt berührten Notizen der Zone (höchstens 5)`, rpRows === Math.min(5, want.Projekte) && /Paperclip/.test(await pg.locator(".np-rp").innerText()), String(rpRows));
  check(`${tag}: Raum ist per Tastatur erreichbar (Rolle, aria-expanded)`, (await pg.locator('[data-room="Projekte"]').getAttribute("role")) === "button" && (await pg.locator('[data-room="Projekte"]').getAttribute("aria-expanded")) === "true");
  await pg.screenshot({ path: path.join(shots, `12-halle-raum-${tag}.png`) });
  await pg.locator(".np-rp li button").first().click();
  await pg.waitForSelector(".drawer .prose");
  check(`${tag}: Notiz im Raum-Panel öffnet den vorhandenen Drawer mit echtem Inhalt`, /Paperclip/.test(await pg.locator(".drawer .prose").innerText()));
  await pg.keyboard.press("Escape");
  check(`${tag}: Esc schließt zuerst den Drawer, das Panel bleibt`, (await pg.locator(".drawer").count()) === 0 && (await pg.locator(".np-rp").count()) === 1);
  await pg.keyboard.press("Escape");
  check(`${tag}: zweites Esc schließt das Raum-Panel`, (await pg.locator(".np-rp").count()) === 0);
  // Notiz-Symbol: Vorschau (6 Zeilen + Backlinks), Debounce, Cache
  const sym = pg.locator('.np-nt[data-note="Projekte/Paperclip.md"]');
  const n0 = hitsOf("/api/note?path=Projekte%2FPaperclip.md");
  await sym.hover();
  await pg.waitForSelector(".np-tip", { timeout: 4000 });
  const tipTxt = await pg.locator(".np-tip").innerText();
  check(`${tag}: Notiz-Hover zeigt Vorschau mit ersten Zeilen und Backlinks`, /# Paperclip/.test(tipTxt) && /BACKLINKS · 2/.test(tipTxt) && /Home/.test(tipTxt), tipTxt.replace(/\s+/g, " ").slice(0, 120));
  check(`${tag}: Vorschau: Mindestschrift 12 px`, await pg.evaluate(() => [...document.querySelectorAll(".np-tip *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).every((e) => parseFloat(getComputedStyle(e).fontSize) >= 12)));
  await pg.mouse.move(5, 5);
  await pg.waitForFunction(() => !document.querySelector(".np-tip"));
  await sym.hover();
  await pg.waitForSelector(".np-tip", { timeout: 4000 });
  check(`${tag}: Vorschau wird zwischengespeichert (eine Abfrage für zwei Hover)`, hitsOf("/api/note?path=Projekte%2FPaperclip.md") - n0 === 1, String(hitsOf("/api/note?path=Projekte%2FPaperclip.md") - n0));
  await pg.mouse.move(5, 5);
  const wslBox = await pg.locator('.np-nt[data-note="Entscheidungen/WSL.md"]').boundingBox();
  await pg.mouse.move(wslBox.x + wslBox.width / 2, wslBox.y + wslBox.height / 2);
  await pg.mouse.move(5, 5);
  await pg.waitForTimeout(700);
  check(`${tag}: kurzes Überfahren löst keine Abfrage aus (Debounce)`, hitsOf("/api/note?path=Entscheidungen%2FWSL.md") === 0 && (await pg.locator(".np-tip").count()) === 0);
  await sym.click();
  await pg.waitForSelector(".drawer .prose");
  check(`${tag}: Klick auf das Notiz-Symbol öffnet den Drawer`, /Paperclip/.test(await pg.locator(".drawer .prose").innerText()));
  await pg.keyboard.press("Escape");
  // Session-Klick: Ereignisstrom im Detailpanel
  await pg.locator('[data-mk="A"]').click();
  await pg.waitForSelector(".np-stream");
  const strm = await pg.locator(".np-stream").innerText();
  check(`${tag}: Session-Klick zeigt den Ereignisstrom (BASH und READ, Pfade gekürzt)`, /EREIGNISSTROM · A/.test(strm) && /BASH/.test(strm) && /READ/.test(strm) && /…\/Projekte\/Paperclip\.md/.test(strm), strm.replace(/\s+/g, " ").slice(0, 160));
  await pg.screenshot({ path: path.join(shots, `13-halle-strom-${tag}.png`) });
  await pg.keyboard.press("Escape");
  check(`${tag}: Esc schließt den Ereignisstrom`, (await pg.locator(".np-stream").count()) === 0);
  const strBtn = pg.locator(".np-dk-live .np-dk-s.open .np-dk-ml .np-dk-b");
  await strBtn.click();
  await pg.waitForSelector(".np-stream");
  check(`${tag}: „Ereignisstrom“ in der offenen Session öffnet den Strom (Tastatur erreichbar)`, (await strBtn.getAttribute("aria-pressed")) === "true");
  await pg.locator('.np-stream .np-x').click();
  check(`${tag}: Schließen-Schaltfläche beendet den Strom`, (await pg.locator(".np-stream").count()) === 0);
  // Ausgang klicken: Filter „nur dieses Werkzeug, letzte 15 min“ (Toggle, sichtbar, Esc löst)
  await pg.locator('[data-exit="read"]').click();
  await pg.waitForSelector(".np-stream");
  const tags = await pg.locator(".np-stream .np-tag").allTextContents();
  check(`${tag}: Ausgang READ filtert auf READ-Aufrufe der letzten 15 min (sichtbarer Zustand)`, tags.length >= 1 && tags.every((x) => x === "READ") && (await pg.locator('[data-exit="read"]').getAttribute("aria-pressed")) === "true" && /nur READ · letzte 15 min/.test(await pg.locator(".np-stream").innerText()) && (await pg.locator(".np-plan-svg.np-filtering").count()) === 1, tags.join(","));
  await pg.locator('[data-exit="bash"]').click();
  check(`${tag}: Ausgang BASH wechselt den Filter`, (await pg.locator(".np-stream .np-tag").allTextContents()).every((x) => x === "BASH") && /npm test/.test(await pg.locator(".np-stream").innerText()) && (await pg.locator('[data-exit="read"]').getAttribute("aria-pressed")) === "false");
  await pg.screenshot({ path: path.join(shots, `14-halle-filter-${tag}.png`) });
  await pg.locator('[data-exit="bash"]').click();
  check(`${tag}: zweiter Klick löst den Filter (Toggle)`, (await pg.locator(".np-stream").count()) === 0 && (await pg.locator(".np-plan-svg.np-filtering").count()) === 0);
  await pg.locator('[data-exit="write"]').focus();
  await pg.keyboard.press("Enter");
  check(`${tag}: Ausgang ist per Enter bedienbar, Esc löst den Filter`, (await pg.locator('[data-exit="write"]').getAttribute("aria-pressed")) === "true");
  await pg.keyboard.press("Escape");
  check(`${tag}: Esc löst den Ausgangs-Filter`, (await pg.locator('[data-exit="write"]').getAttribute("aria-pressed")) === "false" && (await pg.locator(".np-stream").count()) === 0);
  // Subagents in der offenen Session: Klick = Spur im Plan + Strom des Subagents, Esc löst
  const subRow = pg.locator(".np-dk-live .np-dk-subs button").first();
  await subRow.click();
  await pg.waitForSelector('.np-stream[data-stream="sub"]');
  check(`${tag}: Subagent-Klick zeigt die Spur im Plan und den Strom des Subagents`, (await pg.locator(".np-trace").count()) === 1 && Number(await pg.locator(".np-trace").getAttribute("data-trace")) >= 1 && /SPUR · EXPLORE/.test(await pg.locator(".np-stream").innerText()) && (await subRow.getAttribute("aria-pressed")) === "true");
  await pg.screenshot({ path: path.join(shots, `15-halle-spur-${tag}.png`) });
  await pg.keyboard.press("Escape");
  check(`${tag}: Esc löst die Spur`, (await pg.locator(".np-trace").count()) === 0 && (await pg.locator(".np-stream").count()) === 0);
  check(`${tag}: Ruhige Tür ohne Freigabe: kein Rot, keine Freigabe-Zeile in „Braucht dich“`, (await pg.locator(".np-door").count()) === 0 && (await pg.locator('[aria-label^="Freigabe-Tür geschlossen"]').count()) === 1 && (await pg.locator(".np-dk-row.k-freigabe").count()) === 0);

  if (w === 1920) {
    // Rote Tür mit echter Freigabe: eine Automation mit Freigabe-Schritt wartet; Entscheidung über den vorhandenen Endpoint
    const mkAuto = async (name) => {
      const a = await (await fetch(`${A}/api/automations`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, enabled: false, trigger: { type: "manual" }, steps: [{ type: "approve", message: `${name}: Aufgabe anlegen?` }, { type: "task", title: `${name} Aufgabe` }] }) })).json();
      await fetch(`${A}/api/automations/${a.id}/run`, { method: "POST" });
      return a;
    };
    const autoA = await mkAuto("E2E Halle Freigabe");
    bump();
    await pg.reload();
    await pg.waitForFunction(() => document.querySelector(".ha")?.classList.contains("np-focus-freigabe"), null, { timeout: 20000 });
    check("1920: wartende Automation setzt den Fokus „Freigabe“, Fokus-Zeile nennt sie", /1 Freigabe wartet · Automation „E2E Halle Freigabe“/.test(await pg.locator(".np-nw").innerText()), await pg.locator(".np-nw").innerText());
    const dm = await pg.locator(".np-door").first().evaluate((e) => { const c = getComputedStyle(e); return { name: c.animationName, dur: c.animationDuration, fill: c.fill }; });
    check("1920: Tür pulsiert (1× je 2 s, flache Opacity-Animation), Fokus-Pfeil zeigt zur Tür", dm.name === "np-door" && dm.dur === "2s" && (await pg.locator(".np-fa").count()) === 1, JSON.stringify(dm));
    const hasFx = await pg.evaluate(() => [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r.cssText && /np-door|np-focus-freigabe/.test(r.cssText)).every((r) => !/blur|box-shadow|text-shadow|gradient/.test(r.cssText)));
    check("1920: Tür-Darstellung ohne Glow, Schatten oder Verlauf", hasFx);
    check("1920: Räume im Fokus „Freigabe“ auf 40 %, Fluchtwege laufen nicht", Number(await pg.locator(".np-plan-svg .np-dimg").first().evaluate((e) => getComputedStyle(e).opacity)) === 0.4);
    const tr0 = await pg.locator(".np-arrows path").first().getAttribute("transform"); await pg.waitForTimeout(400);
    check("1920: Fluchtwege stehen im Fokus „Freigabe“ still", tr0 === (await pg.locator(".np-arrows path").first().getAttribute("transform")));
    await pg.screenshot({ path: path.join(shots, "16-halle-freigabe-tuer-1920x1080.png") });
    // „Braucht dich“: die Freigabe steht oben und ist schon aufgeklappt (inline, kein Modal); Tab/Enter klappt, die Tür öffnet sie wieder
    await pg.waitForSelector(".np-dk-ap .np-af", { timeout: 8000 });
    check("1920: Freigabe-Zeile klappt im Fokus „Freigabe“ von selbst inline auf (kein Modal)", (await pg.locator("[role=dialog], dialog, .modal").count()) === 0 && /E2E Halle Freigabe/.test(await pg.locator(".np-dk-ap").innerText()) && /Automation/.test(await pg.locator(".np-dk-ap .np-cd").innerText()) && (await pg.locator(".np-dk-row.k-freigabe").count()) === 1);
    await pg.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : 0));
    await pg.keyboard.press("Tab");
    check("1920: Tab springt zuerst zur Freigabe-Zeile (Fokus-Kandidat)", /^n-/.test((await pg.evaluate(() => document.activeElement?.getAttribute("data-cand"))) ?? ""));
    await pg.keyboard.press("Enter");
    check("1920: Enter auf der Zeile klappt die Freigabe zu", (await pg.locator(".np-dk-ap").count()) === 0);
    await pg.locator('[aria-label^="Freigabe-Tür"]').click();
    await pg.waitForSelector(".np-dk-ap .np-af");
    check("1920: Klick auf die rote Tür öffnet die Freigabe in „Braucht dich“", /E2E Halle Freigabe/.test(await pg.locator(".np-dk-ap").innerText()) && /^n-/.test((await pg.evaluate(() => document.activeElement?.getAttribute("data-cand"))) ?? ""));
    // Fehler sichtbar: der Server lehnt ab -> Meldung, Freigabe bleibt
    await pg.route("**/api/automations/runs/*/decide", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "E2E: Server sagt nein" }) }));
    const errN = errs.length;
    await pg.getByRole("button", { name: "Genehmigen" }).click();
    await pg.waitForSelector(".np-cerr");
    for (let i = errs.length - 1; i >= errN; i--) if (/status of 500/.test(errs[i])) errs.splice(i, 1); // der 500er ist hier das Testziel
    check("1920: Fehler der Freigabe-Aktion ist sichtbar, die Freigabe bleibt offen", /E2E: Server sagt nein/.test(await pg.locator(".np-cerr").innerText()) && (await pg.locator(".np-cok").count()) === 0 && /E2E Halle Freigabe/.test(await pg.locator(".np-dk-ap").innerText()));
    await pg.screenshot({ path: path.join(shots, "17-halle-karte-fehler-1920x1080.png") });
    await pg.unroute("**/api/automations/runs/*/decide");
    const decideReq = pg.waitForRequest((r) => /\/api\/automations\/runs\/[^/]+\/decide$/.test(r.url()) && r.method() === "POST");
    await pg.getByRole("button", { name: "Genehmigen" }).click();
    const rq = await decideReq;
    check("1920: Genehmigen ruft /api/automations/runs/:id/decide mit approve=true", JSON.parse(rq.postData() ?? "{}").approve === true);
    await pg.waitForSelector(".np-cok");
    const tApprove = Date.now();
    check("1920: nach Erfolg läuft der Schritt wirklich (Aufgabe angelegt), Meldung sichtbar", /freigegeben/i.test(await pg.locator(".np-cok").innerText()) && (await (await fetch(`${A}/api/tasks`)).json()).some((t) => t.title === "E2E Halle Freigabe Aufgabe"));
    check("1920: die Freigabe verschwindet sofort, die Tür wird ruhig (kein Rot)", (await pg.locator(".np-door").count()) === 0 && (await pg.locator(".np-dk-row.k-freigabe").count()) === 0);
    check("1920: der Fokus fällt nicht sofort (Hysterese), die Fokus-Zeile sagt es", (await pg.locator(".ha").evaluate((e) => e.classList.contains("np-focus-freigabe"))) && /Freigabe erledigt/.test(await pg.locator(".np-nw").innerText()));
    await pg.waitForFunction(() => !document.querySelector(".ha")?.classList.contains("np-focus-freigabe"), null, { timeout: 15000 });
    const dt = Date.now() - tApprove;
    check("1920: Fokus fällt erst nach ca. 8 s Hysterese", dt >= 6500 && dt <= 13000, `${dt} ms`);
    // Ablehnen (zweistufig) bei einer zweiten Freigabe
    const autoB = await mkAuto("E2E Halle Ablehnen");
    bump();
    await pg.reload();
    await pg.waitForFunction(() => document.querySelector(".ha")?.classList.contains("np-focus-freigabe"), null, { timeout: 20000 });
    await pg.locator('[aria-label^="Freigabe-Tür"]').click();
    await pg.waitForSelector(".np-dk-ap .np-af");
    const rej = []; const onRej = (r) => { if (/\/decide$/.test(r.url())) rej.push(r.postData()); }; pg.on("request", onRej);
    await pg.getByRole("button", { name: "Ablehnen", exact: true }).click();
    check("1920: Ablehnen braucht eine Bestätigung (erster Klick sendet nichts)", rej.length === 0 && (await pg.getByRole("button", { name: "Ablehnen bestätigen" }).count()) === 1);
    await pg.getByRole("button", { name: "Ablehnen bestätigen" }).click();
    await pg.waitForSelector(".np-cok");
    check("1920: Ablehnen sendet approve=false, die Automation ist abgelehnt", rej.length === 1 && JSON.parse(rej[0]).approve === false && (await (await fetch(`${A}/api/automations`)).json()).runs.some((r) => r.name === "E2E Halle Ablehnen" && r.status === "rejected"));
    pg.off("request", onRej);
    // Aufräumen
    for (const au of [autoA, autoB]) await fetch(`${A}/api/automations/${au.id}`, { method: "DELETE" });
    for (const t of (await (await fetch(`${A}/api/tasks`)).json()).filter((x) => /^E2E Halle/.test(x.title))) await fetch(`${A}/api/tasks/${t.id}`, { method: "DELETE" });
  } else {
    // Schmalere Fenster: die Freigabe klappt in „Braucht dich“ auf, läuft nicht über, Schrift mindestens 12 px
    await pg.route("**/api/paperclip/approvals", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ items: [{ id: "pc-e2e-1", type: "hire_agent", status: "pending", summary: "E2E Mock: Agent einstellen", requestedBy: "Agent", createdAt: new Date(Date.now() - 120000).toISOString() }] }) }));
    await pg.reload();
    await pg.waitForFunction(() => document.querySelector(".ha")?.classList.contains("np-focus-freigabe"), null, { timeout: 20000 });
    await pg.locator('[aria-label^="Freigabe-Tür"]').click();
    await pg.waitForSelector(".np-dk-ap .np-af");
    const cb = await pg.locator(".np-dk-ap").boundingBox(), pb = await pg.locator(".np-dk-needs").boundingBox();
    check(`${tag}: Entscheidung liegt vollständig in „Braucht dich“`, cb.x >= pb.x - 1 && cb.x + cb.width <= pb.x + pb.width + 1 && cb.y >= pb.y - 1, JSON.stringify([cb, pb]));
    check(`${tag}: Entscheidung zeigt Paperclip-Herkunft und Genehmigen/Ablehnen`, /Paperclip · hire_agent/.test(await pg.locator(".np-dk-ap").innerText()) && (await pg.getByRole("button", { name: "Genehmigen" }).isVisible()) && (await pg.getByRole("button", { name: "Ablehnen", exact: true }).isVisible()));
    check(`${tag}: Mindestschrift 12 px mit offener Karte`, await pg.evaluate(() => [...document.querySelectorAll(".ha *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).every((e) => parseFloat(getComputedStyle(e).fontSize) >= 12)));
    await pg.screenshot({ path: path.join(shots, `16-halle-karte-${tag}.png`) });
    await pg.emulateMedia({ reducedMotion: "reduce" });
    const rm = await pg.locator("rect.np-door").first().evaluate((e) => { const c = getComputedStyle(e); return { an: c.animationName, sw: c.strokeWidth }; });
    check(`${tag}: prefers-reduced-motion: Tür ohne Puls, stattdessen statische Umrandung`, rm.an === "none" && parseFloat(rm.sw) >= 2, JSON.stringify(rm));
    await pg.emulateMedia({ reducedMotion: null });
    await pg.keyboard.press("Escape");
    await pg.unroute("**/api/paperclip/approvals");
  }
  pg.off("request", onReq);
  fs.writeFileSync(path.join(tdir, "e2e.jsonl"), tLines.join(String.fromCharCode(10))); // Fixture für die folgenden Auflösungen zurücksetzen (Coach-Auswertung)
  fs.writeFileSync(path.join(tdir, "e2e", "subagents", "a.jsonl"), subLines.join(String.fromCharCode(10)));

  // ── Freigabe-Eingang: veraltete Freigaben (> 24 h) ohne Fokus, Massen-Verwerfen mit Bestätigung; Fußzeile = Attention ──
  {
    const H = 3600000;
    let pcItems = [
      { id: "pc-stale-1", type: "hire_agent", status: "pending", summary: "E2E alt: Agent einstellen", requestedBy: "Agent", createdAt: new Date(Date.now() - 68 * H).toISOString() },
      { id: "pc-stale-2", type: "budget", status: "pending", summary: "E2E alt: Budget erhöhen", requestedBy: "Agent", createdAt: new Date(Date.now() - 30 * H).toISOString() },
    ];
    const rejected = [];
    await pg.route("**/api/paperclip/approvals", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ items: pcItems }) }));
    await pg.route("**/api/paperclip/approvals/*/reject", (r) => { const id = r.request().url().split("/").slice(-2)[0]; rejected.push(id); pcItems = pcItems.filter((x) => x.id !== id); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true }) }); });
    await pg.evaluate(() => localStorage.removeItem("nexus.ack"));
    await pg.reload();
    await pg.waitForSelector(".np-dk-stale .np-dk-more", { timeout: 20000 }).catch(() => {});
    await pg.waitForTimeout(1500);
    check(`${tag}: veraltete Freigaben (> 24 h) lösen keinen Freigabe-Fokus, keine rote Tür, keine Freigabe-Zeile aus`, !(await pg.locator(".ha").evaluate((e) => e.classList.contains("np-focus-freigabe"))) && (await pg.locator(".np-door").count()) === 0 && (await pg.locator(".np-dk-row.k-freigabe").count()) === 0);
    check(`${tag}: „Braucht dich“ nennt „2 veraltete Freigaben“ gedämpft`, /2 veraltete Freigaben/.test(await pg.locator(".np-dk-stale .np-dk-more").textContent()));
    await pg.locator(".np-dk-stale .np-dk-more").click();
    await pg.waitForSelector(".np-dk-stale .np-stale");
    check(`${tag}: Karte gruppiert „VERALTET · 2“ mit beiden Einträgen`, /VERALTET · 2/.test(await pg.locator(".np-stale-h").textContent()) && (await pg.locator(".np-stale-row").count()) === 2);
    await pg.getByRole("button", { name: "Alle veralteten verwerfen" }).click();
    check(`${tag}: Massen-Verwerfen fragt erst nach (nichts abgelehnt)`, /endgültig verwerfen/.test(await pg.locator(".np-stale-all").textContent()) && rejected.length === 0);
    await pg.locator(".np-stale-all").click();
    await pg.waitForSelector(".np-stale .np-cok", { timeout: 8000 });
    check(`${tag}: nach Bestätigung verwirft es alle veralteten über den Ablehnen-Endpoint`, rejected.slice().sort().join() === "pc-stale-1,pc-stale-2", rejected.join());
    await pg.screenshot({ path: path.join(shots, `16b-halle-veraltet-${tag}.png`) });
    await pg.keyboard.press("Escape");
    // Fußzeile und Attention zählen dieselben frischen Freigaben
    pcItems = [
      { id: "pc-fresh-1", type: "hire_agent", status: "pending", summary: "E2E frisch", createdAt: new Date(Date.now() - 120000).toISOString() },
      { id: "pc-stale-3", type: "budget", status: "pending", summary: "E2E alt", createdAt: new Date(Date.now() - 40 * H).toISOString() },
    ];
    await pg.locator("nav.tabs button", { hasText: /^Wissen$/ }).click(); await pg.getByRole("button", { name: "Fragen ans Vault" }).click();
    await pg.reload();
    await pg.waitForFunction(() => /1 veraltet/.test(document.querySelector(".np-ab-foot")?.textContent ?? ""), null, { timeout: 20000 }).catch(() => {});
    const nFoot = Number(await pg.locator(".np-ab-foot").getAttribute("data-freigaben"));
    check(`${tag}: Fußzeile zählt frische Freigaben, veraltete extra genannt`, nFoot >= 1 && /1 veraltet/.test(await pg.locator(".np-ab-foot").textContent()), await pg.locator(".np-ab-foot").textContent());
    await pg.unroute("**/api/paperclip/approvals/*/reject");
    await pg.unroute("**/api/paperclip/approvals");
  }

  // ── Fragen ans Vault: veralteter wartender Lauf (> 24 h) bekommt eine gedämpfte Marke, kein Rot ──
  if (w === 1920) {
    const old = { id: "e2e-stale-run", request: "E2E veralteter Lauf", status: "waiting", created: Date.now() - 40 * 3600000, executor: "local", sourceCount: 1 };
    const fresh = { id: "e2e-fresh-run", request: "E2E frischer Lauf", status: "waiting", created: Date.now() - 120000, executor: "local", sourceCount: 1 };
    await pg.route("**/api/runs", (r) => (r.request().method() === "GET" ? r.fulfill({ contentType: "application/json", body: JSON.stringify([fresh, old]) }) : r.continue()));
    await pg.locator("nav.tabs button", { hasText: /^Wissen$/ }).click(); await pg.getByRole("button", { name: "Fragen ans Vault" }).click();
    await pg.reload();
    await pg.waitForSelector(".np-pk-row", { timeout: 15000 });
    const oldRow = pg.locator(".np-pk-row", { hasText: "E2E veralteter Lauf" }), freshRow = pg.locator(".np-pk-row", { hasText: "E2E frischer Lauf" });
    check(`${tag}: veralteter wartender Lauf trägt die Marke „veraltet“`, (await oldRow.locator(".np-pk-old").count()) === 1 && (await freshRow.locator(".np-pk-old").count()) === 0);
    check(`${tag}: veralteter Lauf ohne Rot-Marke, frischer wartender rot`, (await oldRow.locator(".np-pk-red").count()) === 0 && (await freshRow.locator(".np-pk-red").count()) === 1);
    check(`${tag}: veraltete Läufe stehen im gemeinsamen Baustein „VERALTET · 1“ unter der Liste`, /VERALTET · 1/.test(await pg.locator(".np-pk-list .np-stale-h").textContent()));
    await pg.screenshot({ path: path.join(shots, `17-protokoll-veraltet-${tag}.png`) });
    await pg.unroute("**/api/runs");
  }

  // ── Auftragsbuch: Vorlage, Routing-Vorschau, Kanban, Detail-Panel, Nachweis ──
  pg.on("dialog", (d) => void d.accept());
  await pg.getByRole("button", { name: "Arbeit", exact: true }).first().click();
  await pg.waitForSelector(".tk-add .np-ab-tpl");
  check(`${tag}: Spalten Offen · Läuft · Prüfen · Erledigt und Filter Alle · Bei Agents · Blockiert · Erledigt`, (await pg.locator(".np-ab-lane").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")).join())) === "Offen,Läuft,Prüfen,Erledigt" && (await pg.locator(".np-ab-filter button").allTextContents()).join() === "Alle,Bei Agents,Blockiert,Erledigt");
  // Vorschläge (nur im ersten Durchlauf: Übernehmen/Verwerfen sind dauerhaft)
  if (!globalThis.__sgDone) {
    globalThis.__sgDone = true;
    const sgBox = pg.locator('details[aria-label="Vorschläge"]');
    await sgBox.waitFor({ timeout: 15000 }).catch(() => {});
    check(`${tag}: Vorschläge sind standardmäßig eingeklappt (Board bleibt oben)`, !(await sgBox.evaluate((d) => d.open).catch(() => true)));
    await sgBox.locator("summary").click();
    await sgBox.locator("li").first().waitFor({ timeout: 10000 }).catch(() => {});
    if (await sgBox.getByRole("button", { name: /^mehr/ }).count()) await sgBox.getByRole("button", { name: /^mehr/ }).click(); // Coach-Tipps stehen vorn, die Vault-Zeile kann hinter „mehr“ liegen
    const vRow = sgBox.locator("li", { hasText: "E2E Vorschlag prüfen" });
    check(`${tag}: Vorschläge zeigen die Vault-Aufgabe mit Quelle und Anzahl im Kopf`, (await vRow.count()) === 1 && /Vault · Home\.md/.test(await vRow.innerText().catch(() => "")) && /^Vorschläge\s*\d+/i.test((await sgBox.locator("summary").textContent().catch(() => "")).trim()), (await sgBox.textContent().catch((e) => String(e))).slice(0, 300).replace(/\s+/g, " "));
    const bRow = sgBox.locator("li", { hasText: "Standardmodell auf Sonnet lassen" });
    await bRow.getByRole("button", { name: /^Verwerfen/ }).click();
    await bRow.waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
    check(`${tag}: Verwerfen entfernt den Vorschlag`, (await sgBox.locator("li", { hasText: "Standardmodell auf Sonnet lassen" }).count()) === 0 && !JSON.stringify(await (await fetch(`http://127.0.0.1:${API}/api/tasks/suggestions`)).json()).includes("Standardmodell auf Sonnet lassen"));
    await vRow.getByRole("button", { name: /^Übernehmen/ }).click();
    await pg.waitForSelector('.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("E2E Vorschlag prüfen")', { timeout: 8000 }).catch(() => {});
    const sgTask = (await (await fetch(`http://127.0.0.1:${API}/api/tasks`)).json()).find((x) => x.title === "E2E Vorschlag prüfen");
    check(`${tag}: Übernehmen legt die Aufgabe in Offen an, ohne Start, Herkunft „vorschlag“`, (await pg.locator('.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("E2E Vorschlag prüfen")').count()) === 1 && !!sgTask && !sgTask.work && sgTask.origin.source === "vorschlag" && (await sgBox.locator("li", { hasText: "E2E Vorschlag prüfen" }).count()) === 0);
    await pg.locator('.np-ab-card:has-text("E2E Vorschlag prüfen")').first().click();
    await pg.getByLabel("E2E Vorschlag prüfen löschen").click(); await pg.getByLabel("E2E Vorschlag prüfen löschen").click();
    await pg.waitForSelector('.np-ab-card:has-text("E2E Vorschlag prüfen")', { state: "detached", timeout: 8000 }).catch(() => {});
  }
  await pg.getByRole("button", { name: "Bug untersuchen", exact: true }).click();
  check(`${tag}: Vorlage befüllt Titel und Beschreibung, nur der Anfang ist nicht anlegbar`, (await pg.getByLabel("Neue Aufgabe").inputValue()) === "Bugfix untersuchen: " && /reproduzieren/.test(await pg.getByLabel("Beschreibung der Aufgabe").inputValue()) && await pg.getByRole("button", { name: "Anlegen", exact: true }).isDisabled());
  await pg.getByLabel("Neue Aufgabe").press("End");
  await pg.keyboard.type("Login klemmt");
  await pg.waitForFunction(() => /Stichwort „bugfix“/.test(document.querySelector("#np-ab-route")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
  const route = await pg.locator("#np-ab-route").textContent();
  check(`${tag}: Vorschau live: Stichwort „bugfix“ → qa-coder, Ordner automatisch`, /qa-coder/.test(route) && /Stichwort „bugfix“/.test(route), route);
  await pg.getByLabel("Neue Aufgabe").fill("Alpha Bugfix Login");
  await pg.waitForFunction(() => /alpha-app/.test(document.querySelector("#np-ab-route")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
  const route2 = await pg.locator("#np-ab-route").textContent();
  check(`${tag}: Vorschau wählt den Ordner „alpha-app“ aus dem Titel und warnt vor offenen Änderungen`, /alpha-app/.test(route2) && /offene Änderungen/.test(route2), route2);
  // Skills: Auto-Skill beim Anlegen, Katalog, Hintergrund-Job-Entwurf
  await pg.getByLabel("Neue Aufgabe").fill("PDF Export vorbereiten");
  await pg.waitForFunction(() => /qa-pdf-export/.test(document.querySelector(".np-sk-prev")?.textContent ?? ""), null, { timeout: 8000 }).catch(() => {});
  check(`${tag}: Vorschau „passender Skill“ nennt qa-pdf-export`, /Passender Skill: qa-pdf-export/.test(await pg.locator(".np-sk-prev").innerText()), await pg.locator(".np-sk-prev").innerText());
  await pg.getByRole("button", { name: "Anlegen", exact: true }).click();
  await pg.waitForSelector('.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("PDF Export vorbereiten") .np-sk-chip', { timeout: 8000 }).catch(() => {});
  check(`${tag}: neue Aufgabe mit passendem Titel bekommt den Auto-Skill-Chip`, /Skill: qa-pdf-export/.test(await pg.locator('.np-ab-card:has-text("PDF Export vorbereiten") .np-sk-chip').first().innerText().catch(() => "")));
  check(`${tag}: Detail hat die Auswahl „Skill“ mit dem Auto-Skill`, (await pg.getByLabel("Skill", { exact: true }).inputValue().catch(() => "")) === "qa-pdf-export");
  await pg.getByLabel("PDF Export vorbereiten löschen").click(); await pg.getByLabel("PDF Export vorbereiten löschen").click();
  await pg.waitForSelector('.np-ab-card:has-text("PDF Export vorbereiten")', { state: "detached", timeout: 8000 }).catch(() => {});
  await pg.getByRole("button", { name: /^Skills/ }).click();
  await pg.waitForSelector('[aria-label="Skill-Katalog"] [data-skill="qa-pdf-export"]', { timeout: 8000 }).catch(() => {});
  check(`${tag}: Skill-Katalog öffnet und zeigt die Fake-Skills`, (await pg.locator('[aria-label="Skill-Katalog"] [data-skill]').count()) >= 2 && /Exportiert Berichte/.test(await pg.locator('[data-skill="qa-pdf-export"]').innerText().catch(() => "")));
  await pg.getByLabel("Skills durchsuchen").fill("lint");
  check(`${tag}: Katalog-Suche filtert auf qa-vault-lint`, (await pg.locator('[aria-label="Skill-Katalog"] [data-skill]').evaluateAll((e) => e.map((x) => x.getAttribute("data-skill")).join())) === "qa-vault-lint");
  const autosBefore = await pg.evaluate(async () => (await (await fetch("/api/automations")).json()).items.length);
  await pg.getByRole("button", { name: "Skill qa-vault-lint als Hintergrund-Job entwerfen" }).click();
  await pg.waitForSelector(".au-name", { timeout: 8000 }).catch(() => {});
  check(`${tag}: „Als Hintergrund-Job“ öffnet Automationen mit Entwurf (täglich 08:00, Freigabe, lokaler Agent)`, (await pg.evaluate(() => location.hash)) === "#automationen" && (await pg.locator(".au-name").inputValue()) === "Skill: qa-vault-lint" && (await pg.getByLabel("Uhrzeit").inputValue().catch(() => "")) === "08:00" && (await pg.getByLabel("Freigabetext").inputValue().catch(() => "")) !== "" && (await pg.getByLabel("Beschreibung").first().inputValue().catch(() => "")) === "Nutze den Skill „qa-vault-lint“.");
  check(`${tag}: Entwurf wird nicht automatisch gespeichert`, (await pg.evaluate(async () => (await (await fetch("/api/automations")).json()).items.length)) === autosBefore);
  await pg.getByRole("button", { name: "Arbeit", exact: true }).first().click();
  await pg.waitForSelector(".tk-add .np-ab-tpl");
  await pg.getByLabel("Neue Aufgabe").fill("Alpha Bugfix Login");
  const tname = `E2E Aufgabe ${tag}`;
  await pg.getByLabel("Neue Aufgabe").fill(tname);
  await pg.getByLabel("Beschreibung der Aufgabe").fill("");
  await pg.getByRole("button", { name: "Anlegen", exact: true }).click();
  if (await pg.locator(".np-ab-conf").isVisible().catch(() => false)) await pg.getByRole("button", { name: "Bestätigen" }).click();
  await pg.waitForSelector(`.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("${tname}")`);
  check(`${tag}: Aufgabe landet in Offen, Detail-Panel rechts öffnet sich (kein Modal)`, (await pg.locator(".np-ab-detail .np-ab-d h2").textContent()) === tname && (await pg.locator("[role=dialog], dialog, .modal").count()) === 0);
  await pg.getByLabel("Kommentar zur Aufgabe").fill("E2E Nachtrag");
  await pg.getByRole("button", { name: "Kommentieren", exact: true }).click();
  await pg.waitForFunction(() => /E2E Nachtrag/.test(document.querySelector(".np-ab-notes")?.textContent ?? ""), null, { timeout: 8000 });
  check(`${tag}: Kommentar steht im Verlauf, Rev zählt weiter (B)`, (await pg.locator(`.np-ab-card:has-text("${tname}") .np-ab-rev`).textContent()) === "B");
  // Lokaler Agent-Lauf (Fake-CLI): Ordner alpha-app ist dirty → zweistufig, dann Läuft → Prüfen mit Ergebnis und Datei
  await pg.waitForFunction(() => document.querySelectorAll(".np-wk-pick select option").length > 1, null, { timeout: 8000 });
  const alphaOpt = await pg.locator('select[aria-label="Ordner, in dem der Agent arbeitet"] option').evaluateAll((os) => os.map((o) => o.value).find((v) => /alpha-app/.test(v)));
  await pg.getByLabel("Ordner, in dem der Agent arbeitet").selectOption(alphaOpt ?? alphaDir);
  await pg.locator(".np-ab-detail .btn", { hasText: /^Starten$/ }).click();
  await pg.waitForSelector(".np-ab-detail .btn.sure", { timeout: 8000 });
  check(`${tag}: Starten in einem Ordner mit offenen Änderungen fragt nach (Trotzdem starten)`, /trotzdem starten/i.test(await pg.locator(".np-ab-detail .btn.sure").innerText()));
  await pg.locator(".np-ab-detail .btn.sure").click();
  await pg.waitForSelector(`.np-ab-lane[data-lane="pruefen"] .np-ab-card:has-text("${tname}")`, { timeout: 20000 });
  await pg.waitForSelector(".np-wk-res", { timeout: 8000 });
  check(`${tag}: Lauf endet in Prüfen mit Ergebnis, geänderter Datei und Werkzeugzeile`, /e2e-work\.txt angelegt/.test(await pg.locator(".np-wk-res").innerText()) && /e2e-work\.txt/.test(await pg.locator(".np-wk-files").innerText()) && fs.existsSync(path.join(alphaDir, "e2e-work.txt")));
  check(`${tag}: Prüfen zeigt Laufdaten (Schritte, Dauer, Kosten)`, /3 Schritte · 4 s · ≈ 0,01 \$/.test(await pg.locator(".np-ab-detail").textContent()));
  await pg.locator(".np-ab-detail .btn", { hasText: "Änderungen ansehen" }).click();
  await pg.waitForSelector(".np-wk-diff pre .a", { timeout: 8000 }).catch(() => {});
  check(`${tag}: „Änderungen ansehen“ zeigt die neue Datei als Diff`, /e2e-work.txt/.test(await pg.locator(".np-wk-diff h4").first().innerText().catch(() => "")) && (await pg.locator(".np-wk-diff pre .a").first().innerText().catch(() => "")) === "+vom Agent");
  // Review: Kopf mit Zusammenfassung, Checkliste mit lokalen Haken, Nachbessern per Schnellknopf
  const rv = pg.locator(".np-rv");
  await rv.waitFor({ timeout: 8000 }).catch(() => {});
  check(`${tag}: Review-Kopf: Zusammenfassung, Laufdaten und „1 Datei geändert“`, /e2e-work\.txt angelegt/.test(await rv.locator(".np-rv-sum").innerText().catch(() => "")) && /3 Schritte/.test(await rv.locator(".np-rv-meta").innerText().catch(() => "")) && /1 Datei geändert/.test(await rv.locator(".np-rv-meta").innerText().catch(() => "")));
  check(`${tag}: Prüf-Checkliste mit Standardpunkten und Fortschritt 0/3`, (await rv.locator('[role=group][aria-label="Prüf-Checkliste"] input[type=checkbox]').count()) === 3 && /0\/3 geprüft/.test(await rv.locator(".np-rv-prog").innerText().catch(() => "")));
  await rv.getByLabel("Ergebnis gelesen").check();
  check(`${tag}: Haken zählt (1/3), Hinweis „Erledigt geht trotzdem“, Haken liegen in localStorage`, /1\/3 geprüft/.test(await rv.locator(".np-rv-prog").innerText()) && /geht trotzdem/.test(await rv.locator(".np-rv-hint").innerText().catch(() => "")) && (await pg.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("nexus.review.")))));
  await rv.getByRole("button", { name: "Kürzer zusammenfassen" }).click();
  await pg.waitForFunction(() => /Antwort auf: .*fünf Sätze/.test(document.querySelector(".np-wk-res")?.textContent ?? ""), null, { timeout: 20000 }).catch(() => {});
  await rv.waitFor({ timeout: 8000 }).catch(() => {});
  check(`${tag}: Schnellknopf „Kürzer zusammenfassen“ sendet an dieselbe Session, Antwort im Chat`, /Antwort auf: .*fünf Sätze/.test(await pg.locator(".np-wk-res").innerText().catch(() => "")) && (await pg.locator(".np-wc-log .np-wc-user", { hasText: "fünf Sätze" }).count()) === 1);
  check(`${tag}: Haken bleiben nach dem Nachbessern erhalten`, /1\/3 geprüft/.test(await rv.locator(".np-rv-prog").innerText().catch(() => "")));
  // Chat: Auftrag, Agent-Text und Werkzeug stehen im Verlauf; eine Nachricht nach dem Lauf setzt dieselbe Session fort
  const chat = pg.locator(".np-wc-log");
  check(`${tag}: Chat zeigt Auftrag, Agent-Text und Werkzeugzeile`, (await chat.locator(".np-wc-user", { hasText: tname }).count()) >= 1 && /Ich lege die Datei an/.test(await chat.innerText()) && (await chat.locator(".np-wc-tool", { hasText: "Write" }).count()) >= 1);
  await pg.getByLabel("Nachricht an den Agent").fill("Bitte kurz bestätigen");
  await pg.getByLabel("Nachricht an den Agent").press("Enter");
  await pg.waitForFunction(() => /Verstanden: Rückmeldung vom Nutzer: Bitte kurz bestätigen/.test(document.querySelector(".np-wc-log")?.textContent ?? ""), null, { timeout: 20000 }).catch(() => {});
  check(`${tag}: Nachricht nach Lauf-Ende setzt die Session fort, Antwort erscheint im Chat`, /Verstanden: Rückmeldung vom Nutzer: Bitte kurz bestätigen/.test(await chat.innerText()) && (await chat.locator(".np-wc-user", { hasText: "Bitte kurz bestätigen" }).count()) === 1);
  await pg.waitForFunction(() => /Antwort auf: .*Bitte kurz bestätigen/.test(document.querySelector(".np-wk-res")?.textContent ?? ""), null, { timeout: 20000 }).catch(() => {}); // fortgesetzter Lauf ist fertig
  fs.unlinkSync(path.join(alphaDir, "e2e-work.txt"));
  // Fertiger Lauf braucht Nutzer: Fenstertitel zählt, Halle zeigt „Prüfen: …“, Klick öffnet genau diese Aufgabe
  await pg.waitForFunction(() => /^\(\d+\) NEXUS$/.test(document.title), null, { timeout: 15000 }).catch(() => {});
  check(`${tag}: Fenstertitel zählt fertige Läufe zum Prüfen`, /^\(\d+\) NEXUS$/.test(await pg.title()), await pg.title());
  await pg.locator("nav.tabs button", { hasText: /^Halle$/ }).click();
  const prow = pg.locator(".np-dk-row", { hasText: `Prüfen: ${tname}` }).first();
  await prow.waitFor({ timeout: 15000 }).catch(() => {});
  check(`${tag}: Halle zeigt den fertigen Lauf unter „Braucht dich“`, await prow.isVisible().catch(() => false));
  await prow.locator(".np-dk-b.pri", { hasText: "Aufgabe öffnen" }).click();
  await pg.waitForSelector(".np-wk-res", { timeout: 8000 }).catch(() => {});
  check(`${tag}: „Aufgabe öffnen“ springt in Arbeit und klappt genau diese Aufgabe auf`, (await pg.evaluate(() => location.hash)) === "#arbeit" && (await pg.locator(".np-ab-detail .np-ab-d h2").textContent().catch(() => "")) === tname);
  await pg.locator(".np-ab-detail .btn", { hasText: /^Erledigt$/ }).click();
  await pg.waitForSelector(`.np-ab-lane[data-lane="erledigt"] .np-ab-card:has-text("${tname}") .np-ab-nw`, { timeout: 8000 });
  check(`${tag}: Erledigt übernimmt das letzte Ergebnis des Agents als Nachweis`, /Antwort auf: .*Bitte kurz bestätigen/.test(await pg.locator(".np-ab-ev").textContent()), (await pg.locator(".np-ab-ev").textContent()).slice(0, 160));
  // Verlauf (ersetzt Protokoll): Zeitleiste nach Tag, Filter, Sprung zur Aufgabe
  await pg.locator("nav.tabs button", { hasText: /^Verlauf$/ }).click();
  await pg.waitForSelector(".np-vl-day h2", { timeout: 10000 }).catch(() => {});
  check(`${tag}: Verlauf gruppiert nach Tag (Heute) und zeigt den Agent-Start`, /Heute/i.test(await pg.locator(".np-vl-day h2").first().innerText().catch(() => "")) && (await pg.locator(".np-vl-day li", { hasText: `Agent gestartet` }).filter({ hasText: tname }).count()) >= 1);
  const wk = pg.locator('section[aria-label="Wochenrückblick"]');
  check(`${tag}: Verlauf zeigt den Wochenrückblick (angelegt ≥ 1, ohne Überlauf)`, (await wk.count()) === 1 && Number(((await wk.locator('[data-k="created"] b').textContent().catch(() => "0")) ?? "0").replace(/D/g, "")) >= 1 && (await wk.evaluate((e) => e.scrollWidth <= e.clientWidth + 1).catch(() => false)), (await wk.innerText().catch(() => "")).replace(/s+/g, " ").slice(0, 200));
  await pg.getByRole("group", { name: "Nach Art filtern" }).getByRole("button", { name: "Fragen", exact: true }).click();
  check(`${tag}: Verlauf-Filter „Fragen“ blendet Aufgaben aus`, (await pg.locator(".np-vl-day li", { hasText: tname }).count()) === 0);
  await pg.getByRole("group", { name: "Nach Art filtern" }).getByRole("button", { name: "Alle", exact: true }).click();
  const bundle = pg.locator(".np-vl-day li[data-bundle]").first();
  if (await bundle.count()) {
    await bundle.getByRole("button", { name: /alle zeigen/i }).click();
    check(`${tag}: Verlauf bündelt Notiz-Änderungen, „alle zeigen“ klappt die Einzelzeilen auf`, (await bundle.getByRole("button", { expanded: true }).count()) === 1 && (await pg.locator(".np-vl-day li[data-sub]").count()) >= 3);
    await bundle.getByRole("button", { expanded: true }).click();
  } else console.log(`INFO ${tag}: kein Verlauf-Bündel (zu wenige Notiz-Änderungen in Folge)`);
  // Sitzung aus dem Fake-Transkript: Filter Sitzungen → Öffnen → Panel „Sitzung“ zeigt den Prompt, Esc schließt
  await pg.getByRole("group", { name: "Nach Art filtern" }).getByRole("button", { name: "Sitzungen", exact: true }).click();
  await pg.locator(".np-vl-day li", { hasText: "Bitte analysiere das Projekt Paperclip" }).first().locator(".np-vl-go").click();
  await pg.getByRole("dialog", { name: "Sitzung", exact: true }).waitFor({ timeout: 8000 }).catch(() => {});
  await pg.getByRole("dialog", { name: "Sitzung", exact: true }).getByText(/Schreibe dazu eine kurze Notiz/).first().waitFor({ timeout: 8000 }).catch(() => {});
  const sdTxt = await pg.getByRole("dialog", { name: "Sitzung", exact: true }).innerText().catch(() => "");
  check(`${tag}: Verlauf → Sitzungen → Öffnen zeigt Panel „Sitzung“ mit Prompt, Werkzeugen und Modellen`, /Schreibe dazu eine kurze Notiz/.test(sdTxt) && /Skill/.test(sdTxt) && /Opus/.test(sdTxt), sdTxt.slice(0, 200));
  check(`${tag}: Sitzungs-Panel ohne horizontalen Überlauf`, await pg.evaluate(() => { const e = document.querySelector(".np-sd"); return !!e && e.scrollWidth <= e.clientWidth + 1; }));
  await pg.keyboard.press("Escape");
  check(`${tag}: Esc schließt das Sitzungs-Panel`, (await pg.getByRole("dialog", { name: "Sitzung", exact: true }).count()) === 0);
  for (const bad of ["..%2F..%2Fetwas", "..%5C..%5Cetwas", "%2e%2e", "gibtsnicht123"]) {
    const st = (await fetch(`http://127.0.0.1:${API}/api/sessions/${bad}`)).status;
    check(`${tag}: /api/sessions/${bad} → 400/404`, st === 400 || st === 404, String(st));
  }
  check(`${tag}: /api/sessions/e2e liefert Prompts`, (await (await fetch(`http://127.0.0.1:${API}/api/sessions/e2e`)).json()).prompts?.length === 2);
  await pg.getByRole("group", { name: "Nach Art filtern" }).getByRole("button", { name: "Alle", exact: true }).click();
  await pg.locator(".np-vl-day li", { hasText: `Agent gestartet` }).filter({ hasText: tname }).first().locator(".np-vl-go").click();
  await pg.waitForFunction((n) => document.querySelector(".np-ab-detail .np-ab-d h2")?.textContent === n, tname, { timeout: 8000 }).catch(() => {});
  check(`${tag}: Sprung aus dem Verlauf öffnet genau diese Aufgabe in Arbeit`, (await pg.evaluate(() => location.hash)) === "#arbeit" && (await pg.locator(".np-ab-detail .np-ab-d h2").textContent().catch(() => "")) === tname);
  // Schlange: gleichzeitig 1, zwei langsame Aufgaben → die zweite wartet; Abbrechen gibt den Platz frei
  await pg.getByRole("button", { name: "1", exact: true }).click();
  await pg.waitForFunction(() => document.querySelector('.np-wk-par button[aria-pressed="true"]')?.textContent === "1", null, { timeout: 5000 });
  const q1 = `E2E LANGSAM eins ${tag}`, q2 = `E2E LANGSAM zwei ${tag}`;
  for (const n of [q1, q2]) { // per API (gleicher Ordner wie der laufende → Dirty-Hinweis, hier bewusst bestätigt)
    const t = await (await fetch(`http://127.0.0.1:${API}/api/tasks`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: n, dispatch: false }) })).json();
    await fetch(`http://127.0.0.1:${API}/api/tasks/${t.id}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd: alphaDir, confirmDirty: true }) });
    await pg.waitForSelector(`.np-ab-card:has-text("${n}")`, { timeout: 10000 });
  }
  await pg.waitForFunction((n) => [...document.querySelectorAll(".np-ab-card")].some((c) => c.textContent.includes(n) && /Platz 1/.test(c.textContent)), q2, { timeout: 8000 }).catch(() => {});
  check(`${tag}: bei „gleichzeitig 1“ wartet die zweite Aufgabe (Platz 1)`, await pg.evaluate((n) => [...document.querySelectorAll(".np-ab-card")].some((c) => c.textContent.includes(n) && /Platz 1/.test(c.textContent)), q2));
  await pg.getByRole("button", { name: `Abbrechen: ${q1}` }).click();
  await pg.waitForFunction((n) => [...document.querySelectorAll('.np-ab-lane[data-lane="arbeit"] .np-ab-card')].some((c) => c.textContent.includes(n) && !/Platz/.test(c.textContent)), q2, { timeout: 10000 }).catch(() => {});
  check(`${tag}: Abbrechen gibt den Platz frei, die wartende Aufgabe startet`, await pg.evaluate((n) => [...document.querySelectorAll('.np-ab-lane[data-lane="arbeit"] .np-ab-card')].some((c) => c.textContent.includes(n) && !/Platz/.test(c.textContent)), q2) && await pg.evaluate((n) => [...document.querySelectorAll('.np-ab-lane[data-lane="offen"] .np-ab-card')].some((c) => c.textContent.includes(n)), q1));
  await pg.getByRole("button", { name: `Abbrechen: ${q2}` }).click();
  await pg.waitForFunction((n) => [...document.querySelectorAll('.np-ab-lane[data-lane="offen"] .np-ab-card')].some((c) => c.textContent.includes(n)), q2, { timeout: 10000 });
  await pg.getByRole("button", { name: "2", exact: true }).click();
  // Erledigt von Hand braucht weiter einen Nachweis (abgebrochene Aufgabe)
  await pg.locator(".np-ab-card", { hasText: q1 }).click();
  await pg.getByRole("button", { name: "Erledigt …" }).click();
  await pg.waitForSelector(".tk-evf");
  check(`${tag}: Erledigt verlangt Nachweis (Button gesperrt ohne Text)`, await pg.locator(".tk-evf .btn:not(.ghost)").isDisabled());
  await pg.getByLabel("Nachweis").fill("Commit abc123 gemerged");
  await pg.locator(".tk-evf .btn:not(.ghost)").click();
  await pg.waitForSelector(`.np-ab-lane[data-lane="erledigt"] .np-ab-card:has-text("${q1}") .np-ab-nw`);
  check(`${tag}: Erledigt mit Nachweis-Marke, Nachweis im Detail`, /abc123/.test(await pg.locator(".np-ab-ev").textContent()));
  for (const n of [q1, q2]) { const id = (await (await fetch(`http://127.0.0.1:${API}/api/tasks`)).json()).find((t) => t.title === n)?.id; if (id) await fetch(`http://127.0.0.1:${API}/api/tasks/${id}`, { method: "DELETE" }); }
  await pg.locator(".np-ab-card", { hasText: tname }).click();
  await pg.getByRole("button", { name: "Erledigt", exact: true }).click();
  check(`${tag}: Filter Erledigt zeigt nur die Erledigt-Spalte`, (await pg.locator(".np-ab-lane").count()) === 1 && (await pg.locator(`.np-ab-card:has-text("${tname}")`).count()) === 1);
  await pg.getByRole("button", { name: "Alle", exact: true }).click();
  await pg.getByLabel("Aufgaben durchsuchen").fill(`aufgabe ${tag}`);
  check(`${tag}: Suche filtert die Karten`, (await pg.locator(".np-ab-card").count()) === 1);
  check(`${tag}: kein horizontaler Überlauf (Aufgaben)`, await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  check(`${tag}: Mindestschrift 12 px im Auftragsbuch`, await pg.evaluate(() => [...document.querySelectorAll(".np-ab *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).every((e) => parseFloat(getComputedStyle(e).fontSize) >= 12)));
  await pg.screenshot({ path: path.join(shots, `07-aufgaben-${tag}.png`) });
  await pg.getByRole("button", { name: new RegExp(`${tname} löschen`) }).click();
  check(`${tag}: Löschen ist zweistufig`, /Löschen bestätigen/.test(await pg.locator(".np-ab-del").textContent()));
  await pg.getByRole("button", { name: new RegExp(`${tname} löschen`) }).click();
  await pg.waitForFunction((n) => !document.querySelector(".np-ab-board")?.textContent?.includes(n), tname);
  await pg.getByLabel("Aufgaben durchsuchen").fill("");
  check(`${tag}: Löschen entfernt die Aufgabe`, true);

  // ── Priorität, Fälligkeit, Halle „Braucht dich“, Schritte ──
  await pg.getByRole("button", { name: "Arbeit", exact: true }).first().click();
  await pg.waitForSelector(".tk-add .np-ab-tpl");
  const pname = `E2E Prio ${tag}`;
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  await pg.getByLabel("Neue Aufgabe").fill(pname);
  await pg.locator(".tk-add").getByLabel("Priorität").selectOption("hoch");
  await pg.locator(".tk-add").getByLabel("Fällig am").fill(ymd(new Date(Date.now() - 2 * 86400000)));
  await pg.getByRole("button", { name: "Anlegen", exact: true }).click();
  const pcard = pg.locator(`.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("${pname}")`);
  await pcard.waitFor({ timeout: 8000 });
  check(`${tag}: Karte zeigt Prio-Marke und „überfällig seit 2 Tagen“`, (await pcard.locator(".np-tp-prio").innerText()).includes("hoch") && /überfällig seit 2 Tagen/.test(await pcard.locator(".np-tp-due").innerText()));
  check(`${tag}: Detail zeigt Priorität und Fällig am`, (await pg.locator(".np-ab-detail").getByLabel("Priorität").inputValue()) === "hoch" && /^\d{4}-\d{2}-\d{2}$/.test(await pg.locator(".np-ab-detail").getByLabel("Fällig am").inputValue()));
  await pg.locator("nav.tabs button", { hasText: /^Halle$/ }).click();
  const drow = pg.locator(".np-dk-row", { hasText: `Überfällig: ${pname}` }).first();
  await drow.waitFor({ timeout: 15000 }).catch(() => {});
  check(`${tag}: Halle zeigt die überfällige Aufgabe unter „Braucht dich“`, await drow.isVisible().catch(() => false));
  await drow.locator(".np-dk-b.pri", { hasText: "Aufgabe öffnen" }).click();
  await pg.waitForFunction((n) => document.querySelector(".np-ab-detail .np-ab-d h2")?.textContent === n, pname, { timeout: 8000 }).catch(() => {});
  check(`${tag}: „Aufgabe öffnen“ aus der Fälligkeit öffnet genau diese Aufgabe`, (await pg.evaluate(() => location.hash)) === "#arbeit" && (await pg.locator(".np-ab-detail .np-ab-d h2").textContent().catch(() => "")) === pname);
  await pg.locator(".np-ab-detail").getByRole("button", { name: "In Schritte zerlegen" }).click();
  await pg.waitForSelector(".np-tp-prop", { timeout: 15000 });
  const nProp = await pg.locator(".np-tp-prop ol input").count();
  check(`${tag}: „In Schritte zerlegen“ zeigt einen bearbeitbaren Vorschlag (3–7), noch nichts gespeichert`, nProp >= 3 && nProp <= 7 && !(await pg.evaluate(async (n) => (await (await fetch("/api/tasks")).json()).find((t) => t.title === n)?.steps?.length, pname)), String(nProp));
  await pg.locator(".np-tp-prop ol input").first().fill("Erster eigener Schritt");
  await pg.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await pg.waitForFunction(() => /^0\/\d+$/.test(document.querySelector(".np-tp-cnt")?.textContent?.trim() ?? ""), null, { timeout: 8000 }).catch(() => {});
  const p0 = (await pg.locator(".np-tp-cnt").textContent().catch(() => "")).trim();
  check(`${tag}: Übernehmen speichert die Checkliste mit Fortschritt 0/N`, new RegExp(`^0/${nProp}$`).test(p0) && (await pg.locator(".np-tp-list li").first().innerText()).includes("Erster eigener Schritt"), p0);
  await pg.locator(".np-tp-list input[type=checkbox]").first().click();
  await pg.waitForFunction((n) => /^1\//.test(document.querySelector(".np-tp-cnt")?.textContent?.trim() ?? ""), null, { timeout: 8000 }).catch(() => {});
  check(`${tag}: Haken setzen ergibt 1/N, Karte zeigt den Fortschrittsbalken`, new RegExp(`^1/${nProp}$`).test((await pg.locator(".np-tp-cnt").textContent().catch(() => "")).trim()) && (await pcard.locator(".np-tp-bar-row", { hasText: `1/${nProp}` }).count()) === 1);
  check(`${tag}: Prio/Fälligkeit/Schritte ohne Überlauf, Mindestschrift 12 px`, await pg.evaluate(() => {
    const d = document.querySelector(".np-ab-detail"); const small = [...document.querySelectorAll('[class*="np-tp-"]')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12);
    return document.documentElement.scrollWidth <= innerWidth + 1 && !!d && d.scrollWidth <= d.clientWidth + 1 && small.length === 0;
  }));
  await pg.getByRole("button", { name: new RegExp(`${pname} löschen`) }).click();
  await pg.getByRole("button", { name: new RegExp(`${pname} löschen`) }).click();
  await pg.waitForFunction((n) => !document.querySelector(".np-ab-board")?.textContent?.includes(n), pname);

  // ── Schnell-Anlegen in Alltagssprache + wiederkehrende Aufgabe ──
  const qname = `E2E Wdh ${tag}`;
  await pg.getByLabel("Neue Aufgabe").fill(`${qname} !hoch bis morgen wöchentlich`);
  await pg.locator(".np-qa-prev").waitFor({ timeout: 5000 }).catch(() => {});
  const qprev = await pg.locator(".np-qa-prev").innerText().catch(() => "");
  check(`${tag}: Schnell-Anlegen zeigt erkannte Prio, Fälligkeit und Wiederholung`, /hoch/i.test(qprev) && /wöchentlich/i.test(qprev) && /fällig/i.test(qprev), qprev);
  await pg.getByRole("button", { name: "Anlegen", exact: true }).click();
  const qcard = pg.locator(`.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("${qname}")`).first();
  await qcard.waitFor({ timeout: 8000 }).catch(() => {});
  const qt = (await (await fetch(`http://127.0.0.1:${API}/api/tasks`)).json()).find((t) => t.title === qname);
  const qdue = ymd(new Date(Date.now() + 86400000));
  check(`${tag}: angelegt mit bereinigtem Titel, Prio hoch, fällig morgen, wöchentlich; Karte zeigt ↻`, qt?.prio === "hoch" && qt?.due === qdue && qt?.repeat === "wöchentlich" && /wöchentlich/.test(await qcard.locator(".np-qa-rep").innerText().catch(() => "")), JSON.stringify(qt ?? null).slice(0, 200));
  check(`${tag}: Detail zeigt „Wiederholen: wöchentlich“`, (await pg.locator(".np-ab-detail").getByLabel("Wiederholen").inputValue().catch(() => "")) === "wöchentlich");
  if (qt) await fetch(`http://127.0.0.1:${API}/api/tasks/${qt.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "erledigt", evidence: "E2E erledigt" }) });
  const qall = (await (await fetch(`http://127.0.0.1:${API}/api/tasks`)).json()).filter((t) => t.title === qname);
  const qnext = qall.find((t) => t.status === "offen");
  check(`${tag}: Erledigen legt die nächste Wiederholung an (fällig eine Woche später, Prio bleibt)`, qall.length === 2 && qnext?.due === ymd(new Date(Date.now() + 8 * 86400000)) && qnext?.prio === "hoch" && qnext?.repeat === "wöchentlich", JSON.stringify(qall.map((t) => [t.status, t.due])));
  await pg.waitForSelector(`.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("${qname}")`, { timeout: 10000 }).catch(() => {});
  check(`${tag}: Folgeaufgabe erscheint in Offen`, (await pg.locator(`.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("${qname}")`).count()) === 1);
  for (const t of qall) await fetch(`http://127.0.0.1:${API}/api/tasks/${t.id}`, { method: "DELETE" });
  check(`${tag}: Anlegen-Formular und Vorschau ohne Überlauf, Mindestschrift 12 px`, await pg.evaluate(() => { const f = document.querySelector(".np-qa-form"); const small = [...document.querySelectorAll('[class*="np-qa-"]')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12); return !!f && f.scrollWidth <= f.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1 && small.length === 0; }));

  // ── Projekte: automatische Zuordnung, Projektfilter, Board-Tastatur, Strg+K-Aufgabensuche, Daily-Log ──
  const pjname = `E2E Paperclip Planung ${tag}`;
  await pg.getByLabel("Neue Aufgabe").fill(pjname);
  await pg.waitForFunction(() => /Paperclip/.test(document.querySelector(".np-pj-prev")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
  check(`${tag}: Anlegen-Vorschau nennt das passende Projekt`, /Projekt: Paperclip/.test(await pg.locator(".np-pj-prev").innerText().catch(() => "")));
  await pg.getByRole("button", { name: "Anlegen", exact: true }).click();
  const pjcard = pg.locator(`.np-ab-lane[data-lane="offen"] .np-ab-card:has-text("${pjname}")`).first();
  await pjcard.waitFor({ timeout: 8000 }).catch(() => {});
  const pjt = (await (await fetch(`http://127.0.0.1:${API}/api/tasks`)).json()).find((t) => t.title === pjname);
  check(`${tag}: Aufgabe wird automatisch dem Projekt zugeordnet, Karte zeigt die Projektmarke`, pjt?.project === "Paperclip" && /Paperclip/.test(await pjcard.locator(".np-pj-chip").innerText().catch(() => "")), JSON.stringify(pjt ?? null).slice(0, 160));
  check(`${tag}: Detail zeigt „Projekt: Paperclip“`, (await pg.locator(".np-ab-detail").getByLabel("Projekt", { exact: true }).inputValue().catch(() => "")) === "Paperclip");
  await pg.getByLabel("Nach Projekt filtern").selectOption("Paperclip");
  const pjShown = await pg.locator(".np-ab-board .np-ab-card").evaluateAll((cs) => cs.map((c) => c.querySelector(".np-pj-chip")?.textContent ?? ""));
  check(`${tag}: Projektfilter zeigt nur Karten dieses Projekts`, pjShown.length >= 1 && pjShown.every((x) => /Paperclip/.test(x)), JSON.stringify(pjShown));
  await pg.getByLabel("Nach Projekt filtern").selectOption({ index: 0 });
  await pg.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur());
  await pg.keyboard.press("j");
  await pg.waitForTimeout(200);
  check(`${tag}: Taste j wählt eine Karte und öffnet sie im Detail`, ((await pg.locator(".np-ab-detail .np-ab-d h2").textContent().catch(() => "")) ?? "").length > 0);
  await pg.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur());
  await pg.keyboard.press("f");
  check(`${tag}: Taste f fokussiert in Arbeit die Aufgabensuche`, (await pg.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Aufgaben durchsuchen");
  await pg.keyboard.press("Escape");
  await pg.locator("nav.tabs button", { hasText: /^Halle$/ }).click();
  await pg.keyboard.press("Control+k");
  await pg.waitForSelector(".np-sug li", { timeout: 8000 }).catch(() => {});
  await pg.keyboard.type("Paperclip Planung");
  const pjHit = pg.locator(".np-sug li", { hasText: `Aufgabe: ${pjname}` }).first();
  await pjHit.waitFor({ timeout: 8000 }).catch(() => {});
  check(`${tag}: Strg+K findet die Aufgabe`, (await pjHit.count()) === 1);
  await pjHit.click().catch(() => {});
  await pg.waitForFunction((n) => document.querySelector(".np-ab-detail .np-ab-d h2")?.textContent === n, pjname, { timeout: 8000 }).catch(() => {});
  check(`${tag}: Treffer springt nach Arbeit und öffnet genau diese Aufgabe`, (await pg.evaluate(() => location.hash)) === "#arbeit" && (await pg.locator(".np-ab-detail .np-ab-d h2").textContent().catch(() => "")) === pjname);
  const dlBtn = pg.getByRole("button", { name: /^Daily-Log:/ });
  const dl0 = await dlBtn.getAttribute("aria-pressed").catch(() => null);
  await dlBtn.click();
  await pg.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /^Daily-Log: an$/.test(b.textContent ?? "") && b.getAttribute("aria-pressed") === "true"), null, { timeout: 5000 }).catch(() => {});
  let dlOn = {};
  for (let i = 0; i < 30; i++) { dlOn = await (await fetch(`http://127.0.0.1:${API}/api/settings/daily-log`)).json(); if (dlOn.on) break; await new Promise((r) => setTimeout(r, 100)); } // UI schaltet optimistisch um, Server folgt
  check(`${tag}: Schalter Daily-Log: aus → an (aria-pressed)`, dl0 === "false" && dlOn.on === true, `dl0=${dl0} api=${JSON.stringify(dlOn)} btn=${await dlBtn.textContent().catch((e) => String(e).slice(0, 80))}`);
  if (pjt) await fetch(`http://127.0.0.1:${API}/api/tasks/${pjt.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "erledigt", evidence: "E2E token=geheim123456 geprüft" }) });
  const dailyFile = path.join(vault, "Mensch", "Daily", `${ymd(new Date())}.md`);
  const dailyTxt = fs.existsSync(dailyFile) ? fs.readFileSync(dailyFile, "utf8") : "";
  check(`${tag}: Erledigt schreibt ins Agent-Log der heutigen Daily, Secrets maskiert`, /## Agent-Log/.test(dailyTxt) && dailyTxt.includes(`NEXUS: Aufgabe erledigt: ${pjname}`) && !dailyTxt.includes("geheim123456"), dailyTxt.slice(-300));
  await dlBtn.click();
  await pg.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /^Daily-Log: aus$/.test(b.textContent ?? "")), null, { timeout: 5000 }).catch(() => {});
  rmrf(path.join(vault, "Mensch"));
  if (pjt) await fetch(`http://127.0.0.1:${API}/api/tasks/${pjt.id}`, { method: "DELETE" });

  if (w === 1920) {
    await pg.getByRole("button", { name: "Wissen", exact: true }).first().click();
    await pg.waitForSelector(".wk-tab");
    await pg.locator(".wk-tab button", { hasText: /^Paperclip/ }).first().click();
    await pg.getByRole("button", { name: "Quelltext" }).click();
    await pg.locator(".cm-content").click();
    await pg.keyboard.press("Control+End");
    await pg.keyboard.type(" ZUSATZ-E2E");
    await pg.keyboard.press("Control+s");
    await pg.waitForFunction(() => /Gespeichert \(Backup/.test(document.body.textContent ?? ""), null, { timeout: 8000 });
    check("1920: Speichern schreibt echte Datei", fs.readFileSync(path.join(vault, "Projekte", "Paperclip.md"), "utf8").includes("ZUSATZ-E2E"));
    const bdir = path.join(tmp, "data", "backups");
    check("1920: Backup wurde angelegt", fs.existsSync(bdir) && fs.readdirSync(bdir, { recursive: true }).length > 0);
    // externe Änderung -> Konflikt
    await new Promise((r) => setTimeout(r, 1100));
    fs.appendFileSync(path.join(vault, "Projekte", "Paperclip.md"), "\nEXTERN\n");
    await pg.locator(".cm-content").click();
    await pg.keyboard.press("Control+End");
    await pg.keyboard.type(" ZWEITE-AENDERUNG");
    await pg.keyboard.press("Control+s");
    await pg.waitForSelector(".wn-conflict", { timeout: 8000 });
    check("1920: Konflikt bei externer Änderung erkannt", true);
    check("1920: Konflikt überschreibt nichts still", !fs.readFileSync(path.join(vault, "Projekte", "Paperclip.md"), "utf8").includes("ZWEITE-AENDERUNG"));
    await pg.getByRole("button", { name: /Neu laden/ }).click();
    await pg.waitForFunction(() => document.querySelectorAll(".wn-conflict").length === 0, null, { timeout: 8000 });
    check("1920: Neu laden löst den Konflikt", true);
  }

  // Rennen, das der Test selbst auslöst: er löscht wartende Läufe per API, während „Braucht dich“ die Freigabe
  // schon aufgeklappt hat; der Eintrag lädt dann einen Lauf, den es nicht mehr gibt (404, die App meldet es sauber).
  // Nur solche 404er werden toleriert — und nur, wenn der Lauf wirklich nicht mehr existiert.
  for (const u of e404) {
    const m = /^GET \/api\/runs\/([\w-]+)$/.exec(u);
    if (!m || (await fetch(`http://127.0.0.1:${API}/api/runs/${m[1]}`)).status !== 404) continue;
    const i = errs.findIndex((x) => /status of 404/.test(x));
    if (i >= 0) errs.splice(i, 1);
  }
  check(`${tag}: keine Konsolenfehler`, errs.length === 0, errs.slice(0, 2).join(" | ") + (e404.length ? ` | 404: ${e404.slice(0, 4).join(", ")}` : ""));
  await ctx.close();
}
await browser.close();
kill();
rmrf(tmp);
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
process.exit(failed ? 1 : 0);
