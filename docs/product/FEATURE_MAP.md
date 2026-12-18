# Feature Map

| Bereich | Fähigkeit | Abhängig von | Status |
|---|---|---|---|
| Vault-Backend | Scan, Baum, Suche, Graph, Backlinks, sicheres Schreiben | – | Lesen: getestet gegen Live-Vault. Schreiben (mtime-Konflikt, Backup, atomar, Traversal-Schutz): getestet gegen Vault-Kopie, am echten Vault gesperrt (403) |
| Command Center (Betriebszentrale) | Lagemeldung, Liniennetz + Agentenlinie, Abfahrtstafel, „Wartet auf dich“, Zeitband | Vault, Paperclip, Aufgaben | implementiert+getestet (`qa/app.mjs`, 4 Auflösungen ohne Scrollen); Freigabe-Zahl kommt aus Paperclip |
| Command-Palette | Notizsuche | Vault | implementiert+getestet; Befehle/Agenten-Aufträge fehlen |
| Knowledge Workspace | Baum, Tabs, Reader, Fahrplan-Inspector, Panels resizable | Vault | implementiert+getestet; Splits fehlen |
| Editor | CodeMirror 6 Quelltext, Speichern, Konflikt, Entwürfe | Vault write | Quelltext implementiert+getestet (Kopie); Live Preview, Embeds, Mermaid/Math geplant |
| Graph | Sigma+graphology: gesamt/lokal, Suche, Linienfilter, Hover, Auswahl | Vault | implementiert+getestet; gespeicherte Ansichten, Tag-Filter, Einstellungen fehlen |
| Command-Ausführung | Lifecycle (10 Schritte), Kontext-Retrieval, Quellen, Zitat-Verifikation, Freigabe, Verlauf, Abbruch, Löschen | Vault | implementiert+getestet (`qa/runs.mjs` 26/26) mit **lokalem, extraktivem Executor** (keine KI, keine Interpretation). Natürliche Sprache wird nur über Stichwörter/Umfang verstanden |
| Agenten | Registry, Läufe, Ereignisse, Werkzeugaufrufe, Ergebnis, Abbruch, Delegieren | **Paperclip 2026.1117.0** (`docs/integrations/`) | implementiert+getestet für einen echten Claude-Code-Agenten (`qa/agents.mjs` 22/22, Lauf NEX-1 erledigt). Offen: Organigramm, Freigaben, Budget-Wirkung, Events statt Polling, mehrere Agenten |
| Projekte/Aufgaben | Aufgaben aus Freigabe, Herkunft + Zitat, Status, Nachweispflicht; **Delegieren an Paperclip-Agenten** (nur Verknüpfung in NEXUS, Status live aus Paperclip, „erledigt“ serverseitig gesperrt) und Abschnitt „Delegiert in Paperclip“ (`qa/delegation.mjs`) | Aufträge | Aufgabenliste implementiert+getestet (JSON-Datei, kein SQLite); Kanban-Drag, Kalender, Timeline, Abhängigkeiten, Projekt-Workspaces geplant |
| Automationen | React-Flow-Editor + Scheduler | Agenten | geplant (Phase 6) |
| Konnektoren | KayyOffice, Jira, ADO, GitHub, Ollama | Registry | geplant (Phase 6) |
