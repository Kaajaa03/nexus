# Karte 08: Coach macht viel mehr Vorschläge (NEX-22)

> **STATUS: ERLEDIGT (gebaut).** Der Coach wertet jetzt mehr Signale aus den Transkripten aus und stellt deutlich mehr belegte Vorschläge; jeder mit Entwurf läuft über Freigeben/Ablehnen (Stufe 2). Der Text unten beschreibt den Bau.

**Ziel:** Der Coach soll allgemein viel mehr sinnvolle Vorschläge machen. Die kann man dann freigeben oder ablehnen.

**Regeln wie überall:** Jeder Vorschlag mit echten Zahlen als Beleg, keine Fake-Daten, Schreiben nur über den Entwurfs-Weg (Freigabe, mtime-Check, Backup).

## Auswertung (`server/src/coach.ts`, `CACHE_VERSION` 6)

Neue Signale aus `summarizeLines` (deshalb Cache-Version erhöht):

- `errors`: Werkzeug-Fehler — `tool_result`-Blöcke mit `is_error`, zugeordnet über `tool_use_id` → Werkzeugname (unbekannte ID zählt als „unbekannt“).
- `bashRaw`: Bash-Aufrufe, die nur `cat/head/tail/grep/rg/find/ls/wc` ausführen.

Neue Tipps in `buildReport` (jeder mit Belegen, nur wenn die Schwelle greift):

| Tipp | Auslöser | Stufe |
|---|---|---|
| `tool-errors` — Häufige Werkzeug-Fehler kosten Runden | ≥ 10 Fehler in 30 Tagen, „hoch“ ab 30 | nur Vorschlag |
| `bash-for-search` — cat/grep/find im Bash durch Read/Grep/Glob ersetzen | ≥ 10 Roh-Aufrufe | nur Vorschlag |
| `retry-prompts` — Fehlerbilder direkt mitliefern | ≥ 5 % der Prompts sind Nachfassen („nochmal“, „funktioniert nicht“, „immer noch“), mind. 20 Prompts | nur Vorschlag |
| `no-todos` — TodoWrite für mehrstufige Änderungen | ≥ 2 Sessions mit ≥ 10 Änderungen ohne TodoWrite | nur Vorschlag |
| `no-plan` — Plan-Modus bei großen Umbauten | ≥ 2 Sessions mit ≥ 20 Änderungen ohne Plan-Modus/Plan-Subagent | nur Vorschlag |
| `repeat-prompts` (+ `-2`, `-3`) — je wiederkehrendem Prompt-Muster ein eigener Tipp | Muster mit ≥ 3× in ≥ 2 Sessions, Top 3 | **mit Entwurf** (Stufe 2) |
| `vague-prompts` — Entwurf „auftrag-vorlage“ | ≥ 30 % sehr kurze Prompts, mind. 20 | **mit Entwurf** (Stufe 2) |

Jeder wiederkehrende Prompt bekommt einen **eindeutigen Skill-Namen** im Entwurfs-Frontmatter (`name:` aus den ersten 4 Wörtern des Musters), damit mehrere Entwürfe nicht auf dieselbe Zieldatei (`~/.claude/skills/<name>/SKILL.md`) kollidieren.

## Oberfläche

Keine Änderung nötig: Tippsliste und Entwurfs-Flow („Mit Freigabe ablegen“, Freigeben/Ablehnen) sind generisch über die Tipp-ID.

## Abnahme

Tests in `server/src/coach.test.ts` (neue Fälle für alle Regeln), `npm test`, `npm run check`, `node qa/home.mjs` (Opus-Tipp bleibt erster Tipp — neue Tipps werden nach ihm einsortiert, stabile Sortierung nach Schwere).
