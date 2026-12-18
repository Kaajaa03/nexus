# Zielarchitektur

`web` (Vite + React + TS; CodeMirror 6, Sigma + graphology, React Flow) → `/api` + SSE → `server` (Hono + TS, 127.0.0.1) mit Modulen: vault, index (SQLite, später), agents, connectors (Registry), audit (append-only), scheduler.

- **Persistenz:** Markdown im Vault. SQLite nur für Index, Aufgaben, Läufe, Audit. Keine Wissensdubletten.
- **Realtime:** SSE; Dateiwächter für externe Vault-Änderungen (geplant).
- **Agenten:** Claude Agent SDK primär (`canUseTool` für Freigaben), Claude-Code-CLI als Fallback, Ollama per HTTP, ACP später. Haiku für Routine, Sonnet für Urteil, Budget je Lauf.
- **Sicherheit:** nur 127.0.0.1 plus Host-Header-Guard; Vault per Default read-only; Schreiben mit mtime-Check, Backup, atomar; Freigabe für destruktive/externe Aktionen; keine Secrets im Frontend.
- **Alt-Code:** Der Python-Server bleibt Referenz (Bases-Evaluator, Command-Flow). Nichts wird gelöscht.

**Ungeprüft:** Auth des Agent SDK, Lizenzen der Bibliotheken (vor Einbau prüfen).
