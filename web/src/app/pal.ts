import { useSyncExternalStore } from "react";

export type Pal = "blau" | "stahl" | "hell";
const KEY = "nx-pal";
const EVT = "nx-pal";

/** Aktuelle Palette (data-pal am <html>, Default Blaupause). */
export const getPal = (): Pal => {
  const p = document.documentElement.dataset.pal;
  return p === "stahl" || p === "hell" ? p : "blau";
};

export function setPal(p: Pal) {
  document.documentElement.dataset.pal = p;
  try { localStorage.setItem(KEY, p); } catch { /* ohne Speicher bleibt die Wahl nur für diese Sitzung */ }
  dispatchEvent(new Event(EVT));
}

const sub = (cb: () => void) => { addEventListener(EVT, cb); return () => removeEventListener(EVT, cb); };
export const usePal = (): Pal => useSyncExternalStore(sub, getPal);

/** Canvas/WebGL kennt keine CSS-Variablen: Farben der aktiven Palette als Hex (gleiche Werte wie in nachleuchtplan.css). */
const P = {
  blau: { bg: "#0B1320", f1: "#111C2E", f2: "#172640", l0: "#25344D", l1: "#3F5878", l2: "#8EA9C9", tx: "#DDE6F2", tx2: "#9AAAC0", lit: "#E8F4FF", nl: "#4B6286", sig: "#8FB8E8", red: "#F05A4F" },
  stahl: { bg: "#131518", f1: "#1B1E23", f2: "#22252B", l0: "#31353C", l1: "#565C66", l2: "#9BA5B0", tx: "#E4E7EB", tx2: "#A4ACB5", lit: "#F2F5F8", nl: "#5C626B", sig: "#A2B8CB", red: "#F05A4F" },
  hell: { bg: "#E8E6E1", f1: "#F7F6F2", f2: "#EAE8E2", l0: "#D2CFC7", l1: "#9E9A91", l2: "#6E6A62", tx: "#1E2731", tx2: "#4C5560", lit: "#223140", nl: "#8B8880", sig: "#34557B", red: "#A93226" },
} as const;
export const colors = () => P[getPal()];
