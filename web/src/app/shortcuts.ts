// Globale Tastenkürzel als Daten (rein, getestet in server/src/shortcuts.test.ts). Die Hilfe „?“ zeigt nur diese Liste:
// Ändert sich ein keydown-Handler (App.tsx, Halle.tsx, CommandLine.tsx), hier mitziehen.
export type ShortcutGroup = "Überall" | "Arbeit" | "Halle" | "Befehlszeile";
export interface Shortcut { keys: string; text: string; group: ShortcutGroup }

/** Haupt-Tabs in der Reihenfolge der Tab-Leiste; Alt+1 … Alt+6. */
export const TAB_VIEWS = ["halle", "aufgaben", "wissen", "automationen", "verlauf", "coach"] as const;
export type TabView = (typeof TAB_VIEWS)[number];
export const TAB_LABELS: Record<TabView, string> = { halle: "Halle", aufgaben: "Arbeit", wissen: "Wissen", automationen: "Automationen", verlauf: "Verlauf", coach: "Coach" };

export const GROUPS: ShortcutGroup[] = ["Überall", "Arbeit", "Halle", "Befehlszeile"];

export const SHORTCUTS: Shortcut[] = [
  { group: "Überall", keys: "Alt + 1 … 6", text: `Tab wechseln: ${TAB_VIEWS.map((v, i) => `${i + 1} ${TAB_LABELS[v]}`).join(", ")}` },
  { group: "Überall", keys: "Strg + K", text: "Befehlsliste öffnen (Befehlszeile der Halle)" },
  { group: "Überall", keys: "/", text: "Befehlszeile fokussieren (nicht in Eingabefeldern)" },
  { group: "Überall", keys: ":", text: "Befehlszeile fokussieren (nicht in Eingabefeldern)" },
  { group: "Überall", keys: "?", text: "Diese Tastenkürzel (nicht in Eingabefeldern)" },
  { group: "Überall", keys: "Esc", text: "Geöffnete Notiz, Hilfe oder Chat schließen" },
  { group: "Arbeit", keys: "J / K · ↓ / ↑", text: "Nächste / vorige Karte im Board wählen und öffnen (nicht in Eingabefeldern)" },
  { group: "Arbeit", keys: "Enter", text: "Detail der gewählten Karte fokussieren" },
  { group: "Arbeit", keys: "E", text: "„Erledigt …“ für die gewählte Aufgabe öffnen" },
  { group: "Arbeit", keys: "S", text: "Gewählte Aufgabe starten (wenn Starten erlaubt ist)" },
  { group: "Arbeit", keys: "f", text: "Im Tab Arbeit: Aufgabensuche fokussieren" },
  { group: "Halle", keys: "Esc", text: "Zuerst Offenes schließen, sonst Fokus quittieren; in Eingabefeldern: Feld verlassen" },
  { group: "Halle", keys: "F", text: "Vollbild der Halle umschalten" },
  { group: "Halle", keys: "Tab", text: "Ohne Fokus: zum wichtigsten Kandidaten springen (Shift + Tab rückwärts)" },
  { group: "Befehlszeile", keys: "Enter", text: "Befehl ausführen oder Vorschlag übernehmen" },
  { group: "Befehlszeile", keys: "Strg + Enter", text: "Wartende Bestätigung genehmigen" },
  { group: "Befehlszeile", keys: "Esc", text: "Bestätigung verwerfen, dann Liste, dann Vermerk schließen" },
  { group: "Befehlszeile", keys: "↑ / ↓", text: "In der Liste wählen, sonst Verlauf durchblättern" },
  { group: "Befehlszeile", keys: "Tab", text: "Vorschlag oder Geistertext übernehmen" },
];

type KeyLike = { key: string; code?: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };

/** Alt+Ziffer 1 … 6 → Tab. Nutzt `code`, weil Alt+Ziffer je nach Layout andere `key`-Zeichen liefert; AltGr (Strg+Alt) bleibt frei. */
export function viewForAltDigit(e: KeyLike): TabView | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code ?? "") ?? /^([1-9])$/.exec(e.key);
  return m ? TAB_VIEWS[Number(m[1]) - 1] ?? null : null;
}

/** „?“ (Shift + ß bzw. Shift + / je nach Layout) ohne Strg/Alt/Meta. */
export const isHelpKey = (e: Pick<KeyLike, "key" | "altKey" | "ctrlKey" | "metaKey">) => e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey;
