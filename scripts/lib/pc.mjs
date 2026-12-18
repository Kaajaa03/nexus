// Startet scripts/paperclip.sh: unter Windows in WSL, sonst direkt mit bash. Das Skript kommt über stdin (kein Pfad-Mapping nötig).
export const COMMANDS = ["setup", "start", "status", "login"];
export function launcher(platform, distro, command, dir) {
  if (!COMMANDS.includes(command)) throw new Error(`Unbekannter Befehl "${command}" (erlaubt: ${COMMANDS.join(", ")})`);
  // dir als Argument statt über die Umgebung: wsl.exe reicht Windows-Env-Variablen nicht nach innen (nur via WSLENV).
  if (platform === "win32") return { cmd: "wsl", args: [...(distro ? ["-d", distro] : []), "-e", "bash", "-s", "--", command, ...(dir ? [dir] : [])] };
  return { cmd: "bash", args: ["-s", "--", command, ...(dir ? [dir] : [])] };
}

/** Für Befehle, die das Terminal brauchen (login): Skript erst ablegen, dann mit echtem stdin ausführen. */
export function interactive(platform, distro, command) {
  if (!COMMANDS.includes(command)) throw new Error(`Unbekannter Befehl "${command}"`);
  const cmd = platform === "win32" ? "wsl" : "bash";
  const pre = platform === "win32" ? [...(distro ? ["-d", distro] : []), "-e", "bash"] : [];
  const dir = '"${NEXUS_PAPERCLIP_DIR:-$HOME/nexus-paperclip}"';
  return {
    install: { cmd, args: [...pre, "-c", `mkdir -p ${dir} && cat > ${dir}/paperclip.sh`] },
    run: { cmd, args: [...pre, "-c", `exec bash ${dir}/paperclip.sh ${command}`] },
  };
}
