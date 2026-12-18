// Abhängigkeiten zwischen Tickets (NEX-75): Eltern-Issue (Teil-Ticket) und blockierende Issues.
// Rein und ohne DOM (getestet in server/src/deps.test.ts); Datenbasis: parentId + blockedByIssueIds aus dem Paperclip-Overview.
import type { PcIssue } from "./pc";
import { issueLane, ISSUE_STATUS, type Card, type Lane } from "./auftragsbuch";

/** Ein Ticket in der Abhängigkeitsansicht: Karte im Buch (key) oder nur in Paperclip (erledigt/abgebrochen, key = null). */
export interface DepRef {
  key: string | null; ident: string | null; title: string;
  /** Issue-Status in Klartext (ISSUE_STATUS); null, wenn der Status nicht aus Paperclip bekannt ist. */
  status: string | null; lane: Lane | null;
}

/** Abhängigkeiten einer Karte: Eltern-Issue, blockierende Issues und Teil-Tickets (Kinder). */
export interface Deps { parent: DepRef | null; blockers: DepRef[]; kids: DepRef[] }

const ref = (i: PcIssue, keyOf: (id: string) => string | null): DepRef => ({
  key: keyOf(i.id), ident: i.identifier ?? null, title: i.title,
  status: ISSUE_STATUS[i.status] ?? i.status, lane: issueLane(i.status),
});

/**
 * Abhängigkeiten zu einer Karte. `cards` liefert die Karten im Buch, damit ein verknüpftes Ticket auch anklickbar ist,
 * wenn es als delegierte Aufgabe läuft (t:-Karte statt i:-Karte). Kinder sind alle Issues mit parentId = dieses Issue
 * (auch erledigte — „3/5 Teile fertig“ braucht sie); Blockierer stehen in blockedByIssueIds.
 * Ohne Paperclip-Verbindung (keine Issues) bleibt alles leer — lokale Aufgaben haben hier ehrlich keine Datenbasis.
 */
export function issueDeps(card: Card, cards: Card[], issues: PcIssue[]): Deps {
  if (!card.issueId || issues.length === 0) return { parent: null, blockers: [], kids: [] };
  const byId = new Map(issues.map((i) => [i.id, i]));
  // Karten im Buch: Issue-Karten (i:) plus delegierte Aufgaben (t: mit issueId) — beide wählbar, Aufgabe vor Issue-Karte.
  const cardKeyOfIssue = new Map<string, string>();
  for (const i of issues) { if (issueLane(i.status)) cardKeyOfIssue.set(i.id, `i:${i.id}`); }
  for (const c of cards) { if (c.issueId && c.kind === "task") cardKeyOfIssue.set(c.issueId, c.key); }
  const keyOf = (id: string) => cardKeyOfIssue.get(id) ?? null;

  const me = byId.get(card.issueId);
  const parent = me?.parentId && byId.has(me.parentId) ? ref(byId.get(me.parentId)!, keyOf) : null;
  const blockers = (me?.blockedByIssueIds ?? []).map((id) => byId.get(id)).filter((i): i is PcIssue => !!i).map((i) => ref(i, keyOf));
  const kids = issues.filter((i) => i.parentId === card.issueId).map((i) => ref(i, keyOf));
  return { parent, blockers, kids };
}

/** Kurztext für den Abhängigkeits-Chip an der Karte: „⛔ NEX-23“ (Blockierer) vor „↑ NEX-30“ (Eltern). */
export const depChip = (d: Deps): string | null => {
  if (d.blockers.length > 0) return `⛔ ${d.blockers.map((b) => b.ident ?? "Ticket").join(", ")}`;
  if (d.parent) return `↑ ${d.parent.ident ?? "Ticket"}`;
  return null;
};
