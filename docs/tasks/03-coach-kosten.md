# Karte 03: Coach zeigt Kosten

> **STATUS: ERLEDIGT (gebaut).** Nicht noch einmal bauen. Die Preise stehen **nicht** im Code, sondern in `nexus.config.json` unter `prices` (Schlüssel `sonnet`, `opus`, `haiku`, je `inPerM`, `outPerM`, `cacheReadPerM`, `cacheWritePerM`). Umsetzung: `server/src/pricing.ts`. Der Text unten beschreibt die ursprüngliche Planung.

**Ziel:** Der Coach zeigt je Modell und insgesamt geschätzte Kosten der letzten 30 Tage, damit „Opus nur gezielt“ mit Zahlen belegt ist. Auf dem Arbeits-PC mit API-Abrechnung wichtig, mit Abo nur als Vergleichswert („wäre API gewesen“).

**Wichtig:** Preise **nicht raten**. Die Preistabelle liegt in einer Datei, die du aus der offiziellen Preisliste von Anthropic selbst ausfüllst (Preis je Million Tokens). Fehlt ein Modell, zeigt NEXUS „Preis fehlt“ statt einer Zahl.

## Schritt 1: Datei `server/src/pricing.ts` (neu) mit `pricing.test.ts`
```ts
export interface Price { inPerM: number; outPerM: number; cacheReadPerM: number; cacheWritePerM: number }
export const PRICES: Record<string, Price> = {}   // Schlüssel: Modellfamilie klein: "opus", "sonnet", "haiku"; Werte vom Nutzer eintragen
export function costOf(family: string, u: { in: number; out: number; cacheRead: number; cacheCreate: number }, prices = PRICES): number | null
```
`costOf` liefert `null`, wenn die Familie nicht in `prices` steht, sonst Dollar = Summe aus Tokens/1e6 × Preis. Tests zuerst: bekannte Familie mit eigener Testtabelle → exakte Zahl; unbekannte Familie → `null`; Null-Tokens → 0.

## Schritt 2: `server/src/coach.ts`
Im Bericht `buildReport` je Modellfamilie die Summen `in`, `out`, `cacheRead`, `cacheCreate` mitführen (die Rohwerte stehen schon in `FileSummary.models`). Neues Feld `byModel[].costUsd: number | null` und `totals.costUsd: number | null` (nur Summe der bekannten). `CACHE_VERSION` **nicht** nötig (Cache enthält Rohwerte), nur wenn du `summarizeLines` änderst. Test in `coach.test.ts`: mit Testpreisen stimmt die Summe.

## Schritt 3: Oberfläche (`web/src/app/Coach.tsx`)
Kennzahl „Kosten (Schätzung)“ in der oberen Leiste, in der Modellliste je Zeile der Betrag oder „Preis fehlt“. Hinweis darunter: „Schätzung aus Token-Zahlen, keine Abrechnung.“

## Abnahme
Tests grün, `npm run check`, `node qa/home.mjs` (der Coach-Test prüft weiter 1 Session, 2 Prompts, Opus-Tipp). Von Hand: Preise eintragen, Zahl plausibel gegen die eigene Abrechnung.
