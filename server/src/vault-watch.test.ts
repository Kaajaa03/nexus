import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Vault } from "./vault.js";

// NEX-46: Externe Vault-Änderungen werden ohne Neustart erkannt und per SSE gemeldet
// (debounce → Rescan → /api/vault/events). Läuft gegen einen Temp-Vault, nie gegen das echte.
describe("Vault-Dateiwächter mit SSE-Bus", () => {
  let vaultDir: string;
  let vault: Vault;
  let srv: { url: string; close: () => Promise<void> };

  // fs.watch liefert auf WSL-9p-/OneDrive-Mounts keine Events; der Rescan-Ticker
  // (1 s) fängt externe Änderungen dort auf. Latenz-Budget = Ticker + Debounce + Rescan.
  const WATCH_LATENCY = 2500;

  const readSSE = async (url: string, ms: number): Promise<string[]> => {
    const res = await fetch(url, { headers: { Accept: "text/event-stream" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const dec = new TextDecoder();
    const lines: string[] = [];
    const end = Date.now() + ms;
    let abort = false;
    // readWithTimeout: bricht das laufende read() sauber ab (cancel()), wenn die Zeit
    // um ist — kein Promise.race, das ein read() hängen lässt, das beim nächsten read()
    // "stream is locked" wirft. Der Reader wird nur genau einmal gleichzeitig gelesen.
    const readWithTimeout = async (left: number) => {
      if (abort) return { done: true as const, value: undefined as Uint8Array | undefined };
      let to: ReturnType<typeof setTimeout> | null = null;
      const p = reader.read();
      const timeout = new Promise<{ done: true; value?: undefined }>((r) => {
        to = setTimeout(() => r({ done: true }), left);
      });
      const res2 = await Promise.race([p, timeout]);
      if (to) clearTimeout(to);
      if (res2.done && !abort) {
        // Timeout gewonnen: read() läuft noch — sauber abbrechen, sonst lockt es den Reader.
        void reader.cancel().catch(() => { /* schon zu Ende */ });
        abort = true;
      }
      return res2 as { done: boolean; value?: Uint8Array };
    };
    for (;;) {
      const left = end - Date.now();
      if (left <= 0 || abort) break;
      const { done, value } = await readWithTimeout(left);
      if (done) break;
      if (value) for (const l of dec.decode(value, { stream: true }).split("\n")) if (l.startsWith("data:")) lines.push(l.slice(5).trim());
    }
    const rest = dec.decode();
    for (const l of rest.split("\n")) if (l.startsWith("data:")) lines.push(l.slice(5).trim());
    if (!abort) { try { reader.releaseLock(); } catch { /* Stream bereits zu */ } }
    return lines;
  };

  beforeAll(async () => {
    vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-watch-"));
    fs.mkdirSync(path.join(vaultDir, "Notizen"));
    fs.writeFileSync(path.join(vaultDir, "Home.md"), "# Home\n");
    vault = new Vault(vaultDir);
    vault.scan();
    vault.watch();

    // Kleiner Hono-Server mit der SSE-Route, wie in index.ts eingebaut.
    const { Hono } = await import("hono");
    const { streamSSE } = await import("hono/streaming");
    const { serve } = await import("@hono/node-server");
    const app = new Hono();
    app.get("/api/vault/events", (c) =>
      streamSSE(c, async (stream) => {
        const off = vault.onEvent((e) => void stream.writeSSE({ data: JSON.stringify(e) }));
        stream.onAbort(() => off());
        while (!stream.aborted) await stream.sleep(500);
        off();
      }),
    );
    const server = await new Promise<unknown>((res) => {
      const s = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, () => res(s));
    });
    const port = (server as { address: () => { port: number } }).address().port;
    const close = () => new Promise<void>((r) => (server as { close: (cb: () => void) => void }).close(() => r()));
    srv = { url: `http://127.0.0.1:${port}`, close };
  }, 30000);

  afterAll(async () => { vault.unwatch(); await srv?.close(); fs.rmSync(vaultDir, { recursive: true, force: true }); });

  it("meldet externe Änderungen (Neuanlage und Überschreiben) per SSE nach debounce", async () => {
    const stream = readSSE(srv.url + "/api/vault/events", 3000 + WATCH_LATENCY * 2).catch(() => { throw new Error("SSE-Verbindung fehlgeschlagen"); });
    await new Promise((r) => setTimeout(r, 300)); // Verbindung etablieren
    fs.writeFileSync(path.join(vaultDir, "Notizen", "Neu.md"), "# Neu\n");
    await new Promise((r) => setTimeout(r, WATCH_LATENCY));
    // mtime muss sich wirklich ändern (Date-Zeitauflösung): +1 s versetzt, kein bloßer Anhang.
    await new Promise((r) => setTimeout(r, 1100));
    // mtime vor dem write merken, um nach dem Rescan zu prüfen, ob er passiert ist.
    const mtimeBefore = fs.statSync(path.join(vaultDir, "Home.md")).mtimeMs;
    await new Promise((r) => setTimeout(r, 1100)); // Date-Zeitauflösung
    fs.writeFileSync(path.join(vaultDir, "Home.md"), "# Home v2\n");
    // Auf den Rescan für Home.md warten: Ticker (1 s) + Debounce (400 ms) + Rescan.
    await new Promise((r) => setTimeout(r, WATCH_LATENCY));
    const got = await stream;
    // Der Bus liefert Events mit `paths: string[]` (Array), nicht `path: string`.
    const allPaths = got.flatMap((d) => (JSON.parse(d) as { paths?: string[] }).paths ?? []);
    expect(allPaths).toContain("Notizen/Neu.md");
    expect(allPaths).toContain("Home.md");
    expect(vault.notes.has("Notizen/Neu.md")).toBe(true);
    // Der Rescan muss Home.md neu gelesen haben: mtime im Index hat sich geändert.
    const mtimeAfter = vault.notes.get("Home.md")!.mtime;
    expect(mtimeAfter).toBeGreaterThan(mtimeBefore);
  }, 30000);
});
