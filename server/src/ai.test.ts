import { describe, it, expect } from "vitest";
import { buildPrompt, parseCitations, composeResult, claudeInvocation, runCli } from "./ai.ts";

const src = [
  { path: "Projekte/Paperclip.md", text: "---\nproject: P\n---\n# Paperclip\nEntscheidung: WSL für Paperclip." },
  { path: "Entscheidungen/WSL.md", text: "WSL, weil der Runner Linux braucht." },
];

describe("buildPrompt", () => {
  it("numbers sources, strips frontmatter and caps long notes", () => {
    const p = buildPrompt("Was gilt?", [{ path: "a.md", text: "x".repeat(9000) }, ...src]);
    expect(p).toContain("[1] a.md");
    expect(p).toContain("[3] Entscheidungen/WSL.md");
    expect(p).not.toContain("project: P");
    expect(p.length).toBeLessThan(12000);
    expect(p).toContain("Was gilt?");
    expect(p).toMatch(/Quelle/);
  });
});

describe("parseCitations", () => {
  it("accepts only citations that point to existing sources", () => {
    const r = parseCitations("WSL ist gesetzt [1]. Anderes [2][7].", 2);
    expect(r.valid).toEqual([1, 2]);
    expect(r.invalid).toEqual([7]);
  });
  it("finds nothing when the answer has no citations", () => {
    expect(parseCitations("Eine Antwort ohne Belege.", 3).valid).toEqual([]);
  });
});

describe("composeResult", () => {
  it("keeps the AI answer plus the verified extract when citations are valid", () => {
    const md = composeResult("Antwort [1].", { valid: [1], invalid: [] }, "## Kernaussagen\n- x", "Haiku");
    expect(md).toContain("Antwort (KI");
    expect(md).toContain("Antwort [1].");
    expect(md).toContain("## Kernaussagen");
  });
  it("drops an answer without any valid citation and says so", () => {
    const md = composeResult("Behauptung ohne Beleg", { valid: [], invalid: [] }, "## Kernaussagen\n- x", "Haiku");
    expect(md).not.toContain("Behauptung ohne Beleg");
    expect(md).toMatch(/verworfen/i);
    expect(md).toContain("## Kernaussagen");
  });
});

describe("claudeInvocation", () => {
  it("runs .cmd shims through a shell with a quoted path and never puts the prompt in args", () => {
    const i = claudeInvocation("C:\\Program Files\\npm\\claude.cmd", "haiku");
    expect(i.shell).toBe(true);
    expect(i.cmd).toContain('"C:\\Program Files\\npm\\claude.cmd"');
    expect(i.cmd).toContain("--model haiku");
  });
  it("runs plain executables without a shell", () => {
    const i = claudeInvocation("/usr/bin/claude", "sonnet");
    expect(i.shell).toBe(false);
    expect(i.args).toContain("-p");
    expect(i.args).toContain("sonnet");
  });
});

describe("runCli", () => {
  it("delivers the prompt on stdin and returns stdout", async () => {
    const out = await runCli({ cmd: process.execPath, args: ["-e", "process.stdin.pipe(process.stdout)"], shell: false }, "Hallo Quelle [1]", 10000);
    expect(out.trim()).toBe("Hallo Quelle [1]");
  });
  it("rejects on non-zero exit", async () => {
    await expect(runCli({ cmd: process.execPath, args: ["-e", "process.exit(3)"], shell: false }, "x", 10000)).rejects.toThrow(/Code 3/);
  });
  it("rejects on timeout", async () => {
    await expect(runCli({ cmd: process.execPath, args: ["-e", "setTimeout(()=>{},5000)"], shell: false }, "x", 300)).rejects.toThrow(/Zeit/);
  });
});
