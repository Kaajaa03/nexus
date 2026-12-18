# Idee: Konnektoren über MCP (weiterentwickeln auf dem Arbeits-PC)

**Status:** Idee, nicht gebaut. Kandidaten und Lizenzen: `docs/architecture/REUSE_CANDIDATES.md`.

## Verwandte Ideen aus der Recherche (nicht gebaut)
Manometer je Session (Kontextfüllung), Rohrpost-Netz (Tool-Calls als Pakete auf Pfaden), Repo-Wärmekarte, Hook-basiertes Live-Dashboard wie agents-observe, Pixel-Büro wie pixel-agents (Lizenzen am Repo prüfen).

## Nutzen
- Echte Daten aus GitHub, Azure DevOps (später Jira, Ollama) im Cockpit: offene PRs, Pipeline-Fehler, Work Items im Meldetableau und als Aufgaben.
- Die Console beantwortet Fragen über mehr als das Vault („Welche PRs warten auf mich?“), weiter mit Quellen.
- Automationen mit Wirkung („Work Item anlegen“, „PR kommentieren“), weiter nur nach Freigabe-Schritt.
- Agents bekommen Werkzeuge; Wartung der Server liegt bei GitHub und Microsoft.

## Vorgehen
1. **Nur lesend starten:** GitHub (PRs, Issues, Checks) ins Meldetableau und in die Console. Auf dem Arbeits-PC danach Azure DevOps (Work Items, Pipelines).
2. Schmaler MCP-Client im Server, ein Konnektor = Name, Status, erlaubte Werkzeuge, Konfiguration (wie in `docs/architecture/INTEGRATIONS.md`).
3. Pro Konnektor eine **Liste erlaubter Werkzeuge**. Schreibende Werkzeuge erst danach, immer mit Freigabe und Audit.
4. Zugangsdaten nur auf dem Rechner (Umgebung oder `nexus.config.json`, git-ignoriert), nie im Frontend, nie im Repo.
5. Auf dem Arbeits-PC prüfen: Proxy und Zertifikate, Firmenregeln für Tokens (PAT-Lebensdauer), Zugriffsrechte.

## Offene Fragen
- Welche Systeme nutzt du dort täglich, in welcher Reihenfolge?
- Wie läuft die Anmeldung bei Azure DevOps (PAT, Entra)?
- Jira: kein belegter offizieller MCP-Server, Alternative klären.
- Darf Claude auf dem Arbeits-PC Daten aus diesen Systemen verarbeiten (Firmenrichtlinie)?
