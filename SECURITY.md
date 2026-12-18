# Sicherheit

NEXUS läuft ausschließlich lokal auf `127.0.0.1`. Es sammelt keine Telemetrie und sendet nichts an Dritte.

## Lücke melden

Bitte **kein öffentliches Issue** für Sicherheitslücken. Nutze stattdessen [„Report a vulnerability“](https://github.com/Kaajaa03/nexus/security/advisories/new) (GitHub Private Vulnerability Reporting).

Hilfreich sind:

- betroffene Version oder Commit
- Schritte zum Nachstellen
- was ein Angreifer damit erreichen kann

Du bekommst innerhalb von 7 Tagen eine erste Antwort.

## Unterstützte Versionen

| Version | Unterstützt |
|---|---|
| 1.x | ✅ |
| < 1.0 | ❌ |

## Sicherheitsmodell

- **Nur `127.0.0.1`**: Server und Web-UI lauschen nicht im Netzwerk.
- **Freigabe vor Wirkung**: Agent-Läufe, schreibende Automationen und Vault-Schreiben brauchen einen Klick.
- **Kein Shell-Zugriff** aus der Befehlszeile.
- **Vault-Schreiben** ist standardmäßig aus (`vaultWrite: false`). Wenn es an ist, nur mit mtime-Prüfung und Backup.
- **Tokens** (GitHub, Azure DevOps, n8n) bleiben in `nexus.config.json` oder Umgebungsvariablen. Sie erscheinen nie im Frontend und nie im Log.
- **Agents** laufen über die lokale Claude CLI. NEXUS nutzt nie `--dangerously-skip-permissions`.
