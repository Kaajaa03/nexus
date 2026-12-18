# Wiederverwenden statt neu bauen: Kandidaten

Stand der Recherche: 2026-11-26. Sterne sind Momentaufnahmen aus Drittquellen und vor einer Entscheidung am Live-Repo zu prüfen. Lizenzen immer selbst gegenlesen, besonders bei „Core MIT, `ee/` kommerziell“.

| Thema | Kandidat | Lizenz | Was konkret übernehmen | Risiko / Aufwand |
|---|---|---|---|---|
| Coach: Kosten aus Transkripten | [ccusage](https://github.com/ryoppippi/ccusage) | MIT | Parser und Kostenaggregation als Backend-Modul, Preistabelle pro Modell; liefert die fehlenden Kosten im Coach | gering; Preistabelle muss gepflegt werden |
| Coach: Live-Kosten | [cccost](https://github.com/badlogic/cccost) | unbestätigt | Idee: Wrapper um `claude` | höher, Lizenz und Aktivität unbestätigt |
| Automationen: visueller Editor | [xyflow / React Flow](https://github.com/xyflow/xyflow) | MIT | Node-Canvas für die Automations-Abläufe (heute lineare Karten) | Layout und Zustand selbst bauen; neue Hauptversion |
| Automationen: Konzepte | n8n (Sustainable Use License, kein OSI) | nicht frei | nur Konzepte, keinen Code | Lizenz |
| Automationen: Konzepte | [Activepieces](https://github.com/activepieces/activepieces) | MIT-Core, `ee/` kommerziell | Aufbau von Triggern und Pieces als Vorbild | Lizenzgrenze beachten |
| Vault im Web | [Quartz](https://github.com/jackyzha0/quartz) | unbestätigt (vermutlich MIT) | Wikilink-, Backlink-, Graph-Auflösung als Referenz | Version und Lizenz prüfen |
| Command-Palette | [cmdk](https://github.com/pacocoursey/cmdk) | MIT | Unstyled Palette-Bausteine (Gruppen, Filter); unsere Palette ist selbstgebaut und funktioniert | wenig Aktivität seit 2025 |
| Agent-Tracing | [Langfuse](https://github.com/langfuse/langfuse) | MIT außer `ee/` | Konzepte für Traces und Kosten je Lauf | Docker-Stack zu schwer für lokal |
| Agent-UI | [OpenHands](https://github.com/All-Hands-AI/OpenHands) | MIT-Core | Inspiration für Agent-Arbeitsplatz (Terminal, Dateien, Plan) | nur Inspiration |
| Konnektor GitHub | [github-mcp-server](https://github.com/github/github-mcp-server) | MIT | offizieller MCP-Server für Issues, PRs, Code | Go-Binary, Token nötig |
| Konnektor Azure DevOps | [azure-devops-mcp](https://github.com/microsoft/azure-devops-mcp) | MIT (laut Drittquellen) | Work Items, Pipelines, Repos | Anmeldung/PAT nötig |
| Konnektor Ollama | [mcp-ollama (emgeee)](https://github.com/emgeee/mcp-ollama) | MIT (laut Aggregator) | lokale Modelle als Werkzeug | `rawveg/ollama-mcp` ist AGPL: meiden |
| Konnektor Jira | kein belegter offizieller Server | unbestätigt | Atlassian-Remote-Endpunkt nur aus Anleitungen | unbestätigt |

## Empfehlung (kleinster Schritt mit größtem Nutzen)
1. **Konnektoren über MCP statt eigener Adapter**: GitHub und Azure DevOps zuerst. NEXUS braucht nur einen schmalen MCP-Client und die bestehende Freigabe-Logik.
2. **Coach um Kosten erweitern** mit der Preistabelle-Idee aus ccusage (nicht den Code kopieren, sondern die Tabelle und die Rechenregel prüfen).
3. **Automationen**: erst Wiederholung und Zeitplan härten, dann React Flow, wenn Verzweigungen nötig werden.

Nicht prüfbar geblieben: Aider, Langfuse-Sterne, Quartz-Lizenz, Jira-MCP.
