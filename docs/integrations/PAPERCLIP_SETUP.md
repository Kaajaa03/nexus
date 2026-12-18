# Paperclip: Setup und Betrieb

**Version:** `paperclipai@2026.1117.0` (exakt gepinnt, MIT, benötigt Node ab 24.11). Der Linux-Runner braucht glibc 2.39 oder neuer, deshalb läuft Paperclip unter Windows **in WSL** und auf Linux/macOS nativ.

## Reihenfolge
```
npm run paperclip -- setup    # einmalig: eigenes Node 24 (offiziell, Prüfsumme), Paperclip, Claude CLI, Onboarding
npm run paperclip -- login    # einmalig: Claude-Anmeldung im Terminal (braucht ein echtes Terminal)
npm run paperclip -- start    # Server auf 127.0.0.1:3100 (oder per paperclipStart in nexus.config.json mit npm run dev)
npm run paperclip:seed        # Firma und Agents aus orgs/default.json (idempotent, Agents starten pausiert)
npm run paperclip -- status   # prüft Paperclip und Claude-Anmeldung
```
Alles liegt in `~/nexus-paperclip` (WSL bzw. Home): eigenes Node, Paperclip, Claude CLI und die Instanzdaten. Das WSL-Distro wählt `wslDistro` in `nexus.config.json` (sonst Standard-Distro).

## Org-Template
`orgs/default.json` beschreibt Firma, Agents, Rollen, Modelle und Hierarchie (`reportsTo`). Neue Agents oder Ebenen eintragen und `npm run paperclip:seed` erneut ausführen. Rollen sind die von Paperclip erlaubten (`ceo`, `cto`, `engineer`, `qa`, `researcher`, `security`, `designer`, `general` und weitere). Auf einem Rechner mit anderen Modellen oder API-Zugang `model` und `adapter.command` im Template anpassen.

## Betrieb und Fehlersuche
| Symptom | Ursache | Lösung |
|---|---|---|
| Agent bleibt „verifying“, Fehler „Befehl nicht gefunden“ | Paperclip erbt den Pfad beim Start und kannte die Claude CLI noch nicht | Paperclip neu starten (`npm run paperclip -- start`), dann `POST /api/agents/{id}/lifecycle/retry` |
| `npm run paperclip -- login` zeigt nach dem Verbinden nichts | Eingabe kam nicht an | aktuelle Version nutzen: das Skript wird im WSL abgelegt und mit echtem Terminal gestartet |
| Prozess im WSL endet mit der Sitzung | WSL beendet Hintergrundprozesse | Paperclip muss an einem laufenden `wsl`-Prozess hängen (`npm run dev` mit `paperclipStart` macht das) |
| Agent will schreiben, meldet „requires approval“ | Claude-Rechte stehen auf „nachfragen“ (`dangerouslySkipPermissions=false`) | gewolltes Verhalten; im Bereich Agents, Verlauf der Aufgabe: kommentieren, zurück an den Agent oder als erledigt markieren |
| Datenbank-Backup-Warnung im Status | noch kein Backup angelegt | unkritisch für Tests; vor produktivem Einsatz `paperclipai db:backup` |

## Sicherheit
Nur Loopback, Betriebsart `local_trusted` (keine Anmeldung am Paperclip-Port). Nichts davon ins Netz öffnen. Agents starten pausiert und arbeiten nur lesend, solange du keine Rechte vergibst. Weitere Details: `PAPERCLIP_ARCHITECTURE.md`, `PAPERCLIP_CAPABILITIES.md`.
