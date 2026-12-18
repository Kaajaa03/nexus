import { spawnSync } from "node:child_process";

/** `claude auth status` ausführen. Windows-Shims (.cmd/.bat) brauchen eine Shell (Node >= 20: sonst EINVAL). */
export function authStatus(exe: string): { loggedIn: boolean } {
  const script = /\.(cmd|bat)$/i.test(exe);
  const r = script
    ? spawnSync(`"${exe}" auth status`, { encoding: "utf8", timeout: 15000, shell: true })
    : spawnSync(exe, ["auth", "status"], { encoding: "utf8", timeout: 15000 });
  return JSON.parse(r.stdout || "{}") as { loggedIn: boolean };
}
