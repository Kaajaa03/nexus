# Changelog

Alle nennenswerten Änderungen an NEXUS. Format nach [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionen nach [SemVer](https://semver.org/lang/de/).

## [1.0.0] – 2026-12-06

Erste öffentliche Version.

### Halle
- Startbild „Was ist jetzt dran?“: Braucht dich (Freigaben, Fehler, Fälliges), Läuft jetzt, Vault-Plan.
- Nachleuchtplan-Look: Bereiche als Räume, berührte Notizen leuchten nach, die rote Tür zeigt wartende Freigaben.
- Befehlszeile mit `/befehl`, `@agent`, `#notiz`, `>automation` und Vault-Fragen mit Quellen `[n]`. Kein Shell-Modus.

### Arbeit
- Aufgaben-Brett: Offen, Läuft, Prüfen, Erledigt, Blockiert.
- Lokale Agent-Läufe über die Claude CLI, mit Live-Chat, Diff der Änderungen, Schritten, Dauer und Kosten.
- Prüfschritt mit Checkliste und „Nachbessern“, das die Sitzung fortsetzt.
- Schnell-Anlegen in Alltagssprache (`!hoch`, `bis freitag`, `wöchentlich`).
- Wiederkehrende Aufgaben, Priorität, Fälligkeit, Schritte und Unteraufgaben.
- Automatische Projekt-Zuordnung aus den Projektnotizen des Vaults.
- Skills-Katalog und automatische Skill-Wahl pro Aufgabe.
- Vorschläge aus Vault-Todos und Verlauf.
- Tastatur-Bedienung (`j`/`k`, `Enter`, `s`, `e`, `f`) und Desktop-Erinnerung bei Fälligkeit.
- Daily-Log: erledigte Aufgaben und Agent-Läufe landen auf Wunsch in der Daily-Notiz (nur mit `vaultWrite`).

### Wissen
- Vault im Browser: Notizen, Graph, „Zuletzt berührt“, Projekte, Vault-Übersicht.
- Fragen an den Vault mit geprüften Quellen; die Recherche funktioniert auch ohne KI.

### Automationen
- Vorlagen-Galerie, Zeitplan-Engine, Verlauf jedes Laufs.
- Freigabe-Schritt vor jedem schreibenden Schritt; Notizen werden nie überschrieben.
- Optionaler n8n-Eingang (nur lokal, startet nie Agents).

### Verlauf
- Zeitachse aus Läufen, Freigaben, Notiz-Änderungen und Claude-Sessions, gebündelt und filterbar.
- Wochenrückblick mit Vergleich zur Vorwoche.

### Coach
- Auswertung der lokalen Claude-Code-Transkripte: Tokens, Cache-Treffer, Modellmix, ungenutzte Skills, API-Gegenwert.
- Vorschläge immer mit Belegen; Ablegen nur nach Freigabe.

### Plattform
- Hono-API und Vite/React-Web, nur auf `127.0.0.1`, keine Telemetrie.
- Optional: Desktop-Hülle (Electron), Paperclip-Anbindung, GitHub und Azure DevOps (nur lesend), MCP-Konnektoren.
- `npm run setup`, `npm run doctor`, Playwright-E2E mit eigenem Stack.

[1.0.0]: https://github.com/Kaajaa03/nexus/releases/tag/v1.0.0
