// Audit-Log (append-only): jede schreibende/nach außen wirkende Aktion hängt eine JSONL-Zeile an.
// Nie überschreiben, nie löschen (fs.appendFileSync öffnet die Datei nur im Anfüge-Modus).
// Eintrag: Zeit, was, womit (Datei/Issue/Aufgabe/Schritt), Freigabe ja/nein (falls im Spiel).
import fs from "node:fs";
import path from "node:path";

/** Kategorien der schreibenden/nach außen wirkenden Aktionen. */
export type AuditKind = "aufgabe" | "verteilung" | "freigabe" | "automation" | "vault" | "agent" | "lauf" | "sitzung";
export const AUDIT_KINDS: AuditKind[] = ["aufgabe", "verteilung", "freigabe", "automation", "vault", "agent", "lauf", "sitzung"];

export interface AuditEntry {
  t: number; // Zeit (ms epoch)
  kind: AuditKind;
  what: string; // was geschah (Mensch-lesbar)
  target?: string; // womit: Datei/Issue/Aufgabe/Schritt
  approved?: boolean; // Freigabe ja/nein — nur wo eine Freigabe im Spiel ist (sonst fehlt das Feld)
  detail?: string; // kurze Ergänzung (Agent, Fehler, Status)
}

export interface AuditInput {
  kind: AuditKind;
  what: string;
  target?: string;
  approved?: boolean;
  detail?: string;
}

/** Felder in Einträgen kurz halten: das Log ist ein Nachweis, kein Datenspeicher. */
const cap = (s: string, n = 200) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export class Audit {
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  /** Hängt genau eine Zeile an. Fügt nur hinzu — bestehende Bytes bleiben unberührt. */
  append(e: AuditInput): AuditEntry {
    const rec: AuditEntry = { t: Date.now(), kind: e.kind, what: cap(e.what), ...(e.target ? { target: cap(e.target, 300) } : {}), ...(e.approved === true || e.approved === false ? { approved: e.approved } : {}), ...(e.detail ? { detail: cap(e.detail) } : {}) };
    fs.appendFileSync(this.file, `${JSON.stringify(rec)}\n`, "utf8");
    return rec;
  }

  /** Die letzten n Einträge, neueste zuerst. Kaputte Zeilen (z. B. abgewürgter Schreibvorgang) werden übersprungen. */
  list(n = 100): AuditEntry[] {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, "utf8");
    } catch {
      return []; // noch kein Eintrag
    }
    const out: AuditEntry[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const e = JSON.parse(line) as AuditEntry;
        if (typeof e.t === "number" && typeof e.kind === "string" && typeof e.what === "string") out.push(e);
      } catch { /* unvollständige Zeile: weiter */ }
    }
    return out.slice(-Math.max(1, n)).reverse();
  }
}
