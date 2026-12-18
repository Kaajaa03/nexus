# Karte 05: Gezielte Schreibrechte je Agent

**Ausgangslage:** Paperclip-Agents laufen mit `dangerouslySkipPermissions: false`. Schreibende Werkzeuge werden abgelehnt („requires approval“), der Agent meldet „blockiert“, der Bediener kommentiert oder schließt ab (Agents → Verlauf einer Aufgabe).

**Ziel:** Pro Agent eine feste Liste **erlaubter** Claude-Werkzeuge einstellbar machen (z. B. Researcher: `Read, Grep, Glob, WebSearch`; Coder: zusätzlich `Edit, Write` nur im Projektordner). Kein „alles erlauben“.

## Schritte
1. **Erst lesen:** ✅ erledigt (2026-11-27). Befund:
   - Ein dediziertes `allowedTools`-Feld gibt es in Paperclip 2026.1117.0 **nicht**: `adapterConfig` ist laut OpenAPI ein freies Objekt, `agentPermissionsSchema` kennt keine Werkzeuglisten, der neue Paperclip Runner lehnt `extraArgs` sogar ab.
   - Aber: der `claude_local`-Adapter (Legacy-Runner, den unser Seed nutzt: `runner: "legacy"`, `engine: "cli"`) hat das dokumentierte Feld `extraArgs: string[]` (agentConfigurationDoc des Adapters) und reicht es **verbatim** an den claude-CLI-Befehl durch (`adapter-claude-local/dist/server/execute.js`, `args.push(...extraArgs)`).
   - Damit sind pro Agent Claude-Codes eigene Permission-Flags möglich: `--allowedTools "Read Grep Glob"` / `--disallowedTools "..."` — wirksam bei `dangerouslySkipPermissions: false` (nicht freigegebene Werkzeuge werden weiterhin mit „requires approval“ abgelehnt).
   - Risiko: `extraArgs` ist ein roher CLI-Durchgriff — die Validierung in `planOrg` (Schritt 2) muss deshalb streng sein: nur bekannte Werkzeugnamen, keine weiteren Flags (besonders nicht `--dangerously-skip-permissions`).
   - Karte wird auf dieser Basis fortgesetzt (nicht beendet), da ein echtes, dokumentiertes Feld existiert; der Umweg über `extraArgs` ist im Seed-Kommentar vermerkt.
2. Template erweitern: `orgs/default.json`, pro Agent optional `allowedTools: string[]`. Validierung in `scripts/lib/org.mjs` (`planOrg`): nur bekannte Werkzeugnamen (`Read, Grep, Glob, Edit, Write, Bash, WebSearch, WebFetch`), sonst Fehler. Tests in `scripts/lib/org.test.mjs`.
3. `scripts/paperclip-seed.mjs`: `allowedTools` in `adapterConfig` des Agents schreiben (Feldname aus Schritt 1). Bestehende Agents per `PATCH /api/agents/{id}` aktualisieren, wenn die Liste abweicht.
4. Oberfläche (`web/src/app/Agents.tsx`): erlaubte Werkzeuge im Agent-Detail **anzeigen** (nur lesen). Ändern bleibt im Template, damit es versioniert und nachvollziehbar ist.

## Abnahme
Tests grün, `npm run check`, `node qa/home.mjs`. Von Hand: Researcher darf lesen, Schreibversuch wird abgelehnt und im Verlauf sichtbar; Coder darf im erlaubten Ordner schreiben.

**Umsetzung (2026-11-27):** Schritte 2–4 erledigt, alle drei Prüfungen grün (`npm test`, `npm run check`, `node qa/home.mjs` 114/114).
- Template: alle 10 Agents haben minimale `allowedTools` (Read/Grep/Glob, plus Edit+Write bei Coder/Tester, Write bei Docs/Brain-Keeper, WebSearch+WebFetch bei Architekt/Researcher). Bewusst **kein Bash** — Tester kann Tests noch nicht ausführen; ein eingeschränktes `Bash(muster)` wäre ein eigener Commit mit Begründung.
- Seed setzt `extraArgs: ["--allowedTools", "..."]` (neu) und PATCH `/api/agents/{id}` (bestehend, wenn abweichend).
- **Offen von Hand:** Paperclip starten, `npm run paperclip:seed` ausführen (zieht die Rechte per PATCH nach), dann den Handtest oben fahren.

**Handtest (2026-11-27, real gegen Paperclip auf 3100):** bestanden.
- Researcher (haiku): Write-Versuch auf `probe-schreibrechte.md` in jedem Lauf konsistent abgelehnt; die Datei wurde nie angelegt.
- Rückmeldeweg: genau ein erlaubtes Skript, `Bash(<paperclip-issue-update.sh>:*)` plus `bash`-Präfix-Formen, Pfad aus `paperclipFeedbackScript` (git-ignoriert, maschinenspezifisch). Der Agent hat damit berichtet und den Issue auf `done` gesetzt; Lauf endete sauber (`succeeded`).
- Maschinen-Voraussetzungen, die dabei zutage traten: `jq` in WSL (nachinstalliert) und die CLI matcht `Bash(bash "<pfad>":*)` als Präfix — beide im Seed-Kommentar vermerkt.

## Sicherheit
Nie `Bash` ohne Einschränkung freigeben. Nie Rechte außerhalb des Projektordners. Jede Erweiterung der Rechte als eigener Commit mit Begründung.

**Vollzugriff (2026-11-27, Nutzer-Entscheidung):** Der Nutzer hat ausdrücklich „volle Rechte und alles“ verlangt — Orchestrator delegationsfähig, Agents allgemein voll schlagkräftig. Deshalb setzt das Template jetzt `fullAccess: true`: der Seed schreibt `adapterConfig.dangerouslySkipPermissions: true` (Adapter mappt auf `--dangerously-skip-permissions`), alle Werkzeuge laufen ohne Rückfrage, inklusive Bash. Die `allowedTools` bleiben im Template und im Seed als Fallback (und Rollback-Pfad) erhalten: `fullAccess: false` oder Weglassen reaktiviert das Rechte-System ohne Codeänderung. UI zeigt je Agent ehrlich „Vollzugriff“ oder die Werkzeugliste.
