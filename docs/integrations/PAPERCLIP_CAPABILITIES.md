# Paperclip: Fähigkeiten und Stand

Legende: **getestet** = real gegen die laufende Instanz ausgeführt und das Ergebnis geprüft. **angelegt** = vorhanden, aber nicht im Einsatz geprüft. **offen** = nicht umgesetzt oder nicht untersucht.

## Verbunden
| Was | Wert |
|---|---|
| Server | Paperclip 2026.1117.0, Commit c0f1328, `local_trusted`, `127.0.0.1:3100` |
| Firma | `Nexus` (`afeb2f68…`), vom Nutzer im Paperclip-Assistenten angelegt |
| Agent | **NEXUS Analyst**, Rolle `researcher`, Adapter `claude_local` (CLI-Engine, Modell `haiku` → Gateway `haiku`), Workspace Snapshot unter `/var/tmp/…`, Budget 3,00 USD/Monat, 14 Turns, 300 s |
| weiterer Agent | `Test` (`general`, `sonnet`), vom Nutzer im Assistenten angelegt, **pausiert, nie gelaufen** |
| Projekt | `NEXUS 2.0 (Snapshot)` mit einem Workspace |
| Anbindung in NEXUS | `server/src/paperclip.ts`, Routen `/api/paperclip/*`, Ansicht „AGT", Statuszeile |

## End-to-End-Test (NEX-1)
Aufgabe: „Inspect the NEXUS project structure and generate a concise architecture report without modifying files."

| Schritt | Ergebnis |
|---|---|
| 1. Aufgabe in Paperclip anlegen | **getestet**: `NEX-1` (`d4db62df…`) per API |
| 2. Dem Agenten zuweisen | **getestet**: `assigneeAgentId` gesetzt |
| 3. Echte Ausführung starten | **getestet**: Lauf `6244c509…` (Quelle `assignment`), Claude-Prozess in WSL, 7 Turns, 35 s |
| 4. Heartbeat/Lauf verfolgen | **getestet**: Status, 10 Ereignisse, Log über `/api/heartbeat-runs/{id}/…`; der Heartbeat-**Timer** des Agenten ist deaktiviert (`runtimeConfig.heartbeat.enabled=false`, geprüft), Läufe entstanden durch Zuweisung und manuelles Wecken |
| 5. Arbeit inspizieren | **getestet**: 6 Werkzeugaufrufe (`ls`, `head`, `wc`, …) und das Rückmelde-Skript aus dem echten Log |
| 6. Bericht einsammeln | **getestet**: 1 Kommentar des Agenten am Issue (216 Wörter) |
| 7. Ergebnis existiert | **getestet**: Issue `NEX-1` auf `done` (`completedAt 12:29:42`), Kommentar abrufbar über NEXUS |
| 8. Status in NEXUS | **getestet**: Ansicht „AGT" zeigt Agenten, 11 Läufe, Ereignisse, Werkzeugaufrufe, den Bericht (22/22 Checks, `qa/agents.mjs`) |
| Nichts verändert | **getestet**: Snapshot unverändert (82 von 82 Dateien, keine neuen) |
| Abbruch | **getestet**: Lauf `abcb45bb…` über NEXUS abgebrochen → Paperclip `cancelled` (Exit 143), WSL-Prozess weg (0 Prozesse), Agent anschließend pausiert |

### Qualität des Berichts (Gegenprobe)
Geprüft gegen den Snapshot. **Richtig:** Zeilenzahlen (index 114, vault 227, runs 186, research 130), Modulbeschreibungen, kein Unit-Test-Framework, `npm test` ist ein Stub, Windows-Default für `NEXUS_VAULT`. **Falsch oder übertrieben:** „Kraftwerk-Ästhetik" für den Graphen (kommt im Projekt nirgends vor, erfunden); „Kein Git-Repo" (stimmt nur für den Snapshot, das Original ist ein Git-Repo ohne Commit); „~900 Zeilen" in `web/src` (tatsächlich 1121); `spawnSync` wird nur für den Auth-Check genutzt, nicht für Tool-Aufrufe. Der Agent hat also echt gearbeitet, der Bericht ist aber nicht fehlerfrei.

## Ehrliche Vorbehalte zum Test
- Erst der **8. Lauf** lieferte ein Ergebnis. Die 7 davor: zwei scheiterten an der Workspace-Validierung, drei am Turn-Limit durch blockierte Werkzeuge, zwei endeten mit `succeeded`, taten aber nichts (der Agent konnte seine Umgebung nicht lesen und meldete das selbst). Der Status allein beweist keine Arbeit.
- Der Lauf `e6cead0a…` gehörte zu `NEX-2 „tester"`, einer Aufgabe, die der Nutzer selbst in Paperclip angelegt hat; er scheiterte und kostete 0,64 USD.
- Kosten laut Paperclip-Lauf-Daten: **11 Läufe, 4,34 USD** (nicht alle im Test; mehrere fehlgeschlagen). Das Budget-Limit hat nicht ausgelöst (siehe Architektur, Risiko 1).
- Das Einschränken des Agenten (Allowlist, Sperrliste) war nötig, weil er sonst im Leerlauf viele Turns verbrauchte. Ein Muster für das Rückmelde-Skript mit exaktem Pfad hat in einem isolierten Test funktioniert (`scripts/wsl-perm-test.sh`).

## Fähigkeiten-Matrix
| Fähigkeit | Stand |
|---|---|
| Agent-Registry anzeigen, Agent anlegen | anzeigen **getestet**; Anlegen nur über `pc_setup.py`/API, nicht in der NEXUS-Oberfläche |
| Rollen, Hierarchie (`reportsTo`) | Organigramm als Liniennetz-Diagramm gebaut (Ansicht „Organisation“); es gibt aktuell **keine Hierarchie** (beide Agenten ohne Vorgesetzten), die Hierarchie-Darstellung ist deshalb nur per Code geprüft |
| Aufgabe delegieren aus NEXUS | **getestet**: lokale Aufgabe → Paperclip-Issue, nur Verknüpfung in NEXUS, doppeltes Delegieren abgelehnt (409), Agent pausiert → kein Lauf. Paperclip setzt Issues eines pausierten Agenten selbst auf `blockiert` |
| Laufstatus, Ereignisse, Log, Werkzeugaufrufe | **getestet** |
| Lauf abbrechen | **getestet** |
| Agent pausieren/fortsetzen | über API und die NEXUS-Route **getestet** (Pausieren ist ständig im Einsatz); Schaltfläche in „Organisation“ nur auf Fehlerfall geprüft |
| Kosten und Token je Lauf/Agent | angezeigt; Quelle `usageJson`; Abrechnungsart `subscription_included` entspricht nicht der Realität (Gateway), Paperclip-Budget daher wirkungslos |
| Budget-Grenzen | **angelegt** (3 USD), **wirkt nicht** auf diese Läufe |
| Freigaben (Approvals) | **getestet** mit harmlosem Typ `request_board_approval`: anlegen in Paperclip, in NEXUS sichtbar, über NEXUS genehmigt bzw. abgelehnt, Status in Paperclip zurückgelesen. Es entstehen **keine Nebenwirkungen**; Freigaben, die einen Agenten tatsächlich bremsen (z. B. Einstellung), sind nicht getestet. Zwei Test-Freigaben („NEXUS-TEST“, eine genehmigt, eine abgelehnt) bleiben im Paperclip, weil es kein Löschen gibt |
| Berechtigungen | Der Agent hatte zunächst `canCreateAgents`/`canCreateSkills`=true (Standard). Nachträglich auf `canCreateAgents=false, canCreateSkills=false, canAssignTasks=false` gesetzt und gelesen. Die wirksame Beschränkung der Werkzeuge kommt aus den Claude-Regeln (Allowlist/Sperrliste), nicht aus Paperclip-Freigaben |
| Geplante Routinen/Heartbeat-Timer | Endpunkte (`/routines`) vorhanden; **nicht benutzt** |
| Events/Webhooks | **nicht untersucht**; NEXUS fragt alle 4 s ab (Polling) |
| MCP | Der Agent meldete, der Paperclip-MCP-Server sei mit `422: Connection requests require a task-bound heartbeat run` fehlgeschlagen; **nicht untersucht** |
| Auth/Mehrbenutzer | `local_trusted`, keine Anmeldung; `authenticated`-Modus **nicht getestet** |
| Mehrere Agenten zusammenarbeiten | **nicht getestet** |
| Genehmigung vor externen/destruktiven Aktionen | nicht über Paperclip abgebildet; nur die Werkzeug-Sperrliste schützt |

## Verwendete Endpunkte
`GET /api/health`, `/api/companies`, `/api/companies/{c}/agents|issues|heartbeat-runs|dashboard|costs/by-agent|budgets/overview|projects`, `/api/agents/{id}` (GET/PATCH), `POST /api/agents/{id}/pause|resume`, `GET|PATCH /api/issues/{id}` (UUID oder Kennung), `GET /api/issues/{id}/comments|documents|work-products`, `POST /api/companies/{c}/issues`, `DELETE /api/issues/{id}`, `GET /api/heartbeat-runs/{id}`, `/events`, `/log`, `POST /api/heartbeat-runs/{id}/cancel`, `POST /api/companies/{c}/adapters/claude_local/test-environment`, `GET /api/adapters`, `PATCH /api/projects/{id}/workspaces/{ws}`, `GET /api/openapi.json` (gespeichert als `paperclip-openapi-2026.1117.0.json`, 843 Pfade). CLI: `agent wake`.

## Offen (nächste Schritte, nach Priorität)
1. Anmeldeschutz: WSL-Claude-Konfiguration von den Jira-/Confluence-Tokens trennen.
2. Wirksames Kostenlimit (z. B. Turn-/Zeitgrenzen reichen; echte Budgetbindung klären, `unpricedUsagePolicy`).
3. Freigabe-Pfad testen und in NEXUS darstellen (Approvals).
4. Delegieren einer NEXUS-Aufgabe mit gespeicherter Verknüpfung.
5. Organigramm, Planansicht und Ausführungs-Arbeitsplatz je Aufgabe (erst nach 1–4).
6. Events statt Polling, `authenticated`-Modus, Autostart von Paperclip.
