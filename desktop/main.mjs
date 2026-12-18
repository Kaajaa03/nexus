// NEXUS-Desktop (NEX-35): schmale Electron-Hülle um die lokale Web-App.
// Der Server (127.0.0.1:8800) bleibt die einzige Logik; hier gibt es nur Fenster, Tray und Hotkey.
// Start (Windows, nach `npm run desktop`): `node desktop/main.mjs` — Tray + Hotkey,
// das Fenster lädt http://127.0.0.1:<webPort> (Standard 5180).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, Menu, Tray, globalShortcut, nativeImage } from "electron";
import { trayStateFromRuns, TRAY_STATES } from "./tray-state.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const envNum = (key, fallback) => {
  const n = Number(process.env[key]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

// Konfiguration über nexus.config.json (wie server/src/config.ts), Env hat Vorrang:
// NEXUS_WEB_PORT → webPort, NEXUS_DESKTOP_HOTKEY → desktopHotkey (Electron-Format, z. B. "Super+Space").
let fileCfg = {};
try { fileCfg = JSON.parse(fs.readFileSync(path.join(root, "nexus.config.json"), "utf8")); } catch { /* Defaults gelten */ }
const WEB_PORT = envNum("NEXUS_WEB_PORT", Number(fileCfg.webPort) || 5180);
const HOTKEY = process.env.NEXUS_DESKTOP_HOTKEY || fileCfg.desktopHotkey || "Super+Space";
const APP_URL = `http://127.0.0.1:${WEB_PORT}`;
const API_URL = `http://127.0.0.1:${envNum("NEXUS_PORT", Number(fileCfg.port) || 8800)}`;

let win = null;
let tray = null;
let pollTimer = null;

const applyState = (kind) => {
  const meta = TRAY_STATES[kind];
  if (!tray || !meta) return;
  tray.setToolTip(meta.title);
  // Windows zeigt den Titel im Systemtray; macOS/Linux nur Tooltip — ein Icon-Pair reicht.
  tray.setTitle(/win32/.test(process.platform) ? ` ${meta.glyph}` : "");
};

// Zustand aus /api-Abfrage: laufende Agenten-Läufe (Status aus GET /api/runs).
const poll = async () => {
  try {
    const res = await fetch(`${API_URL}/api/runs`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const runs = Array.isArray(data) ? data : data.items ?? [];
    applyState(trayStateFromRuns(runs.map((r) => r.status ?? r.state ?? "")));
  } catch {
    applyState("offline");
  }
};

const toggleWindow = () => {
  if (!win) {
    win = new BrowserWindow({
      width: 1440,
      height: 900,
      show: false,
      autoHideMenuBar: true,
      title: "NEXUS",
      backgroundColor: "#0b0e14",
    });
    win.loadURL(APP_URL);
    win.once("ready-to-show", () => win.show());
    win.on("closed", () => { win = null; });
  } else if (win.isVisible()) {
    win.hide();
  } else {
    win.show();
    win.focus();
  }
};

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) { win.show(); win.focus(); }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    tray = new Tray(nativeImage.createEmpty()); // leeres Icon: auf Windows steht der Titel-Glyph im Tray
    applyState("ruht");

    tray.on("click", () => toggleWindow());
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "NEXUS öffnen", click: () => toggleWindow() },
        { type: "separator" },
        { label: "Beenden", click: () => { globalShortcut.unregisterAll(); app.quit(); } },
      ]),
    );

    const registered = globalShortcut.register(HOTKEY, () => toggleWindow());
    if (!registered) console.error(`[nexus-desktop] Hotkey "${HOTKEY}" konnte nicht registriert werden — in nexus.config.json unter "desktopHotkey" ändern`);

    poll();
    pollTimer = setInterval(poll, 15000);

    app.on("activate", () => { if (!win) toggleWindow(); });
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    if (pollTimer) clearInterval(pollTimer);
  });

  app.on("window-all-closed", () => {
    // Absicht: App bleibt im Tray, Hotkey-Blenden funktioniert weiter.
  });
}
