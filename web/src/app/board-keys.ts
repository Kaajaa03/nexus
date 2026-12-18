// Tastatur im Board „Arbeit“ (rein, getestet in server/src/board-keys.test.ts). Tasks.tsx führt die Aktion aus.
export type BoardAction = "next" | "prev" | "detail" | "done" | "start" | "search";
type KeyLike = { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; isComposing?: boolean };
export interface BoardCtx {
  /** Fokus in Eingabefeld, Select, Textarea oder contenteditable. */
  typing: boolean;
  /** Dialog/Overlay offen (Hilfe, Notiz, Skill-Katalog …). */
  dialog: boolean;
  /** Fokus auf Button/Link: Enter/Leertaste gehören dann dem Element. */
  onButton?: boolean;
}

export const TYPING_SELECTOR = "input, textarea, select, [contenteditable=true], [contenteditable=\"\"]";

/** Taste → Aktion; null, wenn sie nicht dem Board gehört. */
export function boardAction(e: KeyLike, ctx: BoardCtx): BoardAction | null {
  if (ctx.typing || ctx.dialog || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case "j": case "ArrowDown": return e.shiftKey && e.key === "j" ? null : "next";
    case "k": case "ArrowUp": return e.shiftKey && e.key === "k" ? null : "prev";
    case "Enter": return ctx.onButton ? null : "detail";
    case "e": return "done";
    case "s": return "start";
    case "f": return "search";
    default: return null;
  }
}

/** Nächste/vorige Karte in Lesereihenfolge (Spalte für Spalte). Ohne Auswahl: erste bzw. letzte; an den Enden bleibt sie stehen. */
export function stepCard(keys: string[], cur: string | null, dir: 1 | -1): string | null {
  if (!keys.length) return null;
  const i = cur === null ? -1 : keys.indexOf(cur);
  if (i < 0) return dir === 1 ? keys[0] : keys[keys.length - 1];
  return keys[Math.max(0, Math.min(keys.length - 1, i + dir))];
}
