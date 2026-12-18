# Art Direction: „Schaltwarte“ (Reaktor-Leitstand)

**Leitidee:** NEXUS als Leitstand eines Industriewerks mit Störmeldetableau und Messschiene. Kein Sci-Fi-Neon, sondern warmer Graphit, einbrennlackiertes Blech, gravierte Beschriftung. Passt zu einem industriellen Geschmack und unterscheidet sich bewusst von bekannten KI-Dashboards.

**Entscheidungsweg:** Zwei Prototypen vom Home (`web/public/proto/a-schaltwarte.html`, `b-bulletin.html`). Gewählt wurde „Schaltwarte“. Danach wurde die Richtung ausdrücklich „übertrieben“ gewünscht und in zwei Wellen ausgebaut. Bulletin (hell, Riso-Druck) bleibt als verworfene Referenz.

**Prinzip:** Farbe trägt nur Bedeutung. Orange = braucht dich oder ist aktiv. Grün = bereit. Rot = Fehler. Alles andere ist Graphit und Elfenbein. Jedes starke visuelle Element trägt echte Daten, nichts ist Dekor.

**Signatur-Elemente (alle mit echten Daten)**
1. Reaktorkern: der Vault-Graph hinter der Console. Gelesene Quellen leuchten auf, Hover auf ein Quellen-Schild peilt den Knoten an.
2. Stencil-Großanzeige: riesige Zahl im Leerlauf (wartende Freigaben, sonst Notizanzahl).
3. Hazard-Freigaben: schwarz-orange laufende Streifen, Tempo steigt mit dem Alter der Freigabe.
4. Messschiene als Laufstrecke: zehn echte Lauf-Schritte, Scanner fährt zur aktiven Station.
5. Fehler-Riss: einmalige RGB-Versatz-Animation bei neuem Fehler.
6. Mechanische Zähler: Roll-Ziffern.
7. Quellen-Typenschilder: genietet, Breite gleich Relevanz der Quelle.
8. Last-Rauschen: Korn nur, während etwas läuft.

**Startbild:** die Halle (Live-Leitstand: Sessions mit Oszilloskop und Manometer, Abfahrtstafel für Subagents, Vault-Reaktor, Ticker) unter dem Meldetableau, darunter die Befehlszeile. Enter öffnet die Console mit der Frage. Radar-Sweep wurde bewusst wieder entfernt (zu viel Effekt ohne Aussage).

**Arbeitsbereiche:** Home (Console + Meldetableau), Wissen (Baum, Tabs, Lesen/Quelltext, Graph, Inspektor), Aufgaben (Kanban mit Nachweis), Agents (Organigramm, Steuerung, Freigaben), Coach (Auswertung der eigenen KI-Nutzung).

**Nicht tun:** Dauer-Animation ohne Zustand, Orange-Flut, Neonblau/Lila, Glas, runde Riesenkarten, Serifen.

**Bekannte Schwächen:** Der Reaktor ist hinter geöffneter Antwort abgedunkelt und dann kaum lesbar. Hell-Modus fehlt. Das Fahrplan-Band in der Heute-Leiste fehlt (keine Termin-Daten).

Tokens: `docs/design/DESIGN_SYSTEM.md`.
