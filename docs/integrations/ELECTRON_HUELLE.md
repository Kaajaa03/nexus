# Electron-Hülle (NEX-35)

Schmale Desktop-Hülle um die lokale Web-App: Tray, globaler Hotkey, Fenster wie die Halle im Vollbild.
Der NEXUS-Server bleibt die einzige Logik — Electron lädt `http://127.0.0.1:<webPort>` und dupliziert nichts.
Keine Cloud, kein Auto-Update, keine Telemetrie.

## Voraussetzungen

- Windows (Hauptnutzer); macOS/Linux laufen, soweit trivial, ohne eigene Pfade.
- dev-Stack läuft: `npm run dev` (Web auf `127.0.0.1:5180`, API auf `127.0.0.1:8800`).

## Installation (optional)

Die Hülle ist ein optionaler Teil des Setups — `npm run setup` fragt nach, die Web-App läuft ohne sie unverändert weiter.

```powershell
npm run setup    # → bei der Frage „Electron-Hülle installieren?“ j
# oder direkt:
npm run desktop
```

Installiert Electron in `desktop/` (eigener `package.json` + Lock, ca. 90 MB Download). In `nexus.config.json` bleibt der Schlüssel `desktopHotkey` (Standard `Super+Space`, Electron-Format, z. B. `CommandOrControl+Alt+N`).

## Start (Windows)

1. dev-Stack läuft lassen (`npm run dev`).
2. Im Repo-Ordner: `npm run desktop:start`.
3. Tray: Symbol mit Glyph im Systemtray — `◇` ruht, `◍` arbeitet, `▣` wartet auf Freigabe, `!` Server nicht erreichbar.
   Klick öffnet/blendet das Fenster; Rechtsklick: Menü (öffnen/beenden).
4. Globaler Hotkey (Standard `Super+Space`) blendet das Fenster ein/aus — auch, wenn das Fenster nicht offen ist.
5. Fenster schließen lässt die App im Tray laufen; „Beenden“ im Tray-Menü beendet sie.

Status-Screenshots (Tray + Fenster) hängen im Issue-Thread, sobald der Start von Hand unter Windows geprüft ist.

## Grenzen (bewusst klein)

- Zustand kommt nur aus `GET /api/runs` (15-s-Polling); keine zweite Logik in Electron.
- Volles Tray-Icon (PNG je Zustand) und Fenster-Persistenz (Größe/Position) sind Ausbaustufen — die Karte NEX-35 bleibt offen dafür.
