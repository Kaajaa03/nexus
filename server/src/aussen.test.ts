import { describe, it, expect } from "vitest";
import { buildAussen, layoutAussen, safeUrl, wrap, type AdoRaw, type GhRaw } from "../../web/src/app/aussen.ts";
import { buildLayout, zonesFromTree } from "../../web/src/app/plan.ts";

const ado: AdoRaw = {
  configured: true,
  items: [
    { kind: "Pipeline", title: "build-nexus 1.3", url: "https://dev.azure.com/o/p/_build/results?buildId=1", meta: "fehlgeschlagen" },
    { kind: "Pipeline", title: "deploy-staging", url: "https://dev.azure.com/o/p/_build/results?buildId=2", meta: "fehlgeschlagen" },
    { kind: "Work Item", title: "Terraform-Modul aktualisieren", url: "https://dev.azure.com/o/p/_workitems/edit/9", meta: "Task · Active" },
  ],
};
const gh: GhRaw = {
  configured: true,
  items: [
    { repo: "a/b", number: 3, title: "feat: x", url: "https://github.com/a/b/pull/3", checks: "ok", reason: "Review angefragt" },
    { repo: "a/b", number: 4, title: "fix: y", url: "https://github.com/a/b/pull/4", checks: "fehler", reason: "Eigener PR" },
    { repo: "a/b", number: 5, title: "chore: z", url: "https://github.com/a/b/pull/5", checks: "ok", reason: "Eigener PR" },
  ],
};
const O = { x: 600, y: 60, w: 190, h: 460 };

describe("buildAussen", () => {
  it("trennt Pipelines, Work Items, Reviews und eigene rote PRs; Fehler = rote Pipelines + rote eigene PRs", () => {
    const a = buildAussen(ado, gh);
    expect(a.ado.pipelines.map((x) => x.title)).toEqual(["build-nexus 1.3", "deploy-staging"]);
    expect(a.ado.items.map((x) => x.kind)).toEqual(["workitem"]);
    expect(a.gh.reviews.map((x) => x.url)).toEqual(["https://github.com/a/b/pull/3"]);
    expect(a.gh.fails.map((x) => x.url)).toEqual(["https://github.com/a/b/pull/4"]);
    expect(a.errors).toBe(3);
    expect(a.ado.items[0].meta).toBe("Azure DevOps · Work Item · Task · Active");
  });
  it("nutzt die vorhandenen Zustände: nicht konfiguriert, Serverfehler, keine Antwort, lädt noch", () => {
    expect(buildAussen({ configured: false, items: [] }, { configured: false, items: [] }).ado.src).toBe("none");
    expect(buildAussen({ configured: true, items: [], error: "Azure DevOps antwortet mit 401." }, undefined)).toMatchObject({ ado: { src: "error", msg: "Azure DevOps antwortet mit 401." }, gh: { src: "lade" } });
    expect(buildAussen(null, null)).toMatchObject({ ado: { src: "offline" }, gh: { src: "offline" }, errors: 0 });
    expect(buildAussen(ado, gh).ado.src).toBe("ok");
  });
  it("erfindet bei fehlender Quelle keine Einträge", () => {
    const a = buildAussen({ configured: false, items: [{ kind: "Pipeline", title: "x", url: "https://x", meta: "" }] }, null);
    expect(a.ado.pipelines).toEqual([]);
    expect(a.errors).toBe(0);
  });
});

describe("safeUrl", () => {
  it("lässt nur http(s) als Link zu", () => {
    expect(safeUrl("https://dev.azure.com/x")).toBe("https://dev.azure.com/x");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("kein link")).toBeNull();
  });
});

describe("wrap", () => {
  it("bricht an Wortgrenzen um, ohne Text zu verlieren; Überlauf wird mit … gekürzt", () => {
    const l = wrap("GitHub nicht angebunden", 100);
    expect(l.length).toBe(2);
    expect(l.join(" ")).toBe("GitHub nicht angebunden");
    expect(wrap("kurz", 200)).toEqual(["kurz"]);
    const cutl = wrap("Azure DevOps antwortet mit 401 (Token ungültig oder abgelaufen) und noch viel mehr Text", 100, 6.5, 2);
    expect(cutl).toHaveLength(2);
    expect(cutl[1].endsWith("…")).toBe(true);
  });
});

describe("layoutAussen", () => {
  it("setzt je Pipeline/PR eine Zeile, in Reihenfolge Pipelines, Work Items | rote PRs, Reviews; alles innerhalb der Fläche", () => {
    const L = layoutAussen(O, buildAussen(ado, gh));
    expect(L.sections.map((s) => s.id)).toEqual(["ado", "gh"]);
    expect(L.sections[0].rows.map((r) => r.kind)).toEqual(["pipeline", "pipeline", "workitem"]);
    expect(L.sections[1].rows.map((r) => r.kind)).toEqual(["prfail", "pr"]);
    expect(L.bound).toBe(true);
    for (const r of L.sections.flatMap((s) => s.rows)) { expect(r.x).toBeGreaterThanOrEqual(O.x); expect(r.x + r.w).toBeLessThanOrEqual(O.x + O.w); expect(r.y + r.h).toBeLessThanOrEqual(O.y + O.h); }
    expect(L.rect.h).toBeLessThanOrEqual(O.h);
    expect(L.rect.y).toBe(O.y);
  });
  it("Zeilen überlappen nicht", () => {
    const rows = layoutAussen(O, buildAussen(ado, gh)).sections.flatMap((s) => s.rows).sort((a, b) => a.y - b.y);
    for (let i = 1; i < rows.length; i++) expect(rows[i].y).toBeGreaterThanOrEqual(rows[i - 1].y + rows[i - 1].h);
  });
  it("kürzt lange Titel mit …, der volle Titel bleibt am Item", () => {
    const long = "build-nexus-with-an-extremely-long-pipeline-name 20261129.3";
    const L = layoutAussen(O, buildAussen({ configured: true, items: [{ kind: "Pipeline", title: long, url: "https://x/1", meta: "" }] }, { configured: true, items: [] }));
    const r = L.sections[0].rows[0];
    expect(r.text.endsWith("…")).toBe(true);
    expect(r.text.length).toBeLessThan(long.length);
    expect(r.item.title).toBe(long);
  });
  it("fasst Überlauf zu „+n weitere“ zusammen und gibt roten Pipelines Vorrang vor Work Items", () => {
    const many: AdoRaw = { configured: true, items: [
      ...Array.from({ length: 4 }, (_, i) => ({ kind: "Pipeline", title: `p${i}`, url: `https://x/p${i}`, meta: "" })),
      ...Array.from({ length: 12 }, (_, i) => ({ kind: "Work Item", title: `w${i}`, url: `https://x/w${i}`, meta: "" })),
    ] };
    const L = layoutAussen({ ...O, h: 330 }, buildAussen(many, { configured: true, items: [] }));
    const ado = L.sections[0];
    expect(ado.rows.filter((r) => r.kind === "pipeline")).toHaveLength(4);
    expect(ado.rows.filter((r) => r.kind === "workitem").length).toBeLessThan(12);
    expect(ado.more?.n).toBe(12 - ado.rows.filter((r) => r.kind === "workitem").length);
    expect(L.rect.h).toBeLessThanOrEqual(330);
  });
  it("ohne Zugang bleibt ein Umriss mit „nicht angebunden“ (nicht gebunden, keine Zeilen)", () => {
    const L = layoutAussen(O, buildAussen({ configured: false, items: [] }, { configured: false, items: [] }));
    expect(L.bound).toBe(false);
    expect(L.sections.every((s) => s.rows.length === 0 && s.count === null && s.src === "none")).toBe(true);
    expect(L.sections[0].notes[0].text).toBe("ADO nicht angebunden");
    expect(L.sections[1].notes[0].text).toBe("GitHub nicht angebunden");
  });
  it("angebunden ohne Befund: ehrliche Leer-Hinweise statt leerer Fläche", () => {
    const L = layoutAussen(O, buildAussen({ configured: true, items: [] }, { configured: true, items: [] }));
    expect(L.bound).toBe(true);
    expect(L.sections[0].notes.map((n) => n.text)).toEqual(["keine rote Pipeline", "keine offenen Work Items"]);
    expect(L.sections[1].notes.map((n) => n.text)).toEqual(["keine Review-Anfrage"]);
    expect(L.errors).toBe(0);
  });
  it("Serverfehler wird als Meldung gezeigt", () => {
    const L = layoutAussen(O, buildAussen({ configured: true, items: [], error: "Azure DevOps antwortet mit 401 (Token ungültig oder abgelaufen)." }, { configured: true, items: [] }));
    expect(L.sections[0].notes[0].text).toBe("ADO nicht erreichbar");
    expect(L.sections[0].notes[1].full).toMatch(/401/);
  });
});

describe("buildLayout mit Außenraum", () => {
  const zones = zonesFromTree(Array.from({ length: 6 }, (_, i) => ({ name: `Z${i}`, path: `Z${i}`, type: "dir" as const, children: Array.from({ length: i + 2 }, (_, k) => ({ name: `n${k}.md`, path: `Z${i}/n${k}.md`, type: "file" as const })) })));
  it("reserviert die Breite rechts neben den Ausgängen; die Treemap wird schmaler, Räume bleiben links davon", () => {
    const a = buildLayout(zones, 880, 560, true), b = buildLayout(zones, 880, 560, true, 190);
    expect(a.aussen).toBeNull();
    expect(b.aussen).not.toBeNull();
    expect(b.tree.w).toBeLessThan(a.tree.w);
    expect(b.aussen!.x).toBeGreaterThan(b.wallX + 104);
    expect(b.aussen!.x + b.aussen!.w).toBeLessThanOrEqual(880);
    expect(b.aussen!.h).toBe(b.hall.h);
    for (const r of b.rooms) expect(r.x + r.w).toBeLessThanOrEqual(b.wallX);
  });
});
