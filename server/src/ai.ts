// KI-Anschluss (Claude CLI): fasst die bereits gefundenen und geprüften Notizen zusammen.
// Regeln: nur die übergebenen Auszüge, jede Aussage mit [n]-Quelle, Antworten ohne gültigen Quellenbezug werden verworfen.
import { spawn } from "node:child_process";
import os from "node:os";

const PER_NOTE = 2500;

const stripFront = (t: string) => t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");

export function buildPrompt(question: string, sources: { path: string; text: string }[]): string {
  const notes = sources.map((s, i) => `[${i + 1}] ${s.path}\n${stripFront(s.text).trim().slice(0, PER_NOTE)}`).join("\n\n---\n\n");
  return [
    "Du beantwortest eine Frage ausschließlich aus den folgenden Notizen eines persönlichen Vaults.",
    "Regeln: Jede Aussage trägt die Nummer ihrer Quelle in eckigen Klammern, z. B. [1]. Nichts hinzuerfinden. Gibt der Inhalt die Antwort nicht her, sage das offen. Antworte auf Deutsch, höchstens 180 Wörter, ohne Einleitung.",
    "",
    `Frage: ${question}`,
    "",
    "Notizen (Quelle = Nummer in Klammern):",
    "",
    notes,
  ].join("\n");
}

export function parseCitations(answer: string, n: number): { valid: number[]; invalid: number[] } {
  const found = [...answer.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1]));
  const valid = [...new Set(found.filter((x) => x >= 1 && x <= n))].sort((a, b) => a - b);
  const invalid = [...new Set(found.filter((x) => x < 1 || x > n))].sort((a, b) => a - b);
  return { valid, invalid };
}

export function composeResult(answer: string, c: { valid: number[]; invalid: number[] }, extract: string, model: string): string {
  if (!c.valid.length) {
    return `> KI-Antwort verworfen: sie enthielt keinen gültigen Quellenbezug. Es gilt der geprüfte Auszug.\n\n${extract}`;
  }
  const warn = c.invalid.length ? `\n\n> Hinweis: ungültige Quellenverweise ignoriert: ${c.invalid.map((x) => `[${x}]`).join(", ")}.` : "";
  return `## Antwort (KI, ${model})\n\n${answer.trim()}${warn}\n\n---\n\n${extract}`;
}

export interface Invocation { cmd: string; args: string[]; shell: boolean }

/** Der Prompt geht immer über stdin, nie als Argument (Länge, Quoting). Windows-Shims (.cmd/.bat) brauchen eine Shell. */
export function claudeInvocation(exe: string, model: string): Invocation {
  const base = ["-p", "--model", model, "--no-session-persistence"];
  if (/\.(cmd|bat)$/i.test(exe)) return { cmd: `"${exe}" ${base.join(" ")}`, args: [], shell: true };
  return { cmd: exe, args: base, shell: false };
}

export function runCli(inv: Invocation, input: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(inv.cmd, inv.args, { cwd: os.tmpdir(), shell: inv.shell, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "", err = "", done = false;
    const finish = (f: () => void) => { if (!done) { done = true; clearTimeout(timer); f(); } };
    const timer = setTimeout(() => { child.kill(); finish(() => reject(new Error(`Zeitüberschreitung nach ${Math.round(timeoutMs / 1000)} s`))); }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => finish(() => reject(e)));
    child.on("close", (code) => finish(() => (code === 0 ? resolve(out) : reject(new Error(`Claude CLI endete mit Code ${code}: ${err.trim().slice(0, 200)}`)))));
    child.stdin.on("error", () => { /* Prozess beendet vor dem Schreiben */ });
    child.stdin.end(input);
  });
}

export async function askClaude(exe: string, model: string, question: string, sources: { path: string; text: string }[], timeoutMs = 120000): Promise<string> {
  return runCli(claudeInvocation(exe, model), buildPrompt(question, sources), timeoutMs);
}
