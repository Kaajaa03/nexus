import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export async function waitForHttp(url, timeoutMs, fetchFn = fetch) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { await fetchFn(url); return true; } catch { await new Promise((r) => setTimeout(r, 150)); }
  }
  return false;
}

export function ensureConfig(root) {
  const target = path.join(root, "nexus.config.json");
  if (fs.existsSync(target)) return "exists";
  const template = path.join(root, "nexus.config.example.json");
  if (!fs.existsSync(template)) {
    throw new Error(`Vorlage nexus.config.example.json fehlt im Projekt (${root}). git checkout -- nexus.config.example.json ausführen oder die Datei wiederherstellen.`);
  }
  fs.copyFileSync(template, target);
  return "created";
}

export function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else { try { process.kill(-child.pid); } catch { child.kill(); } }
}
