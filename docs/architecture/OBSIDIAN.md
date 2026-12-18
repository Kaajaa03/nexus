# Obsidian-Kompatibilität

Gemessen am Live-Vault: 91 Notizen, 733 Dateien, 305 aufgelöste Links, 119 offene Links, 15 isolierte Notizen, Scan 74 ms.

**Unterstützt (Backend):** Frontmatter, Wikilinks (Alias/Heading werden beim Auflösen ignoriert), Embeds als Link, Tags (inline + Frontmatter), Baum, Suche, Backlinks, Graph.
**Reader (markdown-it):** Überschriften, Listen, Code, Zitate, Tabellen, Callouts (`> [!type]`), Wikilinks und Embeds als Link. Es fehlen: Embed-Inhalte, Math, Mermaid (KaTeX/Mermaid liegen im alten Vault unter `Brain/tools/vendor`), Task-Checkboxen, Footnotes.
**Nicht unterstützt:** Plugins (editing-toolbar, obsidian-git), Themes, Bases, Canvas-Rendering.
**Entscheidung:** Eigenbau auf CodeMirror 6. Eine einbettbare, reife Web-Implementierung von Obsidian wurde **nicht** gefunden oder geprüft (Lücke).
**Ausgeschlossen:** `Archiv/`, `_testvault/`, versteckte Ordner.

**Schreiben:** Server standardmäßig read-only; mit `NEXUS_VAULT_WRITE=1` nur `.md`, nicht in versteckten Ordnern, mtime-Konfliktprüfung (409), Backup der Vorfassung unter `server/data/backups`, atomarer Austausch. Getestet nur gegen eine Kopie (`qa/vault-copy`), nie gegen das echte Vault. Der Index wird nach dem Speichern für die Notiz aktualisiert; externe Änderungen werden erst nach Neustart erkannt (Dateiwächter fehlt).
