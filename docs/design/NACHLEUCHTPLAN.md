# Nachleuchtplan — Design-Spec (ersetzt „Schaltwarte“, Stand 2026-11-29)

Vom Nutzer gewählt, Palette **Blaupause**. Visuelle Referenz: `mockups/nachleuchtplan-d5.html` (+ PNG). Das Mockup ist Vorbild für Look und Struktur, NICHT Quelltext zum Kopieren: in der App kommen alle Daten live aus dem Server.

## Konzept
Die Halle ist ein Flucht- und Rettungsplan im Planschrank bei ausgeschaltetem Licht. Vault-Zonen sind Räume, Notizen deren Inventar, Claude-Sessions laufen als Fluchtwege mit Pfeilen zu den Ausgängen BASH / READ / WRITE. **Nachleuchten** = Alter der letzten Berührung: berührte Notizen/Räume/Pfeile werden hell („frisch“) und klingen über 15 min exponentiell ab (Farbe/Opacity aus `touched_at`). Das Leuchten ist Information, nie Deko.

## Harte Regeln
- Kein Orange, kein Grün. Kein blur, box-shadow, Verlauf, Glow, text-shadow, Glas, Emoji. Nachleuchten ist eine FLACHE Füllfarbe zwischen zwei Hex-Werten.
- Rot nur für Freigabe/Fehler. Keine abgerundeten Karten-Raster, keine gleichen Kacheln, kein Eyebrow-Label über Überschriften.
- Alle Schriften lokal einbinden (kein CDN): Big Shoulders Stencil (Display: Raumnamen, große Zahlen), B612 (Text/Labels), B612 Mono (Pfade/Werte).
- Mindestschrift 12 px, Mono-Werte 13 px, Text-Kontrast ≥ 4,5:1. `prefers-reduced-motion` respektieren, Tastatur zuerst.
- Keine Fake-Daten (CLAUDE.md): Unverbundenes als „nicht angebunden“. Schreibende/nach außen wirkende Aktionen nur mit Freigabe.
- CSS ist global: neue Klassen eindeutig benennen (Präfix `np-`), vor Push E2E prüfen.

## Palette Blaupause (CSS-Variablen)
Grund `#0B1320` · Fläche `#111C2E` / Stufe2 `#172640` · Linie fein `#25344D`, mittel `#3F5878`, stark `#8EA9C9` · Text `#DDE6F2` · Text2 `#9AAAC0` · Nachleucht frisch `#E8F4FF` → abgeklungen `#4B6286` · Signal2 (Piktos/Linien aktiv) `#8FB8E8` · Rot (Freigabe/Fehler) `#F05A4F`, auf roter Fläche dunkler Text `#0B1320`. Palette zusätzlich als zweite Variante „Stahl“ vorbereiten (kühles Stahlgrau statt warmem Grau, NEX-59: Grund `#131518`, Fläche `#1B1E23`/`#22252B`, Linien `#31353C`/`#565C66`/`#9BA5B0`, Text `#E4E7EB`, Text2 `#A4ACB5`, Nachleucht `#F2F5F8`→`#5C626B`, Signal2 bläulich abgesetzt vom Nachleuchten `#A2B8CB`, damit aktive Linien/Piktos erkennbar bleiben), umschaltbar per `data-pal` am `<html>`, Default Blau.

## Palette Hell (dritte Palette, `data-pal=hell`)
Helles Papier, dunkle Tinte; die Rolle der Farben bleibt gleich, nur das Licht ist umgekehrt. Wie in Blau/Stahl sind die Flächen gegenüber dem Grund zur hellen Seite verschoben („Papier auf dem Tisch“): Grund `#E8E6E1` · Fläche `#F7F6F2` / Stufe2 `#EAE8E2` · Linien `#D2CFC7`/`#9E9A91`/`#6E6A62` · Text `#1E2731` · Text2 `#4C5560` · `color-scheme: light` (NEX-59 Runde 2: vorher lag alles auf einer gelblich-beigen Stufe mit Oliv-Linien — wirkte wie eine durchgehende, gebräunte Creme-Fläche. Jetzt neutral-warm statt gelblich, Linien neutral statt Oliv, und die Ebenen deutlich getrennt: Stufe2 sichtbar dunkler als die Fläche, Mittellinie kräftig genug für Graph-Kanten auf den hellen Flächen). Das Nachleuchten glüht DUNKEL statt hell: frisch = dunkle Tinte `#223140`, abgeklungen `#8B8880` (NEX-59: vorher `#B7B0A0`, dann `#9F9885`, dann `#96928A` — zu hell bzw. Oliv-Stich; jetzt klar dunkler als die Mittellinie, damit die Abkling-Skala ablesbar bleibt). Signal2 (Piktos/Linien aktiv) `#34557B`. Rot bleibt nur Freigabe/Fehler, dunkler abgestimmt, damit es auf Papier als Text lesbar bleibt — auch auf Stufe2: `#A93226`, Text auf roter Fläche `#E8E6E1`. Alle Textkontraste ≥ 4,5:1 auf allen drei Flächen (geprüft in `server/src/palette.test.ts`, zusammen mit dem Vertrag CSS ↔ `pal.ts` für Canvas/SVG-Farben und der Forderung lit/sig ≥ 1,5). Umschalter in der Kopfzeile (`.palsw`), Wahl in localStorage `nx-pal`, Restore vor dem ersten Paint (Inline-Skript in `web/index.html`).

## Fokus-Hierarchie (max. 1 Fokus, feste Priorität)
Quelle: `attention`-Liste in `web/src/app/data.ts` und `/api/live`.
1. **Freigabe wartet** (kind=Freigabe): rote Tür pulsiert (1×/2 s), Fokus-Pfeil Plan→Tür, Schriftfeld rechts wird Entscheidungskarte; Räume auf 40 %, Fluchtwege statisch.
2. **Fehler** (Pipeline, PR-Checks, Run failed): ein Raum „STÖRUNG“ mit Warnschraffur, Kennzahl rot; Sessions grau.
3. **Agent arbeitet** (session.status=arbeitet): genau EIN Fluchtweg animiert (neueste Session), Detail A groß; andere nur dünne Linien.
4. **Ruhe**: Befehlszeile groß/mittig mit Cursor, Tagesbriefing-Zeile darüber; Plan bei ~25 %, statisch.
Regeln: Wechsel nach oben sofort, nach unten erst nach 8 s Hysterese. `Tab` = nächster Fokus-Kandidat, `Esc` quittiert (ack-Mechanismus existiert schon, localStorage). Oben eine Fokus-Zeile: „JETZT: 1 Freigabe · … · seit 3 min“.
WICHTIG: „Rote Tür“ zeigt NUR echte Freigaben (NEXUS-Runs `/api/runs/:id/approve`, Paperclip `/api/paperclip/approvals/:id/:action`, Automationen `/api/automations/runs/:id/decide`). `wartet` in `live.ts` heißt nur „20 s–3 min inaktiv“ und ist KEINE Freigabe. Keine simulierten Freigaben.

## Halle als Arbeitstisch (ab 2026-12-04, ersetzt Teile unten)
Die Halle besteht jetzt aus drei Zonen nebeneinander: **Braucht dich** (Freigaben inline entscheiden, Fehler/Aufgaben öffnen oder quittieren, veraltete Freigaben gedämpft gruppiert), **Läuft jetzt** (lokale Sessions aufklappbar mit Werkzeugen, Profil, Subagents, Ereignisstrom; darunter Paperclip-VM-Läufe) und **Vault** (Plan als Mini-Karte ohne Legende/Rahmen, „Groß“ blendet „Braucht dich“ aus; darunter „Zuletzt“). Die rote Tür öffnet die Freigabe in „Braucht dich“. Entfallen: Planrahmen mit Maßketten, Hover-Fadenkreuz, Leaders, Schriftfeld, Detail A/B/C, Außenraum im Plan, Entscheidungskarte im Plan. Details: `docs/superpowers/specs/2026-12-04-halle-arbeitstisch-design.md`.

## Interaktionen in der Halle (Stand 2026-11-29, teils abgelöst, siehe oben)
- Raum klicken: zeigt die 5 zuletzt berührten Notizen der Zone (`/api/recent`, `/api/tree`); Notiz-Hover: Vorschau (6 Zeilen + Backlinks, `/api/note`, `/api/graph`), Klick öffnet Drawer.
- Session/Fluchtweg klicken: Detailpanel mit Ereignis-Stream (`events`). Ausgang BASH/READ/WRITE klicken: Filter (z. B. nur Schreibzugriffe der letzten 15 min).
- Rote Tür: Entscheidungskarte inline mit Genehmigen / Ablehnen / Details (Muster aus `Console.tsx`).
- Stückliste-Zeile (Subagents): Spur hervorheben, Hover = letzte Events. „Abbrechen“ nur für Paperclip-Runs.
- Kennzahl klicken: Drill-down (Tokens → Kosten via `pricing.ts`, falls Endpoint klein ergänzbar).
- Detail B/C kompakt, bei Hover/Fokus aufklappbar.
- Hover-Fadenkreuz: Spalte+Zeile im Rahmen leuchten; Maßketten zeigen Notizanzahl der Zone unter dem Cursor.
- Plotter-Aufbau beim Laden (~900 ms): Wände → Inventar → Raster; danach Pfeile.

## Befehlszeile (Kommando-Zentrum)
Präfix bestimmt Modus, Prompt-Marke wechselt die Farbe:
- Freitext: Vault-Frage mit Quellen (`POST /api/runs`, bestehender Console-Weg).
- `/halle /wissen /aufgaben /agents /coach …`: Navigation; `/neu Aufgabe …`: legt Aufgabe nur nach Bestätigung an.
- `@agent Auftrag`: Delegation an Paperclip (`/api/paperclip/issues`, `routeAgentName`), Bestätigungszeile davor.
- `#notiz`: Autovervollständigung über `/api/search`, Enter öffnet Drawer; `#notiz ?frage` stellt Frage mit `contextPath`.
- `>automation`: startet Automation (`/api/automations/:id/run`), Freigabe-Schritt bleibt.
- **KEIN `!shell`.** Nie bauen.
Verhalten: Verlauf ↑/↓ (localStorage), Ghost-Completion + Vorschau-Zeile darunter („→ legt Issue an, Agent …, wirkt nach außen: Freigabe nötig“), Ergebnisse als „Aktenvermerk“ (Normblatt-Streifen mit Vermerk-Nr., Quellen als Positionsnummern, `Esc` klappt ein), schreibende Aktion = Vermerk „ZUR FREIGABE“, `Strg+Enter` genehmigt. `/` oder `:` fokussiert die Zeile von überall. Strg+K (Palette) geht in der Zeile auf.

## Weitere Bausteine (nach den Top-3)
Tagesbriefing-Streifen (Ruhe-Fokus, aus attention); Azure-DevOps/GitHub als „Außenraum“ (rote eigene Pipeline = verrauchter Raum, Klick öffnet URL; `/api/ado/items`, `/api/github/prs`; Pipelines sind bereits auf „meine“ gefiltert, ohne Token „nicht angebunden“); Token-/Kostenpegel; Coach-Hinweis des Tages; Präsentationsmodus (ohne Pfade/Titel).

## Bewusst NICHT in die Halle
Ticker-Laufband, Oszilloskope/Gauges pro Session, mehrere gleichzeitig animierte Fluchtwege, Kanban/Graph/Editor, `!shell`, Zeitreise (fehlt Snapshot-Log), mehr als ~6 Kennzahlen, simulierte Freigaben.

## Tab Arbeit (ab 2026-12-05, ersetzt Aufgaben + Agents)
Ein Tab statt zwei. Links das Board Offen · Läuft · Prüfen · Erledigt (Blockiert und Fehler sind Markierungen am Rand der Karte, keine Spalten). Rechts die Mannschaft: jeder lokale Agent mit der Aufgabe, an der er gerade arbeitet (Lichtkante hell), darunter die VM (Paperclip). Klick auf eine Karte legt das Detail über die Mannschaft. Im Detail der Agent-Lauf: Agent · Ordner, Live-Zeilen der Werkzeugaufrufe, Ergebnis, geänderte Dateien. Karten tragen eine Schnellaktion als Lasche unten rechts (Starten, Abbrechen, Erledigt). Statistik (Stückliste, Laufweg) nur aufgeklappt unter dem Board. Spec: docs/superpowers/specs/2026-12-05-arbeit-tab-design.md.

## Andere Tabs (gleiche Welt, je 1 Satz)
Console: Funkprotokoll im Schriftfeld-Raster, Quellen als Bezugslinien. Wissen: Raum als Detailzeichnung 5:1, Notizen als Bauteile mit Positionsnummern. Aufgaben: Revisionstabelle (Rev., Änderung, Status), offene Punkte als Revisionswolken. Automationen: Schaltplan mit Leitungen/Relais, „nicht angebunden“ = gestrichelte offene Leitung. Agents: Sammelplatz groß, Agent = Stücklisten-Zeile mit Laufweg. Coach: Abnahmeblatt mit Prüfstempeln, die abklingen.

## Umsetzung Schritt 2b/3 (Stand 2026-11-29)
- Fokus: `web/src/app/focus.ts` (reine Logik, getestet). Esc quittiert über den ack-Speicher der App (`nexus.ack`), Quittierung eines arbeitenden Agents gilt nur für diese Arbeitsphase. Esc-Reihenfolge in der Halle: Karte, Raum-Panel, Strom/Spur, Ausgangs-Filter, erst dann Fokus.
- Fehler-Fokus: „STÖRUNG“ ist ein eigener Raum (Schraffur-Pattern) unten rechts über der Halle, weil Pipeline-/PR-/Run-Fehler zu keiner Vault-Zone gehören; Inhalt sind die echten Fehlermeldungen.
- Ruhe: Befehlszeile und Tagesbriefing liegen mittig über dem auf 25 % gedimmten Plan (gleiches Eingabefeld, kein zweites).
- Freigaben: `useOverview` liefert `approvals` einzeln (Run mit Vorschlägen, Paperclip nur offene, Automation). Die Entscheidungskarte nutzt ausschließlich die bestehenden Endpoints.
- Nicht umgesetzt: Kennzahl Tokens als Drill-down auf Kosten (es gibt keinen Kosten-Endpoint für 15 min; `pricing.ts` kennt nur 30-Tage-Summen des Coach).

## Umsetzung Schritt 4 – Befehlszeile (Stand 2026-11-29)
- Dateien: `web/src/app/cmdline.ts` (reiner Parser, Vorschau, Ghost, Vorschlagslisten, Verlauf; getestet in `server/src/cmdline.test.ts`), `CommandLine.tsx` (Zeile, Modi, Daten, Tastatur), `Vermerk.tsx` (Aktenvermerk). `Palette.tsx` ist entfernt: Strg+K fokussiert die Zeile mit offener Liste (aus anderen Bereichen führt es in die Halle); `/` und `:` fokussieren sie von überall außer in Eingabefeldern.
- Modi: Freitext = Vault-Frage (`/api/runs`, lokal; folgt dem KI-Schalter der Console, die Vorschau sagt es), `/halle /console /wissen /aufgaben /automationen /agents /coach` Navigation, `/neu` Aufgabe (`/api/tasks`; der Server verteilt sie danach automatisch per `routeAgentName`), `@agent` Delegation (`/api/paperclip/overview` für Namen, `/api/paperclip/issues`), `#notiz` (`/api/search`, leer = zuletzt geändert; `#notiz ?frage` mit `contextPath`), `>automation` (`/api/automations/:id/run`, Freigabe-Schritt bleibt). `!` führt nie etwas aus (Hinweis „Shell bewusst nicht unterstützt“).
- Bestätigung: `/neu` und `@agent` erzeugen einen Vermerk „ZUR FREIGABE“ und die Bestätigungszeile („Enter = anlegen · Esc = abbrechen“); `Enter` oder `Strg+Enter` genehmigt, `Esc` verwirft, `Wiederholen` fragt erneut nach der Freigabe. `>automation` startet direkt (ihr Schreiben bleibt hinter ihrem eigenen Freigabe-Schritt, die Entscheidung fällt in der roten Tür).
- Aktenvermerk: Streifen über dem Schriftfeld (gleiche Höhe, nie über dem Plan), `V-nnn` laufend (localStorage `nexus.vermerk`), Quellen als Positionen `[n]`, `Esc` klappt ein, `←/→` blättern bei leerer Zeile, Verlauf in `nexus.cmdhist` (50, ohne Duplikate). Antworten laufen über `markdown.ts` (kein HTML), `[n]` im Text verweist auf die Quellenposition.
- Ruhe: die Zeile liegt im Befehlszeilenbereich unten (98 px statt 66 px, Cursor blinkt), das Tagesbriefing steht in der Vorschau-Zeile darunter; es wird nichts mehr über den Plan gelegt.

## Umsetzung Schritt 5 – Außenraum (Stand 2026-11-29)
- Dateien: `web/src/app/aussen.ts` (reine Logik: Zustände, Layout, Umbruch; getestet in `server/src/aussen.test.ts`), `Aussenraum.tsx` (eigenes SVG rechts neben den Ausgängen, über den Bezugslinien), `plan.ts` (`buildLayout(…, ext)` reserviert die Breite, `Layout.aussen`). Daten: `/api/ado/items` und `/api/github/prs` über `useOverview` (`ext`, Rohantworten; ADO-Pipelines sind serverseitig bereits auf „meine“ und 48 h gefiltert).
- Darstellung: Raum AUSSERHALB der Hallenwand mit eigener Wand (Teilräume AZURE DEVOPS und GITHUB). Je rote Pipeline und je eigener PR mit roten Checks ein „verrauchter“ Raumteil (Warnschraffur, rote Kante), je offenes Work Item und je PR mit Review-Anfrage ein Symbol. Zeilen sind Links (`target=_blank`, `rel=noopener noreferrer`, nur http/https); Hover zeigt Titel und Meta. Überlauf wird zu „+ n weitere“, Pipelines haben Vorrang.
- Ehrliche Zustände: nicht konfiguriert = gestrichelter Umriss „ADO/GitHub nicht angebunden“, Serverfehler = Meldung des Servers, keine Antwort = „nicht abrufbar“, ohne Befund „keine rote Pipeline“ usw.
- Fehler-Fokus: ersetzt das STÖRUNG-Overlay. Der Außenraum bekommt die rote Wand und „n Fehler“, die Räume gehen auf 55 %. Fehler ohne Platz im Plan (z. B. fehlgeschlagene Anfrage) erscheinen als Fokus-Zeile mit Schaltfläche „Öffnen“. Tab erreicht die erste rote Zeile (`data-cand="aussen"`).
- Layout: die Treemap wird schmaler (Außenraum 190–240 px ab 1440 px, sonst 144–160 px); Entscheidungskarte und Raum-Panel respektieren die neue Kante.

## Umsetzung Schritt 5b – andere Tabs im Plan-Stil (Stand 2026-11-29)
Nur Optik und Konsistenz, keine Funktionsänderung; geprüft per Screenshot (Blaupause, 1440×900 und 1366×768).
- Console: die Meldezeile ist eine schmale Statuszeile (Art-Marke + Meta, eine Titelzeile mit `title`); Rot nur als kleines Feld an der Marke „Freigabe“/„Fehler“, auch bei der großen Zahl („Freigabe wartet“ als Feld statt roter Ziffer).
- Aufgaben: Revisionstabelle. Kopf „Rev. | Änderung · Status“, Karten als eckige Zeilen: Rev. = Buchstabe aus den echten Nachträgen (A = angelegt, B = ein Nachtrag …), Status-Marke, Titel.
- Agents: Stückliste „Sammelplatz“ mit Pos.-Nr. (1, 1.1 … nach Berichtslinie), Benennung, Werkstoff = Modell, Status; ohne Paperclip ein gestrichelter Kasten „nicht angebunden“.
- Automationen: nicht angebundene Schritte (Notiz bei schreibgeschütztem Vault, Agent-Auftrag ohne Paperclip) und Automationen mit abgeschaltetem Zeitplan haben gestrichelte Leitung und Baustein samt Grund.
- n8n (hybrid): Segmentschalter „NEXUS | n8n“ oben in der linken Spalte (Klassen `au-n8n-`, `np-n8n.css`). n8n-Ansicht: Statuszeile, bei fehlender Anbindung Einrichtungs-Checkliste, Workflow- und Ausführungsliste (Poll 15 s nur sichtbar) und Karte „Eingang für n8n“ mit Token-Rotation (zweistufig, Token nur einmal sichtbar). n8n legt nur Aufgaben an; Agents startet Nutzer in Arbeit.
- Coach: Prüfstempel „GEPRÜFT tt.mm.“ je Tipp; die Stempelfarbe klingt flach über 7 Tage ab (Alter der Auswertung `generatedAt`; Tipps selbst tragen kein Datum).
- Wissen: Leerzustände als gestrichelte Kästen im selben Stil; Liste und Graph unverändert.
