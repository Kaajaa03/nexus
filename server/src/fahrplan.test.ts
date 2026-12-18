// NEX-53: Fahrplan-Band in der Heute-Leiste — reine Logik aus web/src/app/fahrplan.ts.
import { describe, expect, it } from "vitest";
import { buildFahrplan, dayStart, fahrplanStatus, fpTime, STATUS_LABEL, type AutoLiteFp, type AutoRunLiteFp, type RunRowLite } from "../../web/src/app/fahrplan.ts";

// Fixpunkt: 2026-11-30, 12:00 lokal
const NOW = new Date(2026, 10, 30, 12, 0, 0).getTime();
const heute = (h: number, m: number) => new Date(2026, 10, 30, h, m, 0).getTime();
const gestern = (h: number) => new Date(2026, 10, 29, h, 0, 0).getTime();

describe("dayStart / fpTime", () => {
  it("Tagesgrenze ist 00:00 lokal", () => {
    expect(dayStart(NOW)).toBe(heute(0, 0));
  });
  it("Uhrzeit zweistellig HH:MM", () => {
    expect(fpTime(heute(7, 5))).toBe("07:05");
    expect(fpTime(heute(17, 45))).toBe("17:45");
  });
});

describe("fahrplanStatus", () => {
  it("abbilden: running/waiting → läuft, done → fertig, failed → fehler, rejected/cancelled → verworfen", () => {
    expect(fahrplanStatus("running")).toBe("laeuft");
    expect(fahrplanStatus("waiting")).toBe("laeuft");
    expect(fahrplanStatus("done")).toBe("fertig");
    expect(fahrplanStatus("failed")).toBe("fehler");
    expect(fahrplanStatus("rejected")).toBe("verworfen");
    expect(fahrplanStatus("cancelled")).toBe("verworfen");
  });
  it("unbekannter Status → kein Eintrag", () => {
    expect(fahrplanStatus("quatsch")).toBe(null);
  });
});

describe("buildFahrplan", () => {
  it("leere Daten → ehrlich leer (kein Fake-Eintrag)", () => {
    expect(buildFahrplan(null, null, null, NOW)).toEqual([]);
    expect(buildFahrplan([], [], [], NOW)).toEqual([]);
  });

  it("Läufe von heute erscheinen mit echter Uhrzeit und Status; alte nicht", () => {
    const runs: RunRowLite[] = [
      { id: "1", request: "Frage ans Vault", status: "done", created: heute(8, 10), executor: "vault-research" },
      { id: "2", request: "Alte Frage", status: "done", created: gestern(9), executor: "vault-research" },
      { id: "3", request: "Läuft noch", status: "running", created: heute(11, 55), executor: "claude-cli" },
    ];
    const fp = buildFahrplan(null, null, runs, NOW);
    expect(fp.map((e) => [e.time, e.status, e.art])).toEqual([["08:10", "fertig", "lauf"], ["11:55", "laeuft", "lauf"]]);
    expect(fp[0].note).toBe("vault-research");
  });

  it("Automations-Läufe von heute mit Namen und Status; danach gilt die Automation als heute gelaufen", () => {
    const autoRuns: AutoRunLiteFp[] = [
      { id: "ar1", automationId: "a1", name: "Morgenbriefing", status: "done", started: heute(6, 30) },
      { id: "ar2", automationId: "a2", name: "Nachtlauf", status: "failed", started: gestern(23), executor: undefined } as unknown as AutoRunLiteFp,
    ];
    const autos: AutoLiteFp[] = [
      { id: "a1", name: "Morgenbriefing", enabled: true, trigger: { type: "daily", at: "06:30" } },
      { id: "a2", name: "Nachtlauf", enabled: true, trigger: { type: "daily", at: "23:00" } },
      { id: "a3", name: "Stundentakt", enabled: true, trigger: { type: "interval", everyMinutes: 60 } },
      { id: "a4", name: "Aus", enabled: false, trigger: { type: "daily", at: "09:00" } },
      { id: "a5", name: "Manuell", enabled: true, trigger: { type: "manual" } },
    ];
    const fp = buildFahrplan(autos, autoRuns, null, NOW);
    // a1 lief heute (06:30 fertig), a2 nur gestern → geplant 23:00; a3 Intervall ohne Uhrzeit; a4 aus; a5 ohne Zeitplan
    expect(fp.map((e) => [e.time, e.status, e.name, e.note ?? ""])).toEqual([
      ["06:30", "fertig", "Morgenbriefing", ""],
      ["23:00", "geplant", "Nachtlauf", "täglich"],
      ["", "geplant", "Stundentakt", "alle 60 min"],
    ]);
    expect(fp.every((e) => e.art === "automation")).toBe(true);
  });

  it("gemischt: Tafel sortiert nach Zeit, Einträge ohne Zeit ans Ende; Läufe und Automationen zusammen", () => {
    const autos: AutoLiteFp[] = [{ id: "a1", name: "Täglich um 14 Uhr", enabled: true, trigger: { type: "daily", at: "14:00" } }];
    const autoRuns: AutoRunLiteFp[] = [{ automationId: "a1", name: "Täglich um 14 Uhr", status: "waiting", started: heute(9, 0) }];
    const runs: RunRowLite[] = [{ id: "r1", request: "Recherche", status: "done", created: heute(7, 15), executor: "vault-research" }];
    const fp = buildFahrplan(autos, autoRuns, runs, NOW);
    expect(fp.map((e) => [e.time, e.status])).toEqual([["07:15", "fertig"], ["09:00", "laeuft"]]);
  });

  it("geplante Uhrzeit vor dem Jetzt bleibt GEPLANT; Verwerfen/Abbrechen wird ehrlich benannt", () => {
    const autoRuns: AutoRunLiteFp[] = [{ automationId: "a1", name: "X", status: "rejected", started: heute(5, 0) }];
    const autos: AutoLiteFp[] = [{ id: "a1", name: "X", enabled: true, trigger: { type: "daily", at: "05:00" } }];
    const runs: RunRowLite[] = [{ id: "r9", request: "Y", status: "cancelled", created: heute(6, 0), executor: "claude-cli" }];
    const fp = buildFahrplan(autos, autoRuns, runs, NOW);
    expect(fp.map((e) => e.status)).toEqual(["verworfen", "verworfen"]);
  });

  it("höchstens max Einträge", () => {
    const runs: RunRowLite[] = Array.from({ length: 40 }, (_, i) => ({ id: String(i), request: `F ${i}`, status: "done", created: heute(1, i), executor: "vault-research" }));
    expect(buildFahrplan(null, null, runs, NOW)).toHaveLength(30);
  });

  it("Beschriftungen zum Statusvokabular", () => {
    expect(Object.values(STATUS_LABEL)).toEqual(["GEPLANT", "LÄUFT", "FERTIG", "FEHLER", "VERWORFEN"]);
  });
});
