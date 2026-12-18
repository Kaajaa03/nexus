# Karte 04: Handtest (keine Programmierung)

Ziel: prüfen, was die Tests nicht abdecken. Ergebnisse als Liste an den Auftraggeber melden, Fehler als eigene Aufgaben notieren (nicht sofort alles reparieren).

## A) KI-Antworten in der Console
1. Claude CLI auf dem PC anmelden (`claude auth login`), `npm run doctor`: Zeile „claude … angemeldet“.
2. In `nexus.config.json` bei Bedarf `claudeModel` setzen (Arbeits-PC: erlaubtes Modell).
3. Console öffnen: Schalter „Mit KI zusammenfassen“ muss erscheinen. Einschalten, Frage zu einem Thema stellen, das im Vault steht.
4. Erwartet: Abschnitt „Antwort (KI, …)“ mit Verweisen wie `[1]`, darunter der geprüfte Auszug; KI-Badge in der Statuszeile.
5. Gegenprobe: Frage zu etwas, das nicht im Vault steht → „Keine passenden Notizen“, **keine** erfundene Antwort.
6. Notieren: Dauer, ob Verweise stimmen, ob Quellen-Schilder passen.

## B) Halle mit echten Daten
1. Zwei Claude-Code-Sessions starten, in einer einen Subagent auslösen.
2. Halle öffnen (Startbild): beide Sessions als Stationen, Lampe „arbeitet“ bei Aktivität, Subagent-Chip an der Session, Eintrag in der Abfahrtstafel.
3. Eine Vault-Notiz mit Claude lesen lassen → Notiz glüht im Reaktor mit Namen, in der Liste „← Projekt“.
4. Vollbild-Knopf auf dem Zweitmonitor testen.
5. Notieren: Lesbarkeit, Performance (Ruckeln?), alles, was verwirrt.

## C) Paperclip
`npm run paperclip -- setup`, `login`, `start`, `paperclip:seed`. Im Bereich Agents: zehn Agents, alle pausiert. Einen aktivieren, Aufgabe zuweisen, Ergebnis im Verlauf lesen, mit „Als erledigt markieren“ abschließen.

## D) Aufräumen
Alte wartende Test-Anfragen in der Console mit „Verwerfen“ löschen.
