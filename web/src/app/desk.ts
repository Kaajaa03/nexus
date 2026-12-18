// Arbeitstisch der Halle, Zone „Braucht dich“: reine Ableitung aus Freigaben und Attention-Liste (getestet in server/src/desk.test.ts).
import type { Approval, AttentionItem } from "./types";

export type DeskKind = "freigabe" | "fehler" | "aufgabe";
export interface DeskRow { id: string; kind: DeskKind; title: string; meta: string; at?: number; approval?: Approval; item?: AttentionItem }

const RANK: Record<DeskKind, number> = { freigabe: 0, fehler: 1, aufgabe: 2 };

/**
 * Zeilen für „Braucht dich“: Freigaben (aus `approvals`, nie quittierbar), dann Fehler, dann Aufgaben; je Gruppe neueste zuerst.
 * Freigabe-Meldungen der Attention-Liste fallen weg, weil `approvals` die Einzel-Freigaben liefert.
 */
export function deskRows(approvals: Approval[], attention: AttentionItem[], acked: readonly string[]): { rows: DeskRow[]; ackedCount: number } {
  const done = new Set(acked);
  const rows: DeskRow[] = approvals.map((a) => ({ id: a.id, kind: "freigabe", title: a.title, meta: a.detail, at: a.createdAt ?? undefined, approval: a }));
  let ackedCount = 0;
  for (const it of attention) {
    if (it.kind === "Freigabe") continue;
    if (done.has(it.id)) { ackedCount++; continue; }
    rows.push({ id: it.id, kind: it.kind === "Fehler" ? "fehler" : "aufgabe", title: it.title, meta: it.meta, at: it.at ?? it.since, item: it });
  }
  rows.sort((a, b) => RANK[a.kind] - RANK[b.kind] || (b.at ?? -Infinity) - (a.at ?? -Infinity));
  return { rows, ackedCount };
}

/** Beschriftung der Hauptaktion einer Attention-Zeile. */
export function actionLabel(a: AttentionItem["action"]): string {
  return a.type === "url" ? "Öffnen ↗" : a.type === "run" ? "Anfrage öffnen" : a.type === "note" ? "Notiz öffnen" : a.task ? "Aufgabe öffnen" : "Bereich öffnen";
}
