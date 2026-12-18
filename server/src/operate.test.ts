import { describe, it, expect } from "vitest";
import { parseOperate } from "./operate.ts";

describe("parseOperate", () => {
  it("accepts a whitelisted status and a trimmed comment", () => {
    expect(parseOperate({ status: "done", comment: "  Geprüft, passt.  " })).toEqual({ ok: true, status: "done", comment: "Geprüft, passt." });
  });
  it("accepts only a comment", () => {
    expect(parseOperate({ comment: "Bitte nochmal mit Schreibrechten" })).toEqual({ ok: true, comment: "Bitte nochmal mit Schreibrechten" });
  });
  it("rejects unknown statuses", () => {
    const r = parseOperate({ status: "deleted" });
    expect(r.ok).toBe(false);
  });
  it("rejects empty requests and too long comments", () => {
    expect(parseOperate({}).ok).toBe(false);
    expect(parseOperate({ comment: "x".repeat(4001) }).ok).toBe(false);
    expect(parseOperate({ comment: "   " }).ok).toBe(false);
  });
  it("rejects non-object input", () => {
    expect(parseOperate(null).ok).toBe(false);
    expect(parseOperate("done").ok).toBe(false);
  });
});
