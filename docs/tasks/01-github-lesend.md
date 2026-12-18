# Karte 01: GitHub lesend ins Meldetableau

> **STATUS: ERLEDIGT (gebaut, getestet mit eingespeister Antwort).** Nicht noch einmal bauen. Offen ist nur der Handtest mit echtem Token auf dem Arbeits-PC (siehe Karte 04). Bei abweichenden Antworten des Servers nur `server/src/github.ts` und `github.test.ts` anpassen.

**Ziel:** Offene Pull Requests, die auf dich warten, und deine eigenen offenen PRs mit Check-Status erscheinen als Meldungen im Meldetableau (Console) und in der Alarmleiste der Halle. Nur lesen, nichts schreiben.

**Entscheidung:** Einfache REST-Anfragen an `https://api.github.com` mit einem Token, **kein** MCP (weniger Teile, leichter zu testen). Für GitHub Enterprise: Basis-URL einstellbar.

## Schritt 1: Konfiguration (`server/src/config.ts` und `config.test.ts`)
Neue Felder in `NexusConfig`: `githubToken: string | null`, `githubApi: string` (Default `https://api.github.com`), `githubUser: string | null`.
Umgebung: `NEXUS_GITHUB_TOKEN`, `NEXUS_GITHUB_API`, `NEXUS_GITHUB_USER`. Datei-Schlüssel: `githubToken`, `githubApi`, `githubUser`.
Test zuerst: Defaults sind `null`/`https://api.github.com`, Umgebung überschreibt Datei (wie die vorhandenen Tests dort). `nexus.config.example.json` um die drei Schlüssel (mit `null`) ergänzen.

## Schritt 2: Modul `server/src/github.ts` (neu) mit Test `github.test.ts`
```ts
export interface GhPr { repo: string; number: number; title: string; url: string; author: string; updated: string; draft: boolean; checks: "ok" | "fehler" | "läuft" | "unbekannt"; reason: "Review angefragt" | "Eigener PR" }
export async function fetchPrs(cfg: { token: string; api: string; user: string }, fetchFn: typeof fetch = fetch): Promise<GhPr[]>
```
- Anfragen (Header `Authorization: Bearer <token>`, `Accept: application/vnd.github+json`, `User-Agent: nexus`):
  1. `GET {api}/search/issues?q=is:pr+is:open+review-requested:{user}&per_page=20`
  2. `GET {api}/search/issues?q=is:pr+is:open+author:{user}&per_page=20`
  3. Pro PR (höchstens 10) `GET {pr.pull_request.url}` und `GET {api}/repos/{repo}/commits/{head.sha}/status` → `state`: `success`→ok, `failure|error`→fehler, `pending`→läuft, sonst unbekannt.
- Fehler (401, 403, Netz): eine verständliche Fehlermeldung werfen, **den Token nie in die Meldung schreiben**.
- Tests mit eingespeistem `fetchFn` (kein Netz): zwei Suchantworten + Status → erwartete `GhPr`-Liste; 401 → Fehlermeldung ohne Token; leere Antwort → `[]`.

## Schritt 3: Route (`server/src/index.ts`)
`GET /api/github/prs` → ohne Token: `200 { configured: false, items: [] }`; sonst `200 { configured: true, items }`; bei Fehler `200 { configured: true, items: [], error: "…" }` (kein 5xx, damit die Konsole sauber bleibt). Ergebnis 60 s im Speicher zwischenspeichern.

## Schritt 4: Oberfläche
- `web/src/app/data.ts`, Funktion `useOverview`: zusätzlich `GET /api/github/prs` laden. Pro PR mit `reason === "Review angefragt"` eine Meldung `{ kind: "Aufgabe", title: "PR prüfen: <title>", meta: "GitHub · <repo>#<number> · <checks>", action: { type: "url", url } }`. Eigene PRs mit `checks === "fehler"` als `kind: "Fehler"`.
- `web/src/app/types.ts`: `AttentionItem.action` um `{ type: "url"; url: string }` erweitern; in `App.tsx` Funktion `act`: `window.open(x.url, "_blank", "noopener")`.
- Wenn `configured` false ist: nichts anzeigen (keine Fehlermeldung).

## Abnahme
- Unit-Tests grün (`config`, `github`). `npm run check` grün. `node qa/home.mjs` bleibt grün.
- Von Hand: Token in `nexus.config.json` eintragen (Datei ist git-ignoriert), `npm run dev`: Meldungen erscheinen. Ohne Token: nichts, kein Fehler.
- `git grep -n "ghp_\|github_pat_"` findet nichts.
