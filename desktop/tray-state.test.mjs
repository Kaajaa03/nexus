// NEX-35: Tray-Zustandsableitung aus /api/runs-Statusen.
import test from "node:test";
import assert from "node:assert/strict";
import { trayStateFromRuns, TRAY_STATES } from "./tray-state.mjs";

test("leere Laufliste → ruht", () => {
  assert.equal(trayStateFromRuns([]), "ruht");
});

test("laufender Lauf → arbeitet", () => {
  assert.equal(trayStateFromRuns(["finished", "running"]), "arbeitet");
});

test("wartende Freigabe hat Vorrang vor arbeitet", () => {
  assert.equal(trayStateFromRuns(["running", "waiting_approval"]), "freigabe");
});

test("fehlgeschlagener Lauf fragt um Aufmerksamkeit → freigabe", () => {
  assert.equal(trayStateFromRuns(["failed"]), "freigabe");
});

test("beendete Läufe → ruht", () => {
  assert.equal(trayStateFromRuns(["finished", "cancelled"]), "ruht");
});

test("alle Zustände haben Tooltip und Glyph", () => {
  for (const [k, meta] of Object.entries(TRAY_STATES)) {
    assert.ok(meta.title.length > 0, k);
    assert.ok(meta.glyph.length > 0, k);
  }
});
