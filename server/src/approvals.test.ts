import { describe, it, expect } from "vitest";
import { approvalAttention, collectApprovals, discardAll, isStale, perform, splitApprovals, STALE_MS, topAttention } from "../../web/src/app/approvals.ts";

const NOW = 1_800_000_000_000;
const H = 3600_000;
const src = {
  runs: [
    { id: "r1", request: "Frage alt", status: "waiting", created: NOW - 68 * H },
    { id: "r2", request: "Frage neu", status: "waiting", created: NOW - 2 * H },
    { id: "r3", request: "fertig", status: "done", created: NOW - H },
  ],
  pc: [
    { id: "p1", type: "hire_agent", summary: "Agent einstellen", status: "pending", createdAt: new Date(NOW - 5 * 60000).toISOString(), requestedBy: "CEO" },
    { id: "p2", title: "schon entschieden", status: "approved", decidedAt: "2026-01-01" },
    { id: "p3", title: "ohne Datum", status: "pending" },
  ],
  autos: [{ id: "a1", name: "Briefing", status: "waiting", started: NOW - 30 * H, logs: [{ status: "done", detail: "x" }, { status: "waiting", detail: "Notiz anlegen?" }] }, { id: "a2", name: "fertig", status: "done", started: NOW }],
  drafts: [{ id: "d1", createdAt: NOW - H, tipTitle: "Skill für Reviews", name: "review-skill", relPath: "review-skill/SKILL.md", status: "wartet" }, { id: "d2", createdAt: NOW, status: "abgelegt" }],
};

describe("collectApprovals", () => {
  const all = collectApprovals(src);
  it("vereint alle Quellen in einem Typ, nur wartende", () => {
    expect(all.map((a) => a.id).sort()).toEqual(["au-a1", "cd-d1", "p-p1", "p-p3", "w-r1", "w-r2"]);
    for (const a of all) expect(a).toMatchObject({ id: expect.any(String), source: expect.any(String), title: expect.any(String), detail: expect.any(String) });
  });
  it("neueste zuerst, unbekanntes Alter ganz vorn", () => {
    expect(all.map((a) => a.id)).toEqual(["p-p3", "p-p1", "cd-d1", "w-r2", "au-a1", "w-r1"]);
  });
  it("Aktionen zeigen auf die vorhandenen Endpoints", () => {
    const by = (id: string) => all.find((a) => a.id === id)!;
    expect(by("w-r1").actions).toMatchObject([{ kind: "approve", method: "POST", url: "/api/runs/r1/approve", pick: true }, { kind: "reject", method: "DELETE", url: "/api/runs/r1" }]);
    expect(by("p-p1").actions.map((x) => x.url)).toEqual(["/api/paperclip/approvals/p1/approve", "/api/paperclip/approvals/p1/reject"]);
    expect(by("au-a1").actions.map((x) => x.body)).toEqual([{ approve: true }, { approve: false }]);
    expect(by("au-a1").detail).toBe("Notiz anlegen?");
    expect(by("cd-d1").actions[1]).toMatchObject({ url: "/api/coach/drafts/d1/decide", body: { approve: false } });
    expect(by("p-p1")).toMatchObject({ title: "hire_agent: Agent einstellen", type: "hire_agent", by: "CEO", createdAt: NOW - 5 * 60000 });
    expect(by("p-p3").createdAt).toBeNull();
  });
  it("leere oder fehlende Quellen ergeben nichts", () => {
    expect(collectApprovals({ runs: null, pc: undefined })).toEqual([]);
  });
});

describe("veraltet (> 24 h)", () => {
  it("trennt frische und veraltete; unbekanntes Alter ist nie veraltet", () => {
    const { fresh, stale } = splitApprovals(collectApprovals(src), NOW);
    expect(stale.map((a) => a.id)).toEqual(["au-a1", "w-r1"]);
    expect(fresh.map((a) => a.id)).toEqual(["p-p3", "p-p1", "cd-d1", "w-r2"]);
    expect(isStale({ createdAt: NOW - STALE_MS }, NOW)).toBe(false);
    expect(isStale({ createdAt: NOW - STALE_MS - 1 }, NOW)).toBe(true);
  });
  it("Attention: genau eine Freigabe-Meldung je frischer Freigabe, gleiche ID", () => {
    const { fresh } = splitApprovals(collectApprovals(src), NOW);
    const att = approvalAttention(fresh);
    expect(att.map((a) => a.id)).toEqual(fresh.map((a) => a.id));
    expect(att.every((a) => a.kind === "Freigabe")).toBe(true);
    expect(att.find((a) => a.id === "w-r2")?.action).toEqual({ type: "run", id: "r2" });
    expect(att.find((a) => a.id === "cd-d1")?.action).toEqual({ type: "view", view: "coach" });
    expect(att.find((a) => a.id === "p-p3")).not.toHaveProperty("at");
  });
});

describe("perform / discardAll", () => {
  const ok = (body: unknown = { ok: true }, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  it("schickt Methode, URL und Body; Run-Vorschläge nur mit Auswahl", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const f = async (u: string, i?: RequestInit) => { calls.push([u, i]); return ok(); };
    const [w] = collectApprovals({ runs: [src.runs[0]] });
    expect(await perform(w.actions[0], [], f)).toEqual({ ok: false, error: "Vorschlag wählen." });
    expect(calls).toHaveLength(0);
    expect((await perform(w.actions[0], [0, 2], f)).ok).toBe(true);
    expect(calls[0][0]).toBe("/api/runs/r1/approve");
    expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ indexes: [0, 2] });
    await perform(w.actions[1], [], f);
    expect(calls[1]).toEqual(["/api/runs/r1", { method: "DELETE" }]);
  });
  it("Serverfehler und Netzfehler kommen als Text zurück", async () => {
    const [a] = collectApprovals({ autos: [src.autos[0]] });
    expect(await perform(a.actions[0], [], async () => ok({ error: "nein" }, 409))).toEqual({ ok: false, error: "nein" });
    expect(await perform(a.actions[0], [], async () => { throw new Error("weg"); })).toEqual({ ok: false, error: "Server nicht erreichbar (weg)" });
  });
  it("verwirft alle über ihre Ablehnen-Aktion und meldet Fehlschläge", async () => {
    const urls: string[] = [];
    const items = splitApprovals(collectApprovals(src), NOW).stale;
    const r = await discardAll(items, async (u, i) => { urls.push(`${i?.method} ${u} ${i?.body ?? ""}`); return u.includes("automations") ? ok({ error: "Lauf wartet nicht." }, 409) : ok(); });
    expect(urls).toEqual(['POST /api/automations/runs/a1/decide {"approve":false}', "DELETE /api/runs/r1 "]);
    expect(r).toEqual({ done: ["w-r1"], failed: [{ id: "au-a1", title: "Automation „Briefing“ wartet auf Freigabe", error: "Lauf wartet nicht." }] });
  });
});

describe("topAttention", () => {
  const appr = Array.from({ length: 6 }, (_, i) => ({ id: `w-r${i}`, kind: "Freigabe" as const, title: `F${i}`, meta: "Freigabe · NEXUS-Anfrage (Run)", since: NOW - i * H, action: { type: "run" as const, id: `r${i}` } }));
  const err = { id: "f-1", kind: "Fehler" as const, title: "Anfrage fehlgeschlagen", meta: "Fehler", action: { type: "run" as const, id: "x" } };
  it("gruppiert Freigaben je Quelle, Fehler bleibt sichtbar", () => {
    const top = topAttention([...appr, err]);
    expect(top.map((a) => a.kind)).toEqual(["Freigabe", "Fehler"]);
    expect(top[0].title).toContain("6");
    expect(top.some((a) => a.id === "f-1")).toBe(true);
  });
  it("einzelne Freigabe bleibt unverändert, Maximal n", () => {
    expect(topAttention([appr[0], err])[0]).toBe(appr[0]);
    expect(topAttention(Array.from({ length: 9 }, (_, i) => ({ ...err, id: `e${i}` })))).toHaveLength(5);
  });
});
