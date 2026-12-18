import { describe, it, expect } from "vitest";
import { suggestTasks, type VaultNoteInput } from "./suggest.ts";

const NOW = Date.parse("2026-12-06T12:00:00Z");
const note = (o: Partial<VaultNoteInput> & { body: string }): VaultNoteInput => ({ path: "Projekte/A.md", title: "A", mtime: NOW, frontmatter: {}, ...o });

describe("suggestTasks", () => {
  it("erkennt offene Checkboxen, ignoriert erledigte", () => {
    const r = suggestTasks({ now: NOW, notes: [note({ body: "- [ ] Server patchen\n- [x] Backup prüfen" })] });
    expect(r.map((s) => s.title)).toEqual(["Server patchen"]);
    expect(r[0]).toMatchObject({ source: "vault", ref: "Projekte/A.md" });
    expect(r[0].key).toMatch(/^[0-9a-f]{16}$/);
  });
  it("liest Listen unter Überschriften, ignoriert durchgestrichen", () => {
    const body = "## Offen\n- Domain verlängern\n- ~~alt~~\n\n## Sonst\n- egal";
    expect(suggestTasks({ now: NOW, notes: [note({ body })] }).map((s) => s.title)).toEqual(["Domain verlängern"]);
  });
  it("max 3 pro Notiz", () => {
    const body = "- [ ] eins aaa\n- [ ] zwei bbb\n- [ ] drei ccc\n- [ ] vier ddd";
    expect(suggestTasks({ now: NOW, notes: [note({ body })] })).toHaveLength(3);
  });
  it("Daily älter als 14 Tage ignoriert", () => {
    const old = note({ path: "Mensch/Daily/2026-11-01.md", body: "- [ ] alt" });
    const fresh = note({ path: "Mensch/Daily/2026-12-05.md", body: "- [ ] neu" });
    expect(suggestTasks({ now: NOW, notes: [old, fresh] }).map((s) => s.title)).toEqual(["neu"]);
  });
  it("status fertig ignoriert", () => {
    expect(suggestTasks({ now: NOW, notes: [note({ body: "- [ ] x y", frontmatter: { status: "fertig" } })] })).toEqual([]);
  });
  it("Dedupe gegen Aufgaben und dismissed", () => {
    const n = note({ body: "- [ ] Server patchen heute\n- [ ] Domain verlängern" });
    const all = suggestTasks({ now: NOW, notes: [n] });
    const r = suggestTasks({ now: NOW, notes: [n], tasks: [{ title: "Server patchen" }], dismissed: [all[1].key] });
    expect(r).toEqual([]);
    const q = suggestTasks({ now: NOW, notes: [n], tasks: [{ title: "x", origin: { quote: "Domain verlängern" } }] });
    expect(q.map((s) => s.title)).toEqual(["Server patchen heute"]);
  });
  it("Coach: nur hoch/mittel, Verlauf: nur fehlgeschlagen <= 7 Tage", () => {
    const r = suggestTasks({
      now: NOW,
      coach: [{ id: "c1", title: "T1", severity: "hoch" }, { id: "c2", title: "T2", severity: "niedrig" }],
      runs: [
        { id: "r1", kind: "run", what: "Deploy", t: NOW - 1000, status: "failed" },
        { id: "r2", kind: "run", what: "Alt", t: NOW - 8 * 86_400_000, status: "failed" },
        { id: "r3", kind: "run", what: "Ok", t: NOW, status: "done" },
      ],
    });
    expect(r.map((s) => s.ref)).toEqual(["c1", "r1"]);
    expect(r[1].title).toBe("Fehler prüfen: Deploy");
  });
  it("Sortierung: coach hoch > vault neueste > verlauf", () => {
    const r = suggestTasks({
      now: NOW,
      notes: [note({ path: "a.md", title: "a", body: "- [ ] alpha eins", mtime: 1 }), note({ path: "b.md", title: "b", body: "- [ ] beta zwei", mtime: 2 })],
      runs: [{ id: "r1", what: "Job", t: NOW, status: "failed" }],
      coach: [{ id: "c1", title: "Wichtig", severity: "hoch" }],
    });
    expect(r.map((s) => s.ref)).toEqual(["c1", "b.md", "a.md", "r1"]);
  });
  it("Limit 20", () => {
    const body = Array.from({ length: 3 }, (_, i) => `- [ ] punkt${i} wort${i}`).join("\n");
    const notes = Array.from({ length: 12 }, (_, i) => note({ path: `n${i}.md`, title: `n${i}`, body: body.replace(/punkt|wort/g, (m) => m + "n" + i) }));
    expect(suggestTasks({ now: NOW, notes })).toHaveLength(20);
  });
});
