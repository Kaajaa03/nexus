<div align="center">

<img src="docs/assets/readme/hero.svg" alt="NEXUS — dein lokales KI-Cockpit über dem Obsidian-Vault" width="100%">

### Dein Vault. Deine Agents. Deine Freigabe.

NEXUS ist ein KI-Cockpit über einem Obsidian-Vault: Aufgaben, die lokale Claude-Agents abarbeiten,<br>
Fragen mit echten Quellen, Automationen mit Freigabe-Schritt. **Alles auf `127.0.0.1`.**

[![Node](https://img.shields.io/badge/Node-%E2%89%A5%2024-172640?style=for-the-badge&logo=node.js&labelColor=0B1320)](https://nodejs.org)
[![Plattform](https://img.shields.io/badge/Windows%20%C2%B7%20Linux%20%C2%B7%20macOS-172640?style=for-the-badge&labelColor=0B1320)](#-in-60-sekunden-startklar)
[![Lokal](https://img.shields.io/badge/Netzwerk-nur%20127.0.0.1-172640?style=for-the-badge&labelColor=0B1320)](#-sicherheit)
[![Telemetrie](https://img.shields.io/badge/Telemetrie-keine-172640?style=for-the-badge&labelColor=0B1320)](#-sicherheit)
<br>
[![E2E](https://img.shields.io/badge/E2E--Checks-992%20%E2%9C%93-3BAA5A?style=for-the-badge&labelColor=0B1320)](#-entwicklung)
[![Unit](https://img.shields.io/badge/Unit--Tests-768%20%E2%9C%93-3BAA5A?style=for-the-badge&labelColor=0B1320)](#-entwicklung)
[![TypeScript](https://img.shields.io/badge/TypeScript-strikt-172640?style=for-the-badge&logo=typescript&labelColor=0B1320)](#-architektur)

<a href="#-die-tour"><kbd> 🎬 Tour </kbd></a>&nbsp;
<a href="#-sechs-räume-ein-plan"><kbd> 🗺️ Bereiche </kbd></a>&nbsp;
<a href="#-die-befehlszeile"><kbd> ⌨️ Befehlszeile </kbd></a>&nbsp;
<a href="#-in-60-sekunden-startklar"><kbd> 🚀 Schnellstart </kbd></a>&nbsp;
<a href="#-konfiguration"><kbd> ⚙️ Konfiguration </kbd></a>&nbsp;
<a href="#-sicherheit"><kbd> 🔒 Sicherheit </kbd></a>

</div>

<br>

## 🎬 Die Tour

<div align="center">
<img src="docs/assets/readme/tour.gif" alt="Kurzer Rundgang: Halle, Befehlszeile, Aufgabe in Alltagssprache anlegen, Verlauf" width="100%">
<br><sub>Halle → Befehlszeile → Aufgabe in Alltagssprache anlegen → Verlauf. Alle Daten im Bild sind Demo-Daten.</sub>
</div>

<br>

<table>
<tr>
<td width="33%" valign="top">

#### 🧠 Fragt mit Quellen
Fragen an deinen Vault kommen mit **echten Quellen `[n]`**. Jede Nummer öffnet die Notiz, aus der die Antwort stammt. Nichts wird erfunden.

</td>
<td width="33%" valign="top">

#### 🤖 Arbeitet mit Agents
Aufgaben laufen über die **lokale Claude CLI**. Du siehst Änderungen, Kosten und Dauer und entscheidest danach: annehmen oder nachschärfen.

</td>
<td width="33%" valign="top">

#### 🚪 Wartet auf dich
Nichts mit Wirkung läuft ohne **Freigabe**. Wartet etwas, pulsiert in der Halle die **rote Tür**. Sonst ist es ruhig.

</td>
</tr>
</table>

## 🧭 Der Weg einer Aufgabe

<img src="docs/assets/readme/flow.svg" alt="Ablauf: Aufgabe, Freigabe, Agent, Prüfen, Erledigt, Daily-Log und Verlauf" width="100%">

Du legst eine Aufgabe an, zum Beispiel `/neu Backup prüfen !hoch bis freitag`. NEXUS ordnet sie einem Projekt zu und wartet auf deinen Klick. Erst dann startet der Agent. Danach prüfst du das Ergebnis und hakst die Aufgabe ab. Wiederkehrende Aufgaben legen sich dabei selbst neu an. Auf Wunsch landet eine Zeile im Daily-Log deines Vaults.

## 🗺️ Sechs Räume, ein Plan

Die Oberfläche ist ein **Flucht- und Rettungsplan bei ausgeschaltetem Licht**. Bereiche sind Räume, Notizen ihr Inventar. Was du zuletzt berührt hast, leuchtet nach und klingt ab. Das Leuchten trägt immer Information und ist nie Deko. Jeder Raum ist eine Taste entfernt: <kbd>Alt</kbd>+<kbd>1</kbd> bis <kbd>6</kbd>.

<table>
<tr>
<td width="58%"><img src="docs/assets/readme/halle.png" alt="Halle: Startbild mit dem, was jetzt dran ist"></td>
<td width="42%" valign="middle">

### 🏛️ Halle <sub><kbd>Alt</kbd>+<kbd>1</kbd></sub>

Das Startbild beantwortet eine Frage: **Was ist jetzt dran?** Oben steht, was wartet: Freigaben, Fehler, fällige Aufgaben. Darunter liegt der Plan deines Vaults mit Räumen, Fluchtwegen und nachleuchtenden Notizen.

Unten sitzt die **Befehlszeile**, das Kommando-Zentrum für alles.

</td>
</tr>
<tr>
<td width="42%" valign="middle">

### ✅ Arbeit <sub><kbd>Alt</kbd>+<kbd>2</kbd></sub>

Aufgaben in Alltagssprache anlegen, mit Priorität, Frist, Wiederholung und Projekt. Ein Klick startet einen lokalen Agent-Lauf. Du siehst die Ausgabe live und danach die **Änderungen als Diff** samt Kosten.

Das Brett bedienst du komplett per Tastatur: <kbd>j</kbd> <kbd>k</kbd> <kbd>Enter</kbd> <kbd>s</kbd> <kbd>e</kbd>.

</td>
<td width="58%"><img src="docs/assets/readme/arbeit.png" alt="Arbeit: Aufgabenliste mit Agent-Läufen"></td>
</tr>
<tr>
<td width="58%"><img src="docs/assets/readme/arbeit-review.png" alt="Arbeit: fertiger Lauf mit Änderungen, Kosten und Prüfschritt"></td>
<td width="42%" valign="middle">

### 🔍 Prüfen statt hoffen

Jeder fertige Lauf landet beim **Prüfen**. Er zeigt, welche Dateien sich geändert haben, was es gekostet hat und wie lange es gedauert hat. Passt es, hakst du ab. Passt es nicht, gibst du eine Rückmeldung und startest die nächste Runde, ohne Kontextverlust.

</td>
</tr>
<tr>
<td width="42%" valign="middle">

### 🧠 Wissen <sub><kbd>Alt</kbd>+<kbd>3</kbd></sub>

Der Vault im Browser: Notizen, Graph, „Zuletzt berührt“ und **Projekte**, die NEXUS aus deinen Projektnotizen erkennt. Fragen beantwortet NEXUS mit Quellen `[n]`, und die Vault-Recherche funktioniert auch ganz ohne KI.

</td>
<td width="58%"><img src="docs/assets/readme/wissen.png" alt="Wissen: Vault mit Notizen und Projekten"></td>
</tr>
<tr>
<td width="58%"><img src="docs/assets/readme/automationen.png" alt="Automationen: Vorlagen, Zeitplan und Freigabe-Schritt"></td>
<td width="42%" valign="middle">

### 🔁 Automationen <sub><kbd>Alt</kbd>+<kbd>4</kbd></sub>

Eine Vorlagen-Galerie (etwa das Morgenbriefing), eine Zeitplan-Engine und ein Verlauf jedes Laufs. **Schreibende Schritte warten immer auf deine Freigabe.** Notizen werden nur neu angelegt, nie überschrieben. Optional kommen Ereignisse aus einem lokalen **n8n** als Eingang dazu.

</td>
</tr>
<tr>
<td width="42%" valign="middle">

### 📜 Verlauf <sub><kbd>Alt</kbd>+<kbd>5</kbd></sub>

Was ist passiert? Läufe, Freigaben und Vault-Änderungen stehen gebündelt auf einer Zeitachse. Dazu kommt ein **Wochenrückblick**: erledigte und neue Aufgaben, Agent-Läufe, Kosten und geänderte Notizen, jeweils im Vergleich zur Vorwoche.

</td>
<td width="58%"><img src="docs/assets/readme/verlauf.png" alt="Verlauf: Zeitachse und Wochenrückblick"></td>
</tr>
<tr>
<td width="58%"><img src="docs/assets/readme/coach.png" alt="Coach: Vorschläge mit Belegen aus eigenen Transkripten"></td>
<td width="42%" valign="middle">

### 🎓 Coach <sub><kbd>Alt</kbd>+<kbd>6</kbd></sub>

Der Coach liest deine lokalen Claude-Code-Transkripte und macht **Vorschläge, jeden mit Belegen**: Tokenverbrauch, Cache-Treffer, Modellmix, ungenutzte Skills und den Gegenwert in API-Preisen. Er schlägt nur vor. Abgelegt wird erst nach deiner Freigabe.

</td>
</tr>
</table>

## ⌨️ Die Befehlszeile

<img src="docs/assets/readme/befehlszeile.png" alt="Befehlszeile mit Vorschlägen" width="100%">

<kbd>/</kbd> fokussiert die Zeile von überall. <kbd>Strg</kbd>+<kbd>K</kbd> öffnet die Liste mit Befehlen **und deinen Aufgaben**. Das erste Zeichen bestimmt, was passiert:

| Eingabe | Wirkung |
|---|---|
| `Wie läuft das Backup?` | Frage an den Vault, Antwort mit Quellen `[n]` |
| `/neu Rechnung prüfen !hoch bis freitag wöchentlich` | legt eine Aufgabe an, nach Bestätigung |
| `/aufgaben` `/wissen` `/coach` … | springt in einen Bereich |
| `@agent Auftrag …` | delegiert an einen Agent, mit Bestätigungszeile davor |
| `#notiz` · `#notiz ?frage` | sucht und öffnet eine Notiz, oder fragt mit ihr als Kontext |
| `>automation` | startet eine Automation, der Freigabe-Schritt bleibt |

> [!IMPORTANT]
> **Kein `!shell`.** Die Befehlszeile führt nie Shell-Befehle aus, und das bleibt so.

<details>
<summary><b>✍️ Schnell-Anlegen in Alltagssprache</b></summary>
<br>

<img src="docs/assets/readme/quickadd.png" alt="Schnell-Anlegen mit erkannten Feldern" width="100%">

| Wort | Erkannt als | Beispiele |
|---|---|---|
| `!hoch` `!mittel` `!niedrig` | Priorität | `!h`, `!m`, `!n`, `!!!` |
| `bis …` | Frist | `bis heute`, `bis morgen`, `bis freitag`, `bis 24.12.` |
| Wiederholung | erzeugt nach dem Abhaken die nächste Aufgabe | `täglich`, `werktags`, `wöchentlich`, `jede woche`, `monatlich` |
| Projektname | Zuordnung zu einem Projekt aus dem Vault | Stichwörter, Tags und Aliase deiner Projektnotizen |

Was du im Formular von Hand setzt, gewinnt immer gegen die Erkennung.

</details>

## 🎹 Tastatur

<img src="docs/assets/readme/shortcuts.png" alt="Tastatur-Übersicht (Taste ?)" width="100%">

| Überall | | Im Aufgaben-Brett | |
|---|---|---|---|
| <kbd>Alt</kbd>+<kbd>1</kbd> … <kbd>6</kbd> | Bereich wechseln | <kbd>j</kbd> / <kbd>k</kbd> · <kbd>↓</kbd> / <kbd>↑</kbd> | nächste / vorige Aufgabe |
| <kbd>/</kbd> | Befehlszeile | <kbd>Enter</kbd> | Details öffnen |
| <kbd>Strg</kbd>+<kbd>K</kbd> | Befehle und Aufgaben suchen | <kbd>s</kbd> | Agent starten |
| <kbd>?</kbd> | alle Tasten anzeigen | <kbd>e</kbd> | erledigt |
| <kbd>Strg</kbd>+<kbd>Enter</kbd> | in der Befehlszeile bestätigen | <kbd>f</kbd> | im Brett suchen |

## 🚀 In 60 Sekunden startklar

Du brauchst Node ≥ 24.

```bash
git clone https://github.com/Kaajaa03/nexus.git
cd nexus
npm run setup     # legt nexus.config.json an, installiert Abhängigkeiten, prüft die Umgebung
npm run dev       # API auf 8800 und Web auf 5180, Strg+C beendet beides
```

Dann öffnest du **http://127.0.0.1:5180/**. `npm run doctor` prüft den Zustand.

> [!TIP]
> NEXUS läuft **auch ohne Claude CLI und ohne Paperclip**. Die Vault-Recherche arbeitet ohne KI, und was fehlt, steht ehrlich als „nicht angebunden“ da. Für Agent-Läufe meldest du dich einmal selbst in der Claude CLI an.

<details>
<summary><b>Optional: Desktop-App, n8n, Paperclip</b></summary>
<br>

```bash
npm run desktop          # Electron-Hülle einrichten, danach: npm run desktop:start
npm run n8n              # n8n lokal und abgeschottet starten (127.0.0.1, ohne Telemetrie)
npm run paperclip -- setup && npm run paperclip -- start   # Agent-Organisation (Windows über WSL)
npm run paperclip:seed   # Organisation aus orgs/default.json anlegen
```

n8n installierst du vorher selbst (`npm install -g n8n`). NEXUS spricht n8n nur über eine lokale Adresse an.

</details>

## 🏗️ Architektur

```mermaid
flowchart LR
    V[("Obsidian-Vault<br/>Quelle der Wahrheit")]
    subgraph lokal["127.0.0.1"]
      W["Web-UI<br/>Vite + React · 5180"]
      S["Hono-API<br/>TypeScript · 8800"]
      C["Claude CLI<br/>lokale Agents"]
      N["n8n<br/>optional"]
      P[("Paperclip<br/>optional")]
    end
    G["GitHub · Azure DevOps<br/>nur lesend"]
    W <--> S
    S <-->|liest · schreibt nur mit Freigabe| V
    S -->|startet erst nach deinem Klick| C
    N -->|Ereignisse in den Eingang| S
    S <--> P
    G -->|Meldungen| S
```

| Ordner | Inhalt |
|---|---|
| `server/` | Hono-API, Agent-Runner, Vault-Zugriff, Tests (vitest) |
| `web/` | React + Vite, Nachleuchtplan-Oberfläche |
| `scripts/` | setup, dev, doctor, n8n, paperclip, desktop |
| `qa/` | Playwright-E2E mit eigenem Stack, README-Bilder |
| `vault/` | Starter-Vault zum Ausprobieren |
| `docs/` | Produkt, Design, Architektur, Roadmap |

## ⚙️ Konfiguration

Alles steht in `nexus.config.json` (git-ignoriert, Vorlage: [`nexus.config.example.json`](nexus.config.example.json)). Umgebungsvariablen haben Vorrang.

<details>
<summary><b>Alle Schlüssel</b></summary>
<br>

| Schlüssel | Umgebungsvariable | Bedeutung | Standard |
|---|---|---|---|
| `vault` | `NEXUS_VAULT` | Vault-Ordner, absolut oder relativ zum Repo | `vault` (Starter-Vault) |
| `vaultWrite` | `NEXUS_VAULT_WRITE=1` | NEXUS darf in den Vault schreiben (Editor, Daily-Log), mit Backup und Konfliktprüfung | `false` |
| — | `NEXUS_DAILY_LOG=0` | Daily-Log-Zeilen standardmäßig aus (Schalter in der Oberfläche, wirkt nur mit `vaultWrite`) | an |
| `port` / `webPort` | `NEXUS_PORT` / `NEXUS_WEB_PORT` | Ports | 8800 / 5180 |
| `dataDir` / `runsDir` | `NEXUS_DATA` / `NEXUS_RUNS_DIR` | Laufzeitdaten | `server/data` |
| `claudeExe` | `NEXUS_CLAUDE_EXE` | Claude CLI (sonst Suche im `PATH`) | automatisch |
| `claudeModel` | `NEXUS_CLAUDE_MODEL` | Modell für Zusammenfassungen | Haiku-Klasse |
| `defaultAgent` | `NEXUS_DEFAULT_AGENT` | Agent für neue Läufe | keiner |
| `maxParallel` | `NEXUS_MAX_PARALLEL` | gleichzeitige Agent-Läufe | 2 |
| `runTimeoutMin` | `NEXUS_RUN_TIMEOUT_MIN` | Abbruch nach Minuten | 30 |
| `permissionMode` | `NEXUS_PERMISSION_MODE` | `auto`, `acceptEdits`, `plan` oder `dontAsk` | `auto` |
| `claudeAgentsDir` | `NEXUS_CLAUDE_AGENTS_DIR` | lokale Claude-Code-Agents | `~/.claude/agents` |
| `transcriptsDir` / `skillsDir` | `NEXUS_TRANSCRIPTS_DIR` / `NEXUS_SKILLS_DIR` | Was der Coach liest | `~/.claude/projects`, `~/.claude/skills` |
| `skillDirs` | `NEXUS_SKILL_DIRS` | weitere Skill-Ordner (Pfad-Trenner des Systems) | leer |
| `coachAutoDraft` | `NEXUS_COACH_AUTO_DRAFT` | risikolose Coach-Entwürfe automatisch anlegen | aus |
| `prices` | nur in der Datei | Preise je Million Tokens für die Kostenschätzung | eingebaut |
| `n8nUrl` / `n8nApiKey` | `NEXUS_N8N_URL` / `N8N_API_KEY` | lokales n8n (nur 127.0.0.1 oder localhost) | aus |
| `paperclipUrl` / `paperclipStart` | `PAPERCLIP_URL` / `NEXUS_PAPERCLIP_START` | Paperclip-API und Startbefehl für `npm run dev` | `http://127.0.0.1:3100` / aus |
| `githubToken` / `githubUser` | `NEXUS_GITHUB_TOKEN` / `NEXUS_GITHUB_USER` | GitHub lesend: PRs, die auf dich warten | aus |
| `adoOrg` / `adoProject` / `adoToken` | `NEXUS_ADO_ORG` / `NEXUS_ADO_PROJECT` / `NEXUS_ADO_TOKEN` | Azure DevOps lesend: Work Items, fehlgeschlagene Pipelines | aus |
| `mcpServers` | `NEXUS_MCP_<ID>_CMD` | MCP-Konnektoren | keine |
| `desktopHotkey` | `NEXUS_DESKTOP_HOTKEY` | globales Tastenkürzel der Desktop-App | keins |

Tokens und Schlüssel bleiben lokal. Sie erscheinen nie im Frontend und nie im Log.

</details>

## 🔒 Sicherheit

| Prinzip | Was das heißt |
|---|---|
| **Nur `127.0.0.1`** | kein Netzwerk-Zugang von außen, keine Telemetrie, keine Secrets im Frontend |
| **Freigabe vor Wirkung** | Agent-Läufe, schreibende Automationen und Vault-Schreiben brauchen deinen Klick |
| **Vault bleibt Quelle der Wahrheit** | Schreiben nur mit mtime-Prüfung und Backup, nie ein Duplikat |
| **Kein Shell-Zugriff** | die Befehlszeile führt keine Shell-Befehle aus |
| **Ehrlich statt simuliert** | was nicht angebunden ist, steht als „nicht angebunden“ da |

## 🧪 Entwicklung

```bash
npm test          # vitest (Server + Web-Logik) und node:test
npm run check     # tsc und Build
node qa/home.mjs  # Playwright-E2E mit eigenem Stack auf 8811/5191 (installierter Edge)
node qa/readme-shots.mjs   # erzeugt die Bilder dieses READMEs mit Demo-Daten neu
```

Roadmap und nächste Schritte: [`docs/roadmap/ROADMAP.md`](docs/roadmap/ROADMAP.md) · [`docs/tasks/NAECHSTE_SCHRITTE.md`](docs/tasks/NAECHSTE_SCHRITTE.md)

<br>

<div align="center">

**Blau ist keine Deko.** In NEXUS trägt Farbe nur Bedeutung.<br>
<sub>Design-Spec: [`docs/design/NACHLEUCHTPLAN.md`](docs/design/NACHLEUCHTPLAN.md)</sub>

</div>
