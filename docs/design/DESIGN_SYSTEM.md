# Design System (Tokens): Schaltwarte

Quelle der Wahrheit: `web/src/app/schaltwarte.css` (`:root`).

| Token | Wert | Verwendung |
|---|---|---|
| `--bg` | #1C1B19 | Grund (warmer Graphit) |
| `--panel` / `--panel2` | #262421 / #2d2a26 | Flächen, Hover |
| `--fuge` | #3A3733 | 1px-Trennlinien statt Schatten |
| `--text` / `--text2` / `--dim` | #E8E2D6 / #8F887C / #59544c | Text, Sekundärtext, Deaktiviert |
| `--signal` | #FF5A1F | **Einzige Akzentfarbe**: Freigaben, Aktives, Fokus (höchstens ca. 5 % der Fläche) |
| `--ok` / `--err` | #9DBA6A / #E23B2E | Bereit/erfolgreich, Fehler |

**Typografie** (lokal über Fontsource, kein CDN): Archivo Variable (Breite 125, Versalien) für Labels und Überschriften, IBM Plex Mono für Console, Metadaten und Zahlen, Archivo normal für Fließtext.

**Form:** Radius 0 (Ausnahme: Nieten und Lampen), Fugen statt Schatten, Rauschen nur bei Last.

**Bewegung** (immer mit `prefers-reduced-motion`-Fallback): Blinken einer neuen Meldung 2×400 ms, Scanner-Fahrt der Laufstrecke 600 ms, Roll-Zähler 260 ms mit Überschwinger, Fehler-Riss 270 ms, Peilung im Reaktor, Last-Rauschen 600 ms ein- und ausblenden.

**Komponenten:** Meldetableau (max. 5 Fenster, erstes 2fr), Messschiene als Laufstrecke (10 echte Lauf-Schritte), Quellen-Typenschilder (Breite gleich Relevanz), Stencil-Großanzeige, Hazard-Streifen bei Freigaben (Tempo steigt mit Alter), Reaktorkern (Vault-Graph im Hintergrund).

**Kontrast:** Text auf `--bg` über 4,5:1. Dunkelgraue Beschriftungen (`--dim`) nur für Deaktiviertes.

**Hell-Modus:** geplant.
