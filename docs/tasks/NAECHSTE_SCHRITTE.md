# Nächste Schritte (verbindliche Reihenfolge)

Zuerst `docs/tasks/README.md` (Arbeitsregeln) lesen. Dann hier **von oben nach unten** arbeiten. Erledigtes nicht wiederholen. Wenn ein Schritt „Mensch“ heißt, kann ein Modell ihn nicht selbst tun: den Menschen bitten und warten.

## Stand
Gebaut und getestet (79 Server-Tests, 37 Skript-Tests, 114 E2E-Prüfungen): Halle (Startbild), Console mit Quellen und optionaler KI-Zusammenfassung, Wissen, Aufgaben, Agents (Paperclip), Automationen, Coach inkl. Kostenschätzung, Konnektoren GitHub und Azure DevOps (lesend), Vollzugriff je Agent (`fullAccess: true`, `--dangerously-skip-permissions`; Nutzer-Entscheidung 2026-11-27). Details: `docs/roadmap/ROADMAP.md`.

## Schritt 5b: Vollzugriff + Delegation (Modell) — ✅ erledigt 2026-11-27
`fullAccess: true` in `orgs/default.json` → Seed setzt `adapterConfig.dangerouslySkipPermissions: true` (Adapter → `--dangerously-skip-permissions`); `allowedTools` bleiben als Fallback/Rollback. **Delegations-Handtest bestanden (2026-11-27):** Orchestrator-Lauf mit Wake-Kommentar (exakte curl-Rezepte für Agent-Anlage, Issue-Delegation, Bericht) — er legte Ops + Integrator an (Hinweis: Agents dürfen `adapterConfig.command` nicht setzen, API lehnt es ab), delegierte NEX-4/NEX-5 mit `parentId` an Coder/Tester, beide Läufe starteten; beide Agents lieferten echte Berichte (Coder: 3 Fehlermeldungs-Funde in scripts/, Tester: 3 E2E-Lücken in qa/home.mjs). Agents berichten direkt per curl (Kommentar + Status). Randnotiz: 14 Turns pro Lauf sind knapp — bei längeren Aufträgen maxTurnsPerRun im Template erhöhen.

## Schritt 5c: Aufgaben-Vollautomatik (Modell) — ✅ erledigt 2026-11-27
Aufgaben-Board als Einwurf-Schacht: neue Aufgaben werden beim Anlegen automatisch verteilt (`server/src/dispatch.ts` Schlüsselwort-Routing, Fallback Orchestrator; `server/src/ext-delegation.ts` `dispatchTask` + `syncDelegations`, 30-s-Tick). Pausierte Agenten werden beim Verteilen fortgesetzt (Nutzer-Wunsch „voll automatisch", 2026-11-27). Kanban-Status folgt dem Paperclip-Issue (`engine.applyDelegationState`), Abschluss mit Nachweis (letzter Agenten-Kommentar). Spalte „Bei Agents" zeigt offene Paperclip-Issues. Handtest: Aufgabe angelegt → NEX-7 automatisch an Docs verteilt → Kanban „in Arbeit" → Agent schloss ab. Ergänzung (2026-11-27, Nutzer-Wunsch „Agents sollen selbst Aufgaben erstellen können und den Vault nutzen"): `promoteAgentIssues` übernimmt oberste, unverknüpfte Agent-Issues als Karten; Vault-Pfad (WSL-Form) steht in jeder Aufgabenbeschreibung und in `CLAUDE.md` (Agents lesen es automatisch). Laufgrenzen Orchestrator/Coder/Tester: 60 Turns/1200 s.

## Schritt 1: Einrichten (Mensch oder Modell)
```
npm run setup
npm run doctor
```
`nexus.config.json` (git-ignoriert, nie committen) anpassen: `vault` (Pfad zum Obsidian-Vault), optional `vaultWrite: true`, `claudeModel` (ein erlaubtes Modell). Dann `npm run dev`, Adresse http://127.0.0.1:5180/. Alle drei Prüfungen müssen grün sein, bevor etwas geändert wird: `npm test`, `npm run check`, `node qa/home.mjs`. Ist etwas rot, zuerst das klären und melden.

## Schritt 2: Handtest (Mensch), Karte 04
Datei: `docs/tasks/04-handtest-ki-und-halle.md`. Der Mensch prüft KI-Antworten, Halle mit echten Daten und Paperclip und liefert eine Liste mit Auffälligkeiten. Das Modell baut dafür nichts, es **sortiert die Liste** danach in kleine Aufgaben (je eine Zeile: was, wo, erwartet) und legt sie als `docs/tasks/06-handtest-funde.md` an.

## Schritt 3: Konnektoren mit echtem Token (Mensch, danach Modell)
- Mensch trägt in `nexus.config.json` ein: `githubToken` und `githubUser` (nur Leserechte), `adoOrg`, `adoProject`, `adoToken` (nur Leserechte). Bei Firmen-Proxy: Umgebungsvariable `NODE_EXTRA_CA_CERTS` auf das Firmenzertifikat setzen, **nie** die Zertifikatsprüfung abschalten.
- Erwartet: im Meldetableau erscheinen „PR prüfen: …“, „Work Item: …“ und Pipeline-Fehler.
- Weicht die echte Antwort ab (anderes Feld, andere Version): **nur** `server/src/github.ts` bzw. `server/src/ado.ts` und deren Testdatei anpassen, die Testantwort mit der echten Form nachbauen (Token entfernen), dann die drei Prüfungen.

## Schritt 4: Coach-Preise (Mensch)
In `nexus.config.json` den Block `prices` ausfüllen, Werte aus der offiziellen Preisliste des Anbieters (nicht raten):
```
"prices": { "sonnet": { "inPerM": 0, "outPerM": 0, "cacheReadPerM": 0, "cacheWritePerM": 0 } }
```
Schlüssel sind die Modellfamilien klein geschrieben (`sonnet`, `opus`, `haiku`). Der Coach zeigt danach Kosten statt „Preise fehlen“.

## Schritt 5: Karte 05, Schreibrechte je Agent (Modell) — ✅ erledigt 2026-11-27
Datei: `docs/tasks/05-agent-rechte.md`. Paperclip hat kein eigenes `allowedTools`-Feld; umgesetzt über das dokumentierte `adapterConfig.extraArgs` des claude_local-Adapters (→ `--allowedTools`). Validierung in `planOrg`, Seed schreibt/PATCHt die Rechte, Agents-Oberfläche zeigt sie. **Handtest bestanden (2026-11-27):** Researcher-Lauf gegen Paperclip 3100 — Write abgelehnt, Bericht über das eine erlaubte Rückmelde-Skript (`paperclipFeedbackScript`), Issue auf `done`. Rückmeldeskript braucht `jq` in WSL.

## Schritt 6: Funde aus dem Handtest abarbeiten (Modell)
Datei `docs/tasks/06-handtest-funde.md` (aus Schritt 2). Eine Zeile pro Session, Test zuerst, Prüfungen, Commit.

## Schritt 7: Weitere Ausbauten (nur nach Absprache, vorher eine Karte schreiben lassen)
Für diese Punkte gibt es **noch keine Karten**. Ein stärkeres Modell oder der Mensch muss zuerst eine Karte im Format der vorhandenen schreiben (Ziel, Dateien, Funktionssignaturen, Testfälle, Abnahme):
1. Weitere Konnektoren über MCP (`docs/ideas/MCP_KONNEKTOREN.md`, Kandidaten `docs/architecture/REUSE_CANDIDATES.md`).
2. Coach Stufe 2 (mit Freigabe umsetzen) und Stufe 3 (harmloses automatisch).
3. Automationen: Verzweigungen, Webhooks, React-Flow-Canvas.
4. Wissen: Live Preview, Splits, Ordnerfarben, gespeicherte Graph-Ansichten.
5. Hell-Modus, Electron-Hülle, Vollbild-Halle verfeinern.

## Nach jeder Aufgabe
1. `npm test`, `npm run check`, `node qa/home.mjs` grün.
2. `docs/roadmap/ROADMAP.md` (eine Zeile) und diese Datei (Schritt als erledigt markieren) aktualisieren.
3. `git add`, Commit mit kurzer Beschreibung, `git push origin main`.
4. Kurz berichten: was geändert, was nicht geprüft werden konnte.

## Dinge, die schiefgehen
- Agents mit cwd `/mnt/c/...`: **niemals `npm install` aus WSL** in diesem Repo ausführen — ersetzt die Windows-Bindings (rolldown/esbuild) im geteilten node_modules, Vitest und Build brechen auf Windows. Passiert am 2026-11-27; Reparatur: `npm install` in `server/` und `web/` auf Windows.
- Dateien nur mit dem Edit-Werkzeug ändern, nicht mit `sed` oder Shell-Regex (Backslashes gehen verloren, Zeilenenden können CRLF sein).
- CSS ist global: neue Klassennamen vorher mit `git grep` prüfen.
- Coach-Auswertung geändert: `CACHE_VERSION` in `server/src/coach.ts` erhöhen.
- Tests mit Live-Daten (Halle): Zeitstempel vor der Prüfung auffrischen.
- **Nie `git commit --amend` und nie History-umschreibende Befehle** — mehrere Agents und der Nutzer arbeiten am selben Repo; ein Amend rewritten fremde, noch nicht gepushte Commits und löscht deren Änderungen. Passiert am 2026-11-27 (qa-Fix wurde zweimal aus der History gewaschen). Stattdessen: neuer Commit; bei Rückstand `git pull --rebase origin main`.
- Bei Unklarheit nicht raten: stoppen und in 5 Zeilen das Problem beschreiben. Nie Tests löschen oder abschwächen, damit sie grün werden.
