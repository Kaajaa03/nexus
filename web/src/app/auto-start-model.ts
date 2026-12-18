import type { AutoTemplate, TplStep } from "./auto-templates";

/** Schritt-Typen einer Vorlage inkl. Zweigen, in Reihenfolge, ohne Doppelte. */
export function tplStepTypes(steps: TplStep[]): TplStep["type"][] {
  const out: TplStep["type"][] = [];
  const walk = (list: TplStep[]) => { for (const s of list) { if (!out.includes(s.type)) out.push(s.type); walk(s.dann ?? []); walk(s.sonst ?? []); } };
  walk(steps);
  return out;
}

/** true, wenn die Vorlage einen work-Schritt hat und die Claude CLI fehlt oder nicht angemeldet ist. */
export function tplNeedsClaude(t: Pick<AutoTemplate, "steps">, wopt: { exe: boolean; loggedIn: boolean | null } | null): boolean {
  return !!wopt && (!wopt.exe || wopt.loggedIn === false) && tplStepTypes(t.steps).includes("work");
}
