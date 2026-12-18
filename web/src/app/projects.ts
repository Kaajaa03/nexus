// Projekte aus dem Vault für Arbeit: Typ, Abruf und Zuordnung (Kopie von server/src/projects.ts matchProject; Tests dort).
export interface ProjectInfo { name: string; path: string; status?: string; keywords: string[] }

export const projectsApi = {
  list: async (): Promise<ProjectInfo[]> => {
    try {
      const r = await fetch("/api/projects");
      if (!r.ok) return [];
      return ((await r.json()) as { items?: ProjectInfo[] }).items ?? [];
    } catch { return []; }
  },
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Wortgrenzen; längstes Stichwort gewinnt, Projekte mit Status ≠ fertig zuerst. */
export function matchProject(text: string, projects: ProjectInfo[]): { name: string; why: string } | null {
  const s = text.toLowerCase();
  let best: { name: string; kw: string; open: boolean } | null = null;
  for (const p of projects) {
    const open = p.status !== "fertig";
    for (const kw of p.keywords) {
      if (kw.length < 2 || !new RegExp(`(?<![\\p{L}\\p{N}])${esc(kw)}(?![\\p{L}\\p{N}])`, "u").test(s)) continue;
      if (!best || (open && !best.open) || (open === best.open && kw.length > best.kw.length)) best = { name: p.name, kw, open };
    }
  }
  return best ? { name: best.name, why: `Stichwort „${best.kw}“` } : null;
}

/** Board-Filter: "" = alle Projekte, sonst genau dieses Projekt. */
export const inProject = (project: string | undefined, filter: string) => !filter || project === filter;

/** Schalter „Daily-Log“ (Server: GET/POST /api/settings/daily-log). */
export interface DailyLogState { on: boolean; writable: boolean }
export const dailyLogApi = {
  async get(): Promise<DailyLogState | null> {
    try { const r = await fetch("/api/settings/daily-log"); return r.ok ? ((await r.json()) as DailyLogState) : null; } catch { return null; }
  },
  async set(on: boolean): Promise<DailyLogState | null> {
    try {
      const r = await fetch("/api/settings/daily-log", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ on }) });
      if (!r.ok) return null;
      const j = (await r.json()) as Partial<DailyLogState>;
      return { on: typeof j.on === "boolean" ? j.on : on, writable: j.writable !== false };
    } catch { return null; }
  },
};
export const DAILY_LOG_TIP = "Erledigte Aufgaben und fertige Agent-Läufe ins Agent-Log der heutigen Daily schreiben";
