# Mitmachen

Danke, dass du NEXUS besser machen willst.

## Setup

```bash
git clone https://github.com/Kaajaa03/nexus.git
cd nexus
npm run setup
npm run dev
```

Node ≥ 24 ist Pflicht.

## Bevor du einen Pull Request öffnest

```bash
npm test          # vitest und node:test
npm run check     # tsc und Build
node qa/home.mjs  # Playwright-E2E mit eigenem Stack (braucht installiertes Microsoft Edge)
```

Alle drei müssen grün sein.

## Regeln

- **Lokal zuerst.** Nichts lauscht außerhalb von `127.0.0.1`, keine Telemetrie, keine Cloud-Pflicht.
- **Freigabe vor Wirkung.** Alles, was schreibt oder nach außen wirkt, braucht einen sichtbaren Freigabe-Schritt.
- **Ehrlich statt simuliert.** Was nicht angebunden ist, steht als „nicht angebunden“ da.
- **Konfiguration** nur über `server/src/config.ts`. Kein direktes `process.env`, keine festen Pfade.
- **Design** folgt [`docs/design/NACHLEUCHTPLAN.md`](docs/design/NACHLEUCHTPLAN.md): Farbe trägt Bedeutung, Mindestschrift 12 px, kein Überlauf bei 1366 × 768.
- **Tests** für jede Logik-Änderung; UI-Änderungen bekommen einen Check in `qa/home.mjs`.
- **Kleine Pull Requests** mit einem Thema sind schneller gemergt.

## Commits

Kurze Betreffzeile im Imperativ, gern mit Präfix: `feat:`, `fix:`, `docs:`, `test:`, `refactor:`.

## Sprache

Oberfläche und Doku sind deutsch, englische Fachbegriffe bleiben englisch.
