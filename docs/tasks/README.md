# Aufgabenkarten für den Arbeits-PC (auch für schwächere Modelle)

**Was ist als Nächstes zu tun? Siehe [NAECHSTE_SCHRITTE.md](NAECHSTE_SCHRITTE.md) (verbindliche Reihenfolge).**

Jede Karte ist ein abgeschlossener Auftrag mit genauen Dateien, Namen, Tests und Abnahme. Reihenfolge einhalten, immer nur **eine** Karte pro Session.

## Arbeitsregeln (zuerst lesen, gelten für jede Karte)
1. Vorher: `git pull`, dann `npm test`, `npm run check`, `node qa/home.mjs`. Alles muss grün sein, sonst zuerst das klären.
2. **Erst den Test schreiben und rot sehen**, dann den Code. Server-Tests: `server/src/*.test.ts` (vitest, Befehl `npm --prefix server test`). Skript-Tests: `scripts/lib/*.test.mjs`. Oberfläche: `qa/home.mjs` (Playwright).
3. Kleine Schritte. Nach jedem Schritt `npm test`. Nie mehr als eine Datei auf einmal umbauen.
4. Konfiguration nur über `server/src/config.ts` (Datei `nexus.config.json` oder Umgebungsvariable). **Nie** `process.env` direkt lesen, **nie** Passwörter, Tokens oder feste Pfade in den Code oder ins Repo.
5. Neue Server-Routen: in `server/src/index.ts` ergänzen, Eingaben prüfen, keine Secrets in Antworten. Schreibende oder nach außen wirkende Aktionen brauchen immer eine Freigabe im UI.
6. Neue CSS-Klassen: vorher `git grep "\.deinname"` prüfen, dass der Name frei ist (CSS ist global). Datei: `web/src/app/schaltwarte.css`. Farben nur aus den Tokens in `docs/design/DESIGN_SYSTEM.md`.
7. Texte auf Deutsch. Keine erfundenen Daten: Was nicht angebunden ist, wird ehrlich als „nicht angebunden“ gezeigt.
8. Dateien ändern mit dem Edit-Werkzeug, **nicht** mit `sed` oder Skripten (im Arbeitsbaum können CRLF-Zeilenenden stehen).
9. Fertig = Abnahmekriterien der Karte erfüllt **und** alle drei Prüfungen grün. Dann `git add`, Commit mit kurzer Beschreibung, `git push origin main`.
10. Am Ende: `docs/roadmap/ROADMAP.md` (eine Zeile) und `CLAUDE.md` (eine Zeile) aktualisieren.

## Karten
| Nr | Karte | Aufwand |
|---|---|---|
| 01 | [GitHub lesend ins Meldetableau](01-github-lesend.md) | **erledigt** (`server/src/github.ts`), offen nur der Handtest mit echtem Token |
| 02 | [Azure DevOps lesend](02-azure-devops-lesend.md) | **erledigt** (`server/src/ado.ts`), offen nur der Handtest mit echtem Token |
| 03 | [Coach: Kosten](03-coach-kosten.md) | **erledigt**, nur Preise in `nexus.config.json` unter `prices` eintragen |
| 04 | [Handtest: KI-Antworten und Halle](04-handtest-ki-und-halle.md) | Prüfung |
| 05 | [Gezielte Schreibrechte je Agent](05-agent-rechte.md) | mittel |
| 08 | [Coach: viel mehr Vorschläge (NEX-22)](08-coach-vorschlaege.md) | **erledigt** |


