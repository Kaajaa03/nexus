// JSON-Speicher für NEXUS-eigene Daten (server/data): Windows-sicher Lesen und Schreiben.
// Geteilt von Runs, Wissen-Einstellungen und weiteren Stores.
import fs from "node:fs";
import path from "node:path";

/**
 * Liest eine JSON-Datei des Speichers. Fehlt sie: null (frischer Start). Ist sie da, aber nicht lesbar
 * (unter Windows z. B. kurz gesperrt, während ein alter Prozess beim Neustart noch schreibt): kurz erneut versuchen.
 * Bleibt sie unlesbar, wird sie als `<name>.defekt-<zeit>` beiseitegelegt statt beim nächsten Speichern
 * stillschweigend mit einer leeren Liste überschrieben zu werden.
 */
export function readStore<T>(file: string, tries = 5): T | null {
  if (!fs.existsSync(file)) return null;
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return JSON.parse(fs.readFileSync(file, "utf8")) as T; } catch (e) {
      last = e;
      const until = Date.now() + 40 * (i + 1); while (Date.now() < until) { /* kurz warten, nur beim Start */ }
    }
  }
  const aside = `${file}.defekt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  try { fs.copyFileSync(file, aside); } catch { /* Kopie nicht möglich: Original bleibt trotzdem unangetastet bis zum nächsten Speichern */ }
  console.error(`[nexus] ${path.basename(file)} nicht lesbar (${String(last)}); Kopie: ${aside}`);
  return null;
}

/** Schreibt eine JSON-Datei des Speichers (tmp → rename). Windows: rename-Ersatz kann dauerhaft
 *  EPERM liefern (Filter-Treiber hält die Zieldatei fest), während Öffnen und Kopieren gelingen —
 *  kurz wiederholen, dann per Kopie austauschen (vgl. b922d98). */
export function writeStore(dst: string, value: unknown) {
  const t = dst + ".tmp";
  fs.writeFileSync(t, JSON.stringify(value, null, 1));
  for (let i = 0; i < 3; i++) {
    try { fs.renameSync(t, dst); return; } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "EPERM" && code !== "EACCES") throw e;
      if (i === 0) console.warn(`[nexus] persist: ${path.basename(dst)} rename abgewehrt (${code}), weiche auf Kopie aus …`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120);
    }
  }
  fs.copyFileSync(t, dst);
  fs.unlinkSync(t);
}
