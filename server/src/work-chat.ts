/** Chat-Verlauf je Aufgabe (Tab Arbeit): JSONL in <dir>/<taskId>.jsonl, begrenzt, Geheimnisse maskiert. */
import fs from "node:fs";
import path from "node:path";
import { maskSecrets } from "./live.ts";

export type ChatRole = "user" | "agent" | "tool" | "result" | "system";
export interface ChatEvent { n: number; ts: number; role: ChatRole; text: string; tool?: string; target?: string; isError?: boolean }
export type ChatIn = Omit<ChatEvent, "n" | "ts"> & { ts?: number };

const ID_RE = /^[A-Za-z0-9-]+$/;
export const CHAT_MAX_LINES = 2000;
export const CHAT_MAX_TEXT = 4000;

export class WorkChat {
  private state = new Map<string, { n: number; lines: number }>();
  constructor(private dir: string, private maxLines = CHAT_MAX_LINES) {}

  private file(id: string): string | null { return ID_RE.test(id) ? path.join(this.dir, `${id}.jsonl`) : null; }

  private readAll(f: string): ChatEvent[] {
    let raw = "";
    try { raw = fs.readFileSync(f, "utf8"); } catch { return []; }
    const out: ChatEvent[] = [];
    for (const l of raw.split("\n")) {
      if (!l.trim()) continue;
      try { const e = JSON.parse(l) as ChatEvent; if (e && typeof e.n === "number") out.push(e); } catch { /* kaputte Zeile überspringen */ }
    }
    return out;
  }

  append(id: string, e: ChatIn): ChatEvent | null {
    const f = this.file(id);
    if (!f) return null;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      let st = this.state.get(id);
      if (!st) { const all = this.readAll(f); st = { n: all.length ? all[all.length - 1].n : 0, lines: all.length }; this.state.set(id, st); }
      const ev: ChatEvent = { n: st.n + 1, ts: e.ts ?? Date.now(), role: e.role, text: maskSecrets(String(e.text ?? "")).slice(0, CHAT_MAX_TEXT),
        ...(e.tool ? { tool: e.tool.slice(0, 80) } : {}), ...(e.target ? { target: maskSecrets(e.target).slice(0, 200) } : {}), ...(e.isError ? { isError: true } : {}) };
      fs.appendFileSync(f, JSON.stringify(ev) + "\n");
      st.n = ev.n; st.lines++;
      if (st.lines > this.maxLines) {
        const keep = this.readAll(f).slice(-this.maxLines);
        fs.writeFileSync(f, keep.map((x) => JSON.stringify(x)).join("\n") + "\n");
        st.lines = keep.length;
      }
      return ev;
    } catch (err) { console.error("[nexus] work-chat:", err); return null; }
  }

  read(id: string, after = 0): { items: ChatEvent[]; next: number } {
    const f = this.file(id);
    if (!f) return { items: [], next: after };
    const items = this.readAll(f).filter((x) => x.n > after);
    return { items, next: items.length ? items[items.length - 1].n : after };
  }

  remove(id: string): void {
    const f = this.file(id);
    this.state.delete(id);
    if (f) try { fs.rmSync(f, { force: true }); } catch { /* egal */ }
  }
}
