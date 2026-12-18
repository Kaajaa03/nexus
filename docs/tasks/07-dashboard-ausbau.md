# Karte 07: Halle-Ausbau („Dashboard“-Features)

**Ausgangslage:** Die Halle (Live-Leitstand) ist fertig und getestet. Der Nutzer wünscht „neue Features für das Dashboard“. Alle Erweiterungen müssen echte Daten aus `/api/live` zeigen (keine Fake-Werte, keine Karten-Wüste — siehe Anti-Ziele im Design).

**Ziel:** Vier kleine, ehrliche Erweiterungen der Halle, alle aus den vorhandenen Transkript-Daten:

1. **Lageband: Token-Summe** — das Lageband (`.ag-bar`) zeigt zusätzlich die Summe der Output-Tokens aller Sessions (15-min-Fenster) mit `short()`.
2. **Session-Filter** — Eingabefeld über der Stationsliste; filtert die Session-Karten live nach Text (Projekt, Titel, Werkzeug-Ziele, Subagent-Typen). Kein Treffer → ehrlicher Leerzustand „Kein Treffer für ‚…‘.“
3. **Abfahrtstafel-Filterchips** — Chips `Alle · Unterwegs · Angekommen` filtern die Subagent-Liste nach Status; Chips nur sichtbar, wenn Subagents vorhanden sind.
4. **Tab-Pause** — das 2-s-Polling pausiert, wenn der Tab verborgen ist (`document.visibilityState`), und lädt sofort beim Zurückkehren. Spart CPU/IO im Hintergrund.

**Dateien:**
- `web/src/app/Halle.tsx` — Token-Summe, Filter-State `qf`, Chips-State, Visibility-Effekt.
- `web/src/app/schaltwarte.css` — `.ha-filter`, `.ha-chips` (neue Klassennamen vorher per `git grep` prüfen).
- `qa/home.mjs` — Subagent-Fixture (`tdir/e2e/subagents/a.jsonl` + `a.meta.json`) und neue Prüfungen.

**Funktionssignaturen:** keine Server-Änderungen (`server/src/live.ts` bleibt unberührt). Frontend-lokal: `const [qf, setQf] = useState("")`, `const [chip, setChip] = useState<"alle"|"unterwegs"|"angekommen">("alle")`.

**Testfälle (qa/home.mjs, Halle-Abschnitt):**
- Abfahrtstafel zeigt den Fixture-Subagenten (Typ `Explore`) als `UNTERWEGS`.
- Chip „Unterwegs“ aktiv → Subagent sichtbar; Chip „Angekommen“ → Liste leer (Leerzustand).
- Session-Filter mit „kurze notiz“ → 1 Karte; mit „xyz-nichts“ → Leerzustand.
- Token-Summe im Lageband größer 0.
- Bestehende 114 Prüfungen bleiben grün.

**Abnahme:** `npm test`, `npm run check`, `node qa/home.mjs` grün; Screenshot der Halle zeigt die neuen Elemente; Roadmap-Zeile aktualisiert.

**Ergebnis (2026-11-27):** Alle vier Features in `Halle.tsx` umgesetzt (Token-Summe, Session-Filter `qf`, Chips, Tab-Pause), CSS ergänzt, Fixture + Prüfungen in `qa/home.mjs` (Zeilen ~216–241). `tsc --noEmit` grün (WSL). E2E-Abnahme läuft nur auf Windows — dort offen. Roadmap-Zeile aktualisiert.
