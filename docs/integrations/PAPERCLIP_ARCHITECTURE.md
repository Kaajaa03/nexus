# Paperclip-Architektur in NEXUS 2.0

Stand 2026-11-26. Alle Aussagen unten sind gegen die laufende Instanz geprüft, außer sie sind als „nicht geprüft" markiert.

## Entscheidung
Paperclip ist die Control Plane für Agenten (Registry, Delegation, Läufe, Heartbeats, Run-Historie, Budgets, Freigaben). NEXUS bleibt die Oberfläche, der Kontext-Router und der Zugang zum Vault. NEXUS schreibt **keinen** eigenen Agenten-Executor mehr: Der frühere lokale Executor bleibt nur als *Vault-Recherche* (extraktiv, ohne KI) bestehen; sein Claude-Code-Eintrag wurde entfernt.

## Komponenten
```
Browser (NEXUS web, :5180)
   │  /api (Vite-Proxy)
NEXUS server (Hono, :8800, nur 127.0.0.1)
   ├─ vault.ts      Obsidian-Vault (Quelle der Wahrheit für Wissen)
   ├─ runs.ts       Vault-Recherche + lokale Aufgabenliste (Menschen-Aufgaben)
   └─ paperclip.ts  EINZIGER Adapter zu Paperclip (HTTP, :3100, maskiert Tokens)
        │  http://127.0.0.1:3100/api
Paperclip 2026.1117.0 (WSL2 Ubuntu 24.04, eingebettetes PostgreSQL :54329)
        │  startet pro Lauf
claude (Claude Code 2.1.332, WSL) → LLM-Gateway
        │  liest/schreibt nur
/var/tmp/paperclip-nexus/workspaces/nexus-snapshot   (Kopie, kein Vault)
```
Die UI kennt nur NEXUS-Routen (`/api/paperclip/*`), keine Paperclip-Felder außerhalb von `paperclip.ts` und `web/src/Agents.tsx` (Anzeige-Typen).

## Source of Truth
| Gegenstand | Eigentümer | In NEXUS |
|---|---|---|
| Agenten, Rollen, Budgets, delegierte Aufgaben, Läufe, Logs, Freigaben | Paperclip | nur Anzeige und Aktionen (Delegieren, Lauf abbrechen) über den Adapter |
| Wissen, Notizen, Entscheidungen | Obsidian-Vault | Lesen, Editor, Graph |
| Persönliche Aufgaben (Mensch) | NEXUS (`server/data/tasks.json`) | Aufgabenliste mit Herkunft und Nachweis |
| Workspace-Einstellungen, Routing | NEXUS | `localStorage`, Konfiguration |

Regeln: Eine delegierte Aufgabe existiert **nur** in Paperclip (Kennung `NEX-n`, stabile UUID); NEXUS kopiert sie nicht. Eine Menschen-Aufgabe existiert nur in NEXUS. Verweise laufen über die Paperclip-Kennung bzw. UUID. **Noch nicht umgesetzt:** eine gespeicherte Verknüpfung Notiz ↔ Paperclip-Issue und ein Weg, eine NEXUS-Aufgabe bewusst zu delegieren.

## Sicherheitsmodell
- Paperclip läuft im Modus `local_trusted`, exposure `private`, gebunden an `127.0.0.1`. In diesem Modus gibt es **keine Authentifizierung**: Jeder Prozess auf dem Rechner mit Zugriff auf Port 3100 hat volle Board-Rechte. Das ist für eine Einzelplatz-Entwicklungsmaschine vertretbar, nicht für geteilte Rechner.
- NEXUS spricht Paperclip ohne Token an (passend zum Modus). Der Adapter erlaubt nur: lesen, Lauf abbrechen, Aufgabe anlegen und zuweisen. Log-Auszüge werden vor der Ausgabe von Tokens bereinigt (JWT, Bearer, `token=`, lange Hex-Werte).
- Der Agent läuft mit `dangerouslySkipPermissions=false` und einer Werkzeug-Allowlist (Lesen, `ls/find/wc/head/cat`, genau ein Rückmelde-Skript) sowie Sperrliste (`Edit, Write, NotebookEdit, WebFetch, WebSearch, Task`), 14 Turns, 300 s.
- Der Agent arbeitet in einer **Snapshot-Kopie** des Projekts (82 Dateien, SHA-256-Manifest). Nach den Läufen war keine Datei neu, geändert oder gelöscht (`scripts/wsl-snapshot-strict.sh`). Das Vault ist für den Agenten nicht erreichbar.
- Paperclip-Daten liegen unter `~/paperclip-nexus/home` in WSL, außerhalb von OneDrive und Vault.

## Bekannte Risiken
1. **Budget greift nicht.** Das Agenten-Budget (3 USD/Monat, `hardStopEnabled`) wertet `billed_cents`. Die Läufe sind als `subscription_included` abgerechnet, Paperclip bucht daher 0 Cent, obwohl die Läufe laut eigener Kostenanzeige 4,34 USD summieren. Die wirksamen Grenzen sind Turns, Timeout, Pausieren und Abbrechen.
2. **Zugangsdaten in WSL.** Die Claude-Anmeldung in WSL hat eine `~/.claude/settings.json` mit denselben Schlüsselnamen wie unter Windows erzeugt, darunter `JIRA_PERSONAL_TOKEN` und `CONFLUENCE_PERSONAL_TOKEN` (nur Namen geprüft, Werte nicht gelesen). Jeder Claude-Prozess in WSL, auch Paperclip-Agenten, kann diese Umgebung erben. Empfehlung: diese beiden Einträge dort entfernen. Das habe ich nicht getan, weil es deine Konfiguration ist.
3. **Kein Auth-Schutz** des Paperclip-API im Modus `local_trusted` (siehe oben).
