// Reine Prüf-Funktionen für `npm run doctor`. Jede liefert { id, level: "ok"|"warn"|"fail", message }.
import fs from "node:fs";
import net from "node:net";

const mk = (id, level, message) => ({ id, level, message });

export function checkNode(version) {
  const major = Number(String(version).replace(/^v/, "").split(".")[0]);
  return major >= 24
    ? mk("node", "ok", `Node ${version}`)
    : mk("node", "fail", `Node ${version} ist zu alt, benötigt wird >= 24 (https://nodejs.org)`);
}

function hasMarkdown(dir, depth = 0) {
  if (depth > 3) return false;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    if (e.isFile() && e.name.endsWith(".md")) return true;
    if (e.isDirectory() && hasMarkdown(`${dir}/${e.name}`, depth + 1)) return true;
  }
  return false;
}

export function checkVault(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return mk("vault", "fail", `Vault-Ordner fehlt: ${dir}`);
  return hasMarkdown(dir) ? mk("vault", "ok", dir) : mk("vault", "warn", `Vault enthält keine .md-Notizen: ${dir}`);
}

export function checkClaude(exe, runAuthStatus) {
  if (!exe) return mk("claude", "warn", "Claude CLI nicht gefunden (optional; Vault-Recherche läuft ohne KI)");
  try {
    return runAuthStatus(exe).loggedIn
      ? mk("claude", "ok", `${exe}, angemeldet`)
      : mk("claude", "warn", `${exe} ist nicht angemeldet (claude auth login)`);
  } catch (e) {
    return mk("claude", "warn", `claude auth status nicht lesbar: ${e.message}`);
  }
}

export async function checkPaperclip(url, fetchFn = fetch) {
  try {
    const r = await fetchFn(url);
    return r.ok || r.status < 500 ? mk("paperclip", "ok", `${url} erreichbar`) : mk("paperclip", "warn", `${url} antwortet mit ${r.status}`);
  } catch {
    return mk("paperclip", "warn", `${url} nicht erreichbar (optional)`);
  }
}

export function checkPort(port, label) {
  return new Promise((resolve) => {
    const s = net.createConnection({ port, host: "127.0.0.1" });
    s.once("connect", () => { s.destroy(); resolve(mk(`port-${label}`, "warn", `Port ${port} (${label}) ist belegt`)); });
    s.once("error", (err) => {
      if (err.code === "EACCES" || err.code === "EPERM") {
        resolve(mk(`port-${label}`, "warn", `Port ${port} (${label}) blockiert (Zugriff verweigert, z. B. Windows-Portausschluss: netsh interface ipv4 show excludedportrange protocol=tcp)`));
      } else {
        resolve(mk(`port-${label}`, "ok", `Port ${port} (${label}) frei`));
      }
    });
  });
}
