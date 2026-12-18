# Cockpit-Ausbau (Stand 2026-11-29)

Ziel: NEXUS wird Nutzers KI-Panel. Agents und Aufgaben sind das Zentrum, Doppeltes fliegt raus, jede Fläche hat eine Aufgabe. Look und Regeln: `NACHLEUCHTPLAN.md` (gilt weiter, inkl. harter Regeln, keine Fake-Daten, Freigabe für Schreibendes).

## Audit-Befunde (Ausgangslage)
- Agents-Tab ist ohne Paperclip leer, obwohl die täglich genutzten lokalen Claude-Code-Agents (`~/.claude/agents/*.md`, z. B. kayy-scout/-coder/-reviewer) existieren und in den Transkripten jede Nutzung steht. Mit Paperclip: 10 pausierte Agents, enge Spalte (Name kollidiert mit Status), keine Läufe.
- Freigaben an 5 Orten (Halle, Console, Agents, Automationen, Coach), uneinheitlich. Alte Test-Freigaben (68 h) halten die Halle dauerhaft im roten Freigabe-Fokus. Fußzeile „0 Anfragen“ widerspricht „4 Anfragen warten“.
- Console doppelt die Befehlszeile der Halle; riesige Deko-Zahl „01“ und Deko-Graph ohne Aussage.
- Halle: SVG-Text mit `NaN`-Koordinaten (Konsolenfehler); Tool-Zeilen zeigen App-interne Werkzeuge (`mcp__ccd_turn__wrap_up`) als Rauschen.
- Wissen startet leer; Coach-Karten mit einseitigem Balken (Craft-Verbot).
- Ungenutzt (Audit 2026-11-29, NEX-72 abgearbeitet): `api.ts` patchTask/deleteTask und runsApi.cancel sind inzwischen im Einsatz (Auftragsbuch bzw. Protokoll „verwerfen“). Entfernt: `/api/paperclip/status`, `/api/paperclip/runs/:id`, `/api/paperclip/runs/:id/cancel` samt `runDetail()` (Paperclip-Funktionen `status()`/`cancelRun()` bleiben — intern in `overview()` bzw. Zombie-Wächter).

## A. Agents → „Mannschaft“
Zwei Quellen, eine Stückliste:
1. **Lokal (Claude Code)**: Definitionen aus dem Agents-Ordner (Pfad über `config.ts`, Standard `~/.claude/agents`; Frontmatter name/description/model/tools). Nutzung aus den Transkripten (30 Tage, wie Coach/Live): Einsätze, zuletzt, Ø Dauer, Tokens, letzte Aufträge (description), Modell tatsächlich. Live-Status aus `/api/live` (läuft jetzt).
2. **Paperclip-Org**: Status, Herzschlag, Issues, Läufe, Freigaben (wie bisher), Aktivieren/Pausieren, Aufgabe zuweisen.
Layout: volle Breite, Stückliste mit festen Spalten (Pos · Benennung · Rolle · Werkstoff · Status · Einsätze 30 T · zuletzt), Gruppen „Claude Code (lokal)“ und „Paperclip-Org“ (ehrlich „nicht angebunden“ ohne Paperclip). „Zuletzt“ leuchtet nach (Nachleuchten). Rechts Detail: Beschreibung, Werkzeuge, **Laufweg** (Zeitstrahl der letzten Einsätze/Läufe mit Auftragstext), aktuelle Aufgabe, Aktionen. Lokale Agents: „Auftrag kopieren“ (fertiger Prompt „Nutze den Agent X: …“), keine Ausführung aus NEXUS. **Regel-Check**: Modell-Nutzung gegen Nutzers Regel (Opus nur Architektur/Design) – Abweichung als Hinweis mit Beleg.

## B. Aufgaben → „Auftragsbuch“
- Anlegen mit **Routing-Vorschau** („→ geht an Researcher, weil ‚recherch‘“, aus `dispatch.ts`) und **Vorlagen** (Recherche, Code-Review, Vault aufräumen, Bug untersuchen) die Titel/Beschreibung mit Routing-Stichwort vorbefüllen.
- Karten: Rev, Titel, Agent (Werkstoff), Status, Live-Lauf (nachleuchtend), Alter, Nachweis-Marke. Lane **Blockiert** sichtbar und in der Halle-Attention.
- Detail-Panel rechts (kein Modal): Verlauf/Thread (Kommentare, Agent-Ausgabe), Nachweis, Aktionen (kommentieren = wecken, zurückweisen, erledigt nur mit Nachweis, abbrechen). Ein gemeinsamer Thread-Baustein für Aufgaben und Agents (heute doppelt).
- Filter: Alle · Bei Agents · Blockiert · Erledigt; Suche.

## C. Freigaben: ein Eingang
- Eine gemeinsame Freigabe-Liste (Runs, Paperclip, Automationen, Coach-Entwürfe) als ein Baustein; Halle-Tür ist der Haupteingang, andere Tabs zeigen nur ihre eigenen Einträge mit demselben Baustein.
- **Veraltet**: Freigaben älter als 24 h lösen keinen Fokus aus, stehen gruppiert als „veraltet“ mit „Alle veralteten verwerfen“ (vorhandene Endpoints). Fußzeile/Attention zählen dieselbe Quelle (kein Widerspruch mehr).

## D. Console → „Protokoll“
- Keine Deko-Zahl, kein Deko-Graph. Liste aller Vermerke/Läufe (Frage, Zeit, Status, Quellenanzahl), rechts Antwort mit Quellen, „erneut fragen“, verwerfen. Eingabe = derselbe CommandLine-Baustein. Tab heißt „Protokoll“, `/console` bleibt als Alias.

## E. Halle
- `NaN`-Bug beheben. App-interne Werkzeuge (`mcp__ccd_*`) ausblenden, MCP-Werkzeuge kurz benennen (Server:Tool).
- Veraltete Freigaben ohne Fokus (C). Stückliste nutzt die Mannschafts-Daten (A).

## F. Rest
- Wissen startet mit „Zuletzt berührt“ (nachleuchtend) statt leer. Coach-Karten ohne einseitigen Balken. Automationen: Vorlagen-Galerie nur mit Schritten, die die Engine kann.
- Toten Code entfernen (siehe Audit), Docs/CLAUDE.md nachziehen.
