/** Skill-Katalog (nur lesen): scannt skillsDir (+ skillDirs) nach <ordner>/SKILL.md und ordnet Aufgaben lokal per Stichwort einen Skill zu. */
import type { Hono } from "hono";
import fs from "node:fs";
import path from "node:path";

export interface SkillInfo { name: string; description: string; dir: string; usedCount30d: number }
export interface SkillMatch { name: string; score: number; why: string }

export const SKILL_NAME_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const DESC_MAX = 400;

/** Frontmatter name/description ohne YAML-Dependency: einzeilig, "|"/">"-Blöcke, optional in Anführungszeichen. */
export function parseSkillFile(text: string): { name?: string; description?: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const lines = m[1].split(/\r?\n/);
  const out: Record<string, string> = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = /^(name|description):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^[|>][+-]?$/.test(v)) {
      const parts: string[] = [];
      while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) parts.push(lines[++i].trim());
      v = parts.filter(Boolean).join(" ");
    } else if (!v) {
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      v = parts.join(" ");
    } else if (/^(".*"|'.*')$/.test(v)) v = v.slice(1, -1);
    out[kv[1]] = v.replace(/\s+/g, " ").trim();
  }
  return out;
}

/** Liest <ordner>/SKILL.md aus den Ordnern; erster Treffer je Name gewinnt (skillsDir zuerst). Fehlende Ordner/Dateien werden übergangen. */
export function scanSkills(dirs: string[], used: Record<string, number> = {}): SkillInfo[] {
  const seen = new Set<string>();
  const list: SkillInfo[] = [];
  for (const base of dirs) {
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() && !e.isSymbolicLink()) continue;
      let text: string;
      try { text = fs.readFileSync(path.join(base, e.name, "SKILL.md"), "utf8").slice(0, 20000); } catch { continue; }
      const fm = parseSkillFile(text);
      const name = (fm.name || e.name).trim();
      if (!SKILL_NAME_RE.test(name) || seen.has(name)) continue;
      seen.add(name);
      list.push({ name, description: (fm.description ?? "").slice(0, DESC_MAX), dir: e.name, usedCount30d: used[name] ?? used[e.name] ?? 0 });
    }
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export class SkillCatalog {
  private cache: { at: number; v: SkillInfo[] } | null = null;
  constructor(private dirs: () => string[], private used: () => Record<string, number> = () => ({})) {}
  list(): SkillInfo[] {
    if (this.cache && Date.now() - this.cache.at < 60000) return this.cache.v;
    const v = scanSkills(this.dirs(), this.used());
    this.cache = { at: Date.now(), v };
    return v;
  }
}

const STOP = new Set(("aber alle als also auch auf aus bei bin bis das dass dem den der des die dies diese dir doch ein eine einen einer eines für hat hier ich ihr ist jetzt kann kein mal mehr mit nach nicht noch nur oder sich sie sind soll über und uns von vor war was wenn wie wir wird zum zur " +
  "about after all also and any are been but can for from has have into its just not now only our out per should that the their then there these this those use used using via was were what when which will with you your " +
  "aufgabe task bitte neue neu machen mach erstelle erstellen lege prüfe prüfen datei dateien skill skills nutze nutzen").split(" "));

const stem = (w: string): string => (w.length > 5 ? w.replace(/(ungen|ung|en|et|er|es|e|s|n|ing|ed)$/, "") : w);

/** Kleinbuchstaben, an Nicht-Buchstaben getrennt, ohne Stoppwörter und Kurzwörter, leicht gestemmt. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    out.push(stem(raw));
  }
  return out;
}

/** Name-Treffer (3 je Wort, 6 für den ganzen Namen im Text) wiegen schwer; Beschreibungs-Treffer 1 je Wort (max. 5). Schwelle: Name-Treffer + mind. 1 weiterer Punkt, oder allein mind. 3 Beschreibungs-Wörter; sonst null. */
export function matchSkill(title: string, description: string, skills: Pick<SkillInfo, "name" | "description">[]): SkillMatch | null {
  const text = `${title} ${description ?? ""}`;
  const q = new Set(tokenize(text));
  if (!q.size) return null;
  const flat = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
  let best: SkillMatch | null = null;
  for (const s of skills) {
    const nameWords = s.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const nameToks = [...new Set(tokenize(s.name.replace(/[-_:.]+/g, " ")))];
    const nameHits = nameToks.filter((t) => q.has(t));
    const phrase = nameWords.length > 0 && ` ${flat} `.includes(` ${nameWords.join(" ")} `);
    const descHits = [...new Set(tokenize(s.description))].filter((t) => q.has(t) && !nameToks.includes(t));
    const nameScore = phrase ? Math.max(6, nameHits.length * 3) : nameHits.length * 3;
    const descScore = Math.min(5, descHits.length);
    const score = nameScore + descScore;
    if (nameScore ? score < 4 : descHits.length < 3) continue;
    if (!best || score > best.score) {
      const why = [
        ...(nameScore ? [`Name: ${phrase ? s.name : nameHits.join(", ")}`] : []),
        ...(descHits.length ? [`Beschreibung: ${descHits.slice(0, 5).join(", ")}`] : []),
      ].join(" · ");
      best = { name: s.name, score, why };
    }
  }
  return best;
}

/** Zeile, die dem Auftrag vorangestellt wird; leer ohne gültigen Skill. */
export const skillPromptLine = (skill?: string | null): string =>
  skill && SKILL_NAME_RE.test(skill) ? `Nutze dafür den Skill „${skill}“ (Skill-Tool).` : "";

/** GET /api/skills (Katalog) und GET /api/skills/match?title=&description= (gleiche Logik wie beim Anlegen einer Aufgabe). */
export function registerSkills(app: Hono, catalog: SkillCatalog): void {
  app.get("/api/skills", (c) => c.json(catalog.list()));
  app.get("/api/skills/match", (c) => c.json(matchSkill((c.req.query("title") ?? "").slice(0, 300), (c.req.query("description") ?? "").slice(0, 2000), catalog.list())));
}

/** Skill für eine neue Aufgabe: explizit übergeben (string, "" = keiner) oder automatisch aus Titel/Beschreibung. null = Name ungültig. */
export function pickTaskSkill(given: unknown, title: string, description: string, skills: SkillInfo[]): { name: string; why: string } | null | undefined {
  if (typeof given === "string") return given === "" ? undefined : SKILL_NAME_RE.test(given) ? { name: given, why: "Manuell gewählt" } : null;
  const m = matchSkill(title, description, skills);
  return m ? { name: m.name, why: m.why } : undefined;
}
