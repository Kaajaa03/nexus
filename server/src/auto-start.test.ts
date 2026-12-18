import { describe, it, expect } from "vitest";
import { tplNeedsClaude, tplStepTypes } from "../../web/src/app/auto-start-model.ts";
import { AUTO_TEMPLATES } from "../../web/src/app/auto-templates.ts";

describe("Automationen-Start", () => {
  const work = { steps: [{ type: "ask" as const }, { type: "condition" as const, dann: [{ type: "work" as const }] }] };
  it("tplStepTypes geht in Zweige, ohne Doppelte", () => {
    expect(tplStepTypes(work.steps)).toEqual(["ask", "condition", "work"]);
    for (const t of AUTO_TEMPLATES) expect(new Set(tplStepTypes(t.steps)).size).toBe(tplStepTypes(t.steps).length);
  });
  it("tplNeedsClaude nur bei work und fehlender/abgemeldeter CLI", () => {
    expect(tplNeedsClaude(work, { exe: false, loggedIn: null })).toBe(true);
    expect(tplNeedsClaude(work, { exe: true, loggedIn: false })).toBe(true);
    expect(tplNeedsClaude(work, { exe: true, loggedIn: true })).toBe(false);
    expect(tplNeedsClaude(work, null)).toBe(false);
    expect(tplNeedsClaude({ steps: [{ type: "ask" }] }, { exe: false, loggedIn: false })).toBe(false);
  });
});
