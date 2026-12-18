// Fokus der Halle: höchstens EIN Fokus, feste Priorität Freigabe > Fehler > Agent arbeitet > Ruhe.
// Reine Logik ohne DOM (getestet in server/src/focus.test.ts). Wechsel nach oben sofort, nach unten erst nach HYSTERESIS_MS.
import type { Approval, AttentionItem } from "./types";
import { sessionLabel, type Session } from "./halle-model";

export type FocusKind = "freigabe" | "fehler" | "arbeitet" | "ruhe";
export const FOCUS_RANK: Record<FocusKind, number> = { freigabe: 3, fehler: 2, arbeitet: 1, ruhe: 0 };
export const HYSTERESIS_MS = 8000;

/** Eine Ursache des Fokus (Freigabe, Fehler oder arbeitende Session). `id` ist zugleich der Schlüssel des ack-Mechanismus. */
export interface Cause { id: string; kind: Exclude<FocusKind, "ruhe">; label: string; at?: number }
export interface FocusState {
  kind: FocusKind;
  causes: Cause[];
  /** Zeitpunkt (ms), seit dem dieser Fokus gilt. */
  since: number;
  /** Beginn der Absenkung: ab hier ist die Ursache weg, der Fokus wird noch gehalten (Hysterese). */
  fall: number | null;
}

const KINDS: Exclude<FocusKind, "ruhe">[] = ["freigabe", "fehler", "arbeitet"];

/** Höchste Priorität mit mindestens einer nicht quittierten Ursache; sonst Ruhe. */
export function pickFocus(causes: Cause[], acked: readonly string[]): { kind: FocusKind; causes: Cause[] } {
  const done = new Set(acked);
  const open = causes.filter((c) => !done.has(c.id));
  for (const kind of KINDS) {
    const list = open.filter((c) => c.kind === kind);
    if (list.length) return { kind, causes: list };
  }
  return { kind: "ruhe", causes: [] };
}

const sameCauses = (a: Cause[], b: Cause[]) => a.length === b.length && a.every((c, i) => c.id === b[i].id && c.label === b[i].label && c.at === b[i].at);

/**
 * Nächster Fokuszustand. `prev = null` setzt sofort neu auf (Start, Quittierung mit Esc).
 * Höhere Priorität gilt sofort; eine niedrigere erst, wenn sie HYSTERESIS_MS ununterbrochen angedauert hat.
 * Gibt `prev` selbst zurück, wenn sich nichts geändert hat (stabile Identität für React).
 */
export function computeFocus(causes: Cause[], acked: readonly string[], prev: FocusState | null, now: number): FocusState {
  const t = pickFocus(causes, acked);
  const fresh = (): FocusState => ({ kind: t.kind, causes: t.causes, since: now, fall: null });
  if (!prev) return fresh();
  const up = FOCUS_RANK[t.kind] - FOCUS_RANK[prev.kind];
  if (up > 0) return fresh();
  if (up === 0) return prev.fall === null && sameCauses(prev.causes, t.causes) ? prev : { ...prev, causes: t.causes, fall: null };
  const fall = prev.fall ?? now;
  if (now - fall >= HYSTERESIS_MS) return fresh();
  return prev.fall === fall ? prev : { ...prev, fall };
}

/**
 * Ursachen aus der echten Lage: Freigaben, Fehler (Attention) und arbeitende Sessions.
 * Freigaben kommen einzeln aus `approvals` (nur frische, approvals.ts); ohne diese Liste gelten die Freigabe-Meldungen der Attention-Liste.
 */
export function buildCauses(attention: AttentionItem[], sessions: Pick<Session, "id" | "project" | "title" | "status" | "lastTs">[], approvals?: Pick<Approval, "id" | "title" | "createdAt">[]): Cause[] {
  const out: Cause[] = [];
  if (approvals) for (const a of approvals) out.push({ id: a.id, kind: "freigabe", label: a.title, at: a.createdAt ?? undefined });
  for (const a of attention) {
    if (a.kind === "Freigabe" && !approvals) out.push({ id: a.id, kind: "freigabe", label: a.title, at: a.at ?? a.since });
    else if (a.kind === "Fehler") out.push({ id: a.id, kind: "fehler", label: a.title, at: a.at });
  }
  for (const s of sessions) if (s.status === "arbeitet") out.push({ id: `a-${s.id}`, kind: "arbeitet", label: `${sessionLabel(s)}: ${s.title}`, at: s.lastTs });
  return out;
}

/** Tab-Zyklus über Fokus-Kandidaten: `null` heißt „Zyklus verlassen“ (normales Tab-Verhalten des Browsers). */
export function cycle(keys: string[], current: string | null, dir: 1 | -1): string | null {
  if (!keys.length) return null;
  const i = current === null ? -1 : keys.indexOf(current);
  if (i < 0) return dir > 0 ? keys[0] : keys[keys.length - 1];
  const n = i + dir;
  return n >= 0 && n < keys.length ? keys[n] : null;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** Tagesbriefing (Ruhe): nur echte Zahlen aus der Attention-Liste; ohne Befund „Alles ruhig“. */
export function briefing(attention: Pick<AttentionItem, "id" | "kind" | "title">[]): string {
  const n = (f: (a: Pick<AttentionItem, "id" | "kind" | "title">) => boolean) => attention.filter(f).length;
  const parts = [
    [n((a) => a.kind === "Freigabe"), "Freigabe", "Freigaben"],
    [n((a) => a.kind === "Fehler" && a.id.startsWith("ado-")), "rote Pipeline", "rote Pipelines"],
    [n((a) => a.kind === "Fehler" && a.id.startsWith("gh-")), "PR mit roten Checks", "PRs mit roten Checks"],
    [n((a) => a.kind === "Fehler" && a.id.startsWith("f-")), "fehlgeschlagene Anfrage", "fehlgeschlagene Anfragen"],
    [n((a) => a.kind === "Fehler" && a.id.startsWith("b-")), "blockierte Aufgabe", "blockierte Aufgaben"],
    [n((a) => a.kind === "Aufgabe" && a.id.startsWith("gh-")), "PR-Review", "PR-Reviews"],
    [n((a) => a.kind === "Aufgabe" && (a.id.startsWith("t-") || a.id.startsWith("ado-"))), "offene Aufgabe", "offene Aufgaben"],
  ] as const;
  const txt = parts.filter(([c]) => c > 0).map(([c, one, many]) => plural(c, one, many));
  return txt.length ? txt.join(" · ") : "Alles ruhig";
}
