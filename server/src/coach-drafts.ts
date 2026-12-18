// Coach Stufe 2 und 3: Entwürfe aus Coach-Tipps ablegen.
// Stufe 2: Der Entwurf wird nur nach Freigabe geschrieben (Freigeben/Ablehnen in der Coach-Ansicht).
// Stufe 3: Nur wenn der Nutzer es in der Config eingeschaltet hat (coachAutoDraft), wird ein
//          risikoloser Entwurf (Neuanlage, überschreibt nie) sofort angelegt.
// Regeln wie überall: Nur .md, nur innerhalb von skillsDir, Überschreiben nur mit mtime-Check und Backup.
// Der Coach liest Transkripte und schreibt ausschließlich Entwürfe über diese Klasse.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export interface CoachDraft {
  id: string; createdAt: number;
  tipId: string; tipTitle: string;
  name: string; relPath: string; absPath: string;
  content: string;
  status: "wartet" | "abgelegt" | "abgelehnt" | "konflikt";
  auto: boolean;
  /** mtime der Zieldatei zum Zeitpunkt der Entwurfsanlage (nur wenn sie damals schon existierte). */
  expectedMtime?: number;
  decidedAt?: number;
  result?: string;
}

export interface DraftTip { id: string; title: string; draft?: string }

const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Skill-Name aus dem Frontmatter des Entwurfs (Feld `name:`), sonst aus der Tipp-Überschrift. */
export function skillName(draft: string, tipTitle: string): string {
  const m = /^---\n([\s\S]*?)\n---/.exec(draft);
  const fm = m?.[1] ? m[1].match(/^name:\s*(.+)$/m)?.[1] ?? "" : "";
  const raw = fm || tipTitle;
  const slug = raw.toLowerCase().replace(/[äöüß]/g, (c) => ({ "ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss" })[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return NAME.test(slug) ? slug : "coach-entwurf";
}

/** true, wenn target innerhalb von base liegt (kein Escapen aus dem skillsDir). */
export function insideDir(base: string, target: string): boolean {
  const rel = path.relative(base, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export class CoachDrafts {
  private file: string;
  private backupDir: string;
  private items: CoachDraft[] = [];
  private loaded = false;

  constructor(deps: { dataFile: string; backupDir: string }) {
    this.file = deps.dataFile;
    this.backupDir = deps.backupDir;
  }

  private load() {
    if (this.loaded) return;
    this.loaded = true;
    try { const j = JSON.parse(fs.readFileSync(this.file, "utf8")) as { items?: CoachDraft[] }; if (Array.isArray(j.items)) this.items = j.items; } catch { /* noch keine Entwürfe */ }
  }

  private persist() {
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify({ items: this.items }, null, 2)); } catch { /* Speichern ist best effort */ }
  }

  list(): CoachDraft[] {
    this.load();
    return [...this.items].sort((a, b) => b.createdAt - a.createdAt);
  }

  private atomicWrite(abs: string, content: string) {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = abs + ".nexus-tmp";
    fs.writeFileSync(tmp, content, "utf8");
    fs.renameSync(tmp, abs);
  }

  /** Entwurf aus einem Coach-Tipp anlegen. auto=true legt ihn nur sofort an, wenn die Zieldatei noch nicht existiert. */
  create(tip: DraftTip, skillsDir: string, auto: boolean): CoachDraft | { error: string } {
    this.load();
    const content = tip.draft ?? "";
    if (!content.trim()) return { error: "Dieser Tipp hat keinen Entwurf." };
    const name = skillName(content, tip.title);
    const relPath = path.join(name, "SKILL.md");
    const absPath = path.join(skillsDir, relPath);
    if (!insideDir(skillsDir, absPath)) return { error: "Ziel liegt nicht im skillsDir." };
    if (!absPath.endsWith(".md")) return { error: "Nur .md wird geschrieben." };

    let expectedMtime: number | undefined;
    try { expectedMtime = fs.statSync(absPath).mtimeMs; } catch { /* Ziel existiert noch nicht */ }

    const d: CoachDraft = {
      id: randomUUID(), createdAt: Date.now(),
      tipId: tip.id, tipTitle: tip.title,
      name, relPath, absPath, content,
      status: "wartet", auto,
      ...(expectedMtime !== undefined ? { expectedMtime } : {}),
    };
    if (auto && expectedMtime === undefined) {
      // Stufe 3: harmlose Neuanlage, rückgängig durch Löschen der Datei. Bestehende Dateien werden nie automatisch überschrieben.
      try { this.atomicWrite(absPath, content); d.status = "abgelegt"; d.decidedAt = Date.now(); d.result = `Automatisch angelegt: ${absPath}`; }
      catch (e) { d.result = `Automatisches Anlegen fehlgeschlagen: ${(e as Error).message}`; }
    } else if (auto && expectedMtime !== undefined) {
      d.result = "Zieldatei existiert schon — Ablegen braucht deine Freigabe.";
    }
    this.items.push(d);
    this.persist();
    return d;
  }

  /** Freigabe (true) oder Ablehnung (false) eines wartenden Entwurfs. null, wenn es den Entwurf so nicht gibt. */
  decide(id: string, approve: boolean): CoachDraft | null {
    this.load();
    const d = this.items.find((x) => x.id === id && x.status === "wartet");
    if (!d) return null;
    d.decidedAt = Date.now();
    if (!approve) {
      d.status = "abgelehnt";
      this.persist();
      return d;
    }
    let st: fs.Stats | null = null;
    try { st = fs.statSync(d.absPath); } catch { /* Ziel existiert noch nicht */ }
    if (st && st.isFile() && (d.expectedMtime === undefined || Math.abs(st.mtimeMs - d.expectedMtime) > 1)) {
      // Die Zieldatei ist seit der Entwurfsanlage neu oder geändert worden — nicht blind überschreiben.
      d.status = "konflikt";
      d.result = "Zieldatei hat sich seit der Entwurfsanlage geändert. Entwurf verwerfen und neu anlegen.";
      this.persist();
      return d;
    }
    try {
      let backup = "";
      if (st) {
        fs.mkdirSync(this.backupDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        backup = path.join(this.backupDir, `${stamp}__${d.relPath.replace(/[\\/]/g, "__")}`);
        fs.copyFileSync(d.absPath, backup);
        this.atomicWrite(d.absPath, d.content);
      } else {
        this.atomicWrite(d.absPath, d.content);
      }
      d.status = "abgelegt";
      d.result = st ? `Überschrieben mit Backup: ${backup}` : `Angelegt: ${d.absPath}`;
    } catch (e) {
      d.status = "wartet";
      d.result = `Schreiben fehlgeschlagen: ${(e as Error).message}`;
    }
    this.persist();
    return d;
  }
}
