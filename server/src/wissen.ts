// Wissen-Einstellungen (NEX-49): Ordnerfarben und gespeicherte Graph-Ansichten.
// Reine NEXUS-Einstellungen — keine Vault-Dateien: eine JSON-Datei in server/data,
// Schreiben ohne mtime-Check (nur NEXUS berührt sie), aber Windows-sicher über store.ts.
import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { readStore, writeStore } from "./store.ts";

export interface Farb { key: string; name: string; hex: string }

// Palette aus dem Nachleuchtplan (docs/design/NACHLEUCHTPLAN.md): kühle Töne auf dunklem Grund,
// kein Orange/Grün, Rot bleibt Freigabe/Fehler vorbehalten. Höchstens 8 Farben.
export const PALETTE: Farb[] = [
  { key: "blau", name: "Blau", hex: "#8FB8E8" },
  { key: "azur", name: "Azur", hex: "#6C8FE8" },
  { key: "cyan", name: "Cyan", hex: "#7FC9D8" },
  { key: "violett", name: "Violett", hex: "#A08FE8" },
  { key: "magenta", name: "Magenta", hex: "#D18FC9" },
  { key: "stahl", name: "Stahl", hex: "#A39E94" },
  { key: "sand", name: "Sand", hex: "#D8D2C4" },
  { key: "eis", name: "Eis", hex: "#E8F4FF" },
];

export interface GraphView {
  id: string; name: string; created: number;
  mode: "global" | "lokal"; q: string; tags: string[]; folders: string[]; focus: string | null;
}

interface Store { folders: Record<string, string>; views: GraphView[] }

const strList = (v: unknown, max: number, len: number): string[] | null =>
  Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && x.length > 0 && x.length <= len) ? (v as string[]) : null;

export class WissenSettings {
  private data: Store;
  constructor(private file: string) {
    const j = readStore<Store>(file) ?? { folders: {}, views: [] };
    this.data = {
      folders: j.folders && typeof j.folders === "object" ? j.folders : {},
      views: Array.isArray(j.views) ? j.views : [],
    };
  }
  private persist() { writeStore(this.file, this.data); }

  all() {
    return { folders: { ...this.data.folders }, views: [...this.data.views].sort((a, b) => b.created - a.created), palette: PALETTE };
  }

  /** Ordner einfärben (Farbschlüssel aus der Palette) oder entfärben (color null). Rückgabe: Fehlertext oder null. */
  setFolderColor(folder: string, color: string | null): string | null {
    const f = folder.trim();
    if (!f || f.length > 200) return "Ordner fehlt oder zu lang.";
    if (color === null) { delete this.data.folders[f]; this.persist(); return null; }
    if (!PALETTE.some((p) => p.key === color)) return "Unbekannte Farbe.";
    this.data.folders[f] = color;
    this.persist();
    return null;
  }

  /** Ansicht speichern (Filter: Modus, Text, Tags, Ordner, Fokus-Notiz). Rückgabe: die Ansicht oder { error }. */
  saveView(name: string, view: unknown): GraphView | { error: string } {
    const n = name.trim();
    if (!n || n.length > 60) return { error: "Name nötig (höchstens 60 Zeichen)." };
    if (this.data.views.length >= 30) return { error: "Höchstens 30 Ansichten — erst eine löschen." };
    const v = view as Partial<GraphView> | null;
    if (!v || typeof v !== "object") return { error: "Ansicht fehlt." };
    if (v.mode !== "global" && v.mode !== "lokal") return { error: "Modus muss global oder lokal sein." };
    const tags = strList(v.tags, 30, 100), folders = strList(v.folders, 30, 200);
    if (!tags || !folders) return { error: "Tags/Ordner müssen Listen kurzer Namen sein." };
    if (typeof v.q !== "string" || v.q.length > 200) return { error: "Filter zu lang (höchstens 200 Zeichen)." };
    if (v.focus !== null && (typeof v.focus !== "string" || !v.focus || v.focus.length > 300)) return { error: "Fokus-Notiz ungültig." };
    const saved: GraphView = { id: randomUUID(), name: n, created: Date.now(), mode: v.mode, q: v.q, tags, folders, focus: v.focus };
    this.data.views.push(saved);
    this.persist();
    return saved;
  }

  deleteView(id: string): boolean {
    const n = this.data.views.length;
    this.data.views = this.data.views.filter((v) => v.id !== id);
    if (this.data.views.length === n) return false;
    this.persist();
    return true;
  }
}

/** Routen (Register-Muster wie ext-agents — hält den Diff in index.ts klein). */
export function registerWissen(app: Hono, s: WissenSettings) {
  app.get("/api/wissen/settings", (c) => c.json(s.all()));
  app.put("/api/wissen/farben", async (c) => {
    const b = await c.req.json<{ folder?: unknown; color?: unknown }>().catch(() => null);
    if (!b || typeof b.folder !== "string" || (b.color !== null && typeof b.color !== "string"))
      return c.json({ error: "Ordner und Farbe nötig (Farbe auch null zum Entfärben)." }, 400);
    const err = s.setFolderColor(b.folder, b.color);
    return err ? c.json({ error: err }, 400) : c.json(s.all());
  });
  app.post("/api/wissen/ansichten", async (c) => {
    const b = await c.req.json<{ name?: unknown; view?: unknown }>().catch(() => null);
    if (!b || typeof b.name !== "string" || !b.view) return c.json({ error: "Name und Ansicht nötig." }, 400);
    const r = s.saveView(b.name, b.view);
    return "error" in r ? c.json(r, 400) : c.json(r, 201);
  });
  app.delete("/api/wissen/ansichten/:id", (c) => (s.deleteView(c.req.param("id")) ? c.json({ ok: true }) : c.json({ error: "Ansicht nicht gefunden." }, 404)));
}
