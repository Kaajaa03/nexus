// Bediener-Aktionen auf einem Paperclip-Issue (Kommentar, Status). Nur was hier erlaubt ist, geht an Paperclip.
export const OPERATE_STATUSES = ["todo", "in_progress", "in_review", "done", "blocked", "cancelled"] as const;
export type OperateStatus = (typeof OPERATE_STATUSES)[number];

export type Operate = { ok: true; status?: OperateStatus; comment?: string } | { ok: false; error: string };

export function parseOperate(b: unknown): Operate {
  if (!b || typeof b !== "object") return { ok: false, error: "Ungültige Anfrage." };
  const x = b as { status?: unknown; comment?: unknown };
  const out: { status?: OperateStatus; comment?: string } = {};
  if (x.status !== undefined) {
    if (!OPERATE_STATUSES.includes(x.status as OperateStatus)) return { ok: false, error: `Status nicht erlaubt: ${String(x.status)}` };
    out.status = x.status as OperateStatus;
  }
  if (x.comment !== undefined) {
    if (typeof x.comment !== "string") return { ok: false, error: "Kommentar muss Text sein." };
    const c = x.comment.trim();
    if (c.length > 4000) return { ok: false, error: "Kommentar ist zu lang (höchstens 4000 Zeichen)." };
    if (c) out.comment = c;
  }
  if (!out.status && !out.comment) return { ok: false, error: "Status oder Kommentar nötig." };
  return { ok: true, ...out };
}
