// Skills im Tab Arbeit: Katalog (server/src/skills.ts), Vorschau „passender Skill“, Entwurf für einen Hintergrund-Job.
export interface SkillInfo { name: string; description: string; dir: string; usedCount30d: number }
export interface SkillMatch { name: string; score: number; why: string }

/** sessionStorage-Schlüssel: Arbeit legt den Entwurf ab, Automationen liest ihn beim Laden aus (und löscht ihn). */
export const SKILL_DRAFT_KEY = "nexus.autoDraft";

export const skillsApi = {
  async list(): Promise<SkillInfo[]> {
    try { const r = await fetch("/api/skills"); return r.ok ? ((await r.json()) as SkillInfo[]) : []; } catch { return []; }
  },
  async match(title: string, description: string): Promise<SkillMatch | null> {
    try { const r = await fetch(`/api/skills/match?title=${encodeURIComponent(title)}&description=${encodeURIComponent(description)}`); return r.ok ? ((await r.json()) as SkillMatch | null) : null; } catch { return null; }
  },
};

export function filterSkills(list: SkillInfo[], q: string): SkillInfo[] {
  const s = q.trim().toLowerCase();
  return s ? list.filter((x) => x.name.toLowerCase().includes(s) || x.description.toLowerCase().includes(s)) : list;
}

export const usedLabel = (n: number): string => (n === 0 ? "nie genutzt (30 Tage)" : n === 1 ? "1× genutzt (30 Tage)" : `${n}× genutzt (30 Tage)`);

/** Entwurf (nicht gespeichert): täglich 08:00, aus; Freigabe, dann lokaler Agent mit dem Skill. */
export function skillJobDraft(name: string) {
  return {
    name: `Skill: ${name}`, enabled: false, trigger: { type: "daily" as const, at: "08:00" },
    steps: [
      { type: "approve" as const, message: `Skill „${name}“ im Hintergrund ausführen?` },
      { type: "work" as const, title: `Skill „${name}“ {{date}}`, description: `Nutze den Skill „${name}“.` },
    ],
  };
}
