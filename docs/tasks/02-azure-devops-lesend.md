# Karte 02: Azure DevOps lesend

> **STATUS: ERLEDIGT (gebaut, getestet mit eingespeister Antwort).** Nicht noch einmal bauen. Offen ist nur der Handtest mit echtem Token auf dem Arbeits-PC. Bei abweichenden Antworten nur `server/src/ado.ts` und `ado.test.ts` anpassen.

**Voraussetzung:** Karte 01 ist fertig (gleiche Struktur, gleiche Regeln). Diese Karte nur kurz, weil sie 01 nachbaut.

**Ziel:** Dir zugewiesene offene Work Items und fehlgeschlagene Pipeline-Läufe erscheinen als Meldungen. Nur lesen.

## Konfiguration (wie Karte 01, Schritt 1)
Felder: `adoOrg: string | null`, `adoProject: string | null`, `adoToken: string | null` (persönliches Zugriffstoken, nur Leserechte für Work Items und Build). Umgebung: `NEXUS_ADO_ORG`, `NEXUS_ADO_PROJECT`, `NEXUS_ADO_TOKEN`. Test und Beispielkonfiguration wie bei 01.

## Modul `server/src/ado.ts` und `ado.test.ts`
- Anmeldung: Header `Authorization: Basic <base64(":" + token)>`.
- Work Items: `POST https://dev.azure.com/{org}/{project}/_apis/wit/wiql?api-version=7.1` mit Body `{"query":"SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed','Done','Removed') ORDER BY [System.ChangedDate] DESC"}`, dann `GET https://dev.azure.com/{org}/{project}/_apis/wit/workitems?ids=<kommagetrennt, max 20>&fields=System.Title,System.State,System.WorkItemType&api-version=7.1`.
- Pipelines: `GET https://dev.azure.com/{org}/{project}/_apis/build/builds?statusFilter=completed&resultFilter=failed&$top=10&api-version=7.1`, nur Läufe der letzten 48 Stunden.
- Rückgabe: `{ items: AdoItem[] }` mit `kind: "Work Item" | "Pipeline"`, `title`, `url`, `meta`.
- Tests mit eingespeistem `fetchFn`: Work-Item-Antwort, Pipeline-Antwort, 401 ohne Token in der Meldung, leere Listen.

## Route und Oberfläche
Wie 01: `GET /api/ado/items`, Meldungen in `useOverview`: Work Items als `kind: "Aufgabe"`, fehlgeschlagene Pipelines als `kind: "Fehler"`. Ohne Konfiguration: nichts anzeigen.

## Auf dem Arbeits-PC beachten
Firmen-Proxy und Zertifikate (Node: Umgebungsvariable `NODE_EXTRA_CA_CERTS` auf das Firmenzertifikat setzen, **nie** die Prüfung abschalten). Token-Lebensdauer und erlaubte Rechte nach Firmenregeln.

## Abnahme
Wie 01: Tests, `npm run check`, `node qa/home.mjs` grün; von Hand sichtbar; kein Token im Repo.
