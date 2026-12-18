// Tray-Zustand für die Electron-Hülle (NEX-35): reine Ableitung aus /api-Abfragen,
// damit sie in Node getestet werden kann (keine Electron-Imports).

export const TRAY_STATES = {
  freigabe: { title: "NEXUS · wartet auf Freigabe", glyph: "▣" },
  arbeitet: { title: "NEXUS · arbeitet", glyph: "◍" },
  ruht: { title: "NEXUS · ruht", glyph: "◇" },
  offline: { title: "NEXUS · Server nicht erreichbar", glyph: "!" },
};

const PENDING = new Set(["queued", "waiting_approval", "failed", "rejected"]);

/** @param {string[]} runsStatuses Statuswerte aus GET /api/runs */
export function trayStateFromRuns(runsStatuses) {
  if (runsStatuses.some((s) => PENDING.has(s))) return "freigabe";
  if (runsStatuses.some((s) => s === "running" || s === "starting")) return "arbeitet";
  return "ruht";
}
