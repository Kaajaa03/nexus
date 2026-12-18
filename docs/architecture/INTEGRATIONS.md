# Konnektoren

Vertrag: `{id, capabilities[], status(), config schema, permissions, logs, errors}`. Die UI liest nur die Registry.

- **Obsidian/Vault:** Lesen implementiert+getestet; Schreiben per Opt-in, getestet nur gegen eine Vault-Kopie.
- **KayyOffice** (MIT, Electron-Overlay für Claude-Code-Agenten): Adapter liest JSONL-Logs. Pfad prüfen: Der alte Server nutzt `%APPDATA%\KayyOffice-OpenCode\logs`, das README nennt `%APPDATA%\KayyOffice`. Das signierte Protokoll nur nutzen, wenn Freigaben darüber laufen sollen.
- **Claude Code CLI:** Datei gefunden (Version 2.1.330, `NEXUS_CLAUDE_EXE`), aber `claude auth status` meldet loggedIn=false → Executor in NEXUS sichtbar als „nicht angemeldet“, Senden gesperrt. Adapter (stream-json, read-only Tools, Haiku) noch nicht geschrieben und deshalb ungetestet. Ollama: nicht installiert. Agent SDK: geplant.
- **Paperclip:** nur Konzeptquelle (eigener Postgres-Server, zu schwer). **OpenHands:** optionales Backend später (`@openhands/agent-canvas`), nicht Basis.
- **Jira/ADO/GitHub/GitLab/Jenkins:** geplant, Phase 6, lesend zuerst. ADO über den bestehenden WSL-az-Weg laut Vault-Regeln.

Die KayyOffice-Architektur (docs/ARCHITECTURE.md im Repo) wurde noch nicht gelesen.
