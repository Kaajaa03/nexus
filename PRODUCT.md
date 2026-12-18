# Product

## Plattform
Lokale Web-App (Vite + React + TypeScript), Backend Hono + TypeScript auf 127.0.0.1. Später optional als Electron-Hülle. Läuft auf Windows, Linux und macOS (`npm run setup`, `npm run dev`).

## Nutzer
Eine Person am Desktop (1366 bis 1920 px), arbeitet täglich mit KI-Agents, einem Obsidian-Vault und Entwicklungswerkzeugen. Wechselt zwischen Wissen lesen, Aufträge delegieren und Ergebnisse prüfen.

## Zweck
NEXUS ist das persönliche KI-Cockpit: eine Betriebsschicht zwischen Nutzer, Wissen, Agents, Aufgaben und Werkzeugen. Erfolg: Man öffnet es und weiß in Sekunden, was Aufmerksamkeit braucht, kann dem eigenen Vault Fragen mit Quellen stellen, Arbeit an Agents delegieren und wird mit der Zeit besser im Umgang mit KI (Coach).

## Positionierung
Kein Dashboard mit Kennzahlenkarten. Obsidian bleibt die Quelle der Wahrheit. Ehrlich: Unverbundenes wird als „nicht angebunden“ gezeigt, nichts wird simuliert. Schreibende oder nach außen wirkende Aktionen brauchen eine Freigabe.

## Marken-Zusagen
- Kein generischer KI-Look: keine Lila-Verläufe, kein Neonblau, kein Glasmorphismus, keine riesigen runden Karten, keine Serifen-Überschriften, keine Standard-Admin-Sidebar, keine identischen Karten.
- Look „Schaltwarte“ (siehe `docs/design/ART_DIRECTION.md`): Farbe trägt nur Bedeutung.
- Echte Daten (Vault, Graph, Transkripte, Paperclip) statt Dekoration.

## Barrierefreiheit und Randbedingungen
`prefers-reduced-motion` respektieren, Tastatur zuerst (Strg+K), Kontrast mindestens 4,5:1, Desktop zuerst, 1366×768 muss funktionieren.

## Offene Entscheidungen
KI-Antworten in der Console (Claude-CLI-Anschluss), Automations-Engine, weitere Konnektoren, Coach Stufe 2 und 3.
