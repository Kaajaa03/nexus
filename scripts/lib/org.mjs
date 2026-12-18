// Plant eine Paperclip-Organisation aus einem Template: validiert und ordnet Eltern vor Kinder.
// fullAccess (Template-Ebene): true = Agents laufen mit --dangerously-skip-permissions, alle
// Werkzeuge ohne Rückfrage (Nutzer-Entscheidung 2026-11-27). Die allowedTools bleiben als
// Fallback dokumentiert und greifen, wenn fullAccess fehlt oder false ist.
export const ROLES = ["ceo", "cto", "cmo", "cfo", "security", "engineer", "designer", "pm", "qa", "devops", "researcher", "general"];

// Claude-Werkzeuge, die ein Agent per --allowedTools ohne Rückfrage nutzen darf.
// Nacktes Bash ist bewusst nicht enthalten (Karte 05, Sicherheit); nur
// eingeschränkte Muster wie Bash(ls:*) sind zulässig.
export const KNOWN_TOOLS = ["Read", "Grep", "Glob", "Edit", "Write", "WebSearch", "WebFetch"];
const BASH_SCOPED = /^Bash\(.+\)$/;

function checkAllowedTools(a) {
  if (a.allowedTools === undefined) return;
  if (!Array.isArray(a.allowedTools) || a.allowedTools.some((t) => typeof t !== "string"))
    throw new Error(`allowedTools bei ${a.name} muss eine String-Liste sein`);
  for (const tool of a.allowedTools) {
    if (KNOWN_TOOLS.includes(tool)) continue;
    if (BASH_SCOPED.test(tool)) continue;
    if (tool === "Bash") throw new Error(`Nacktes "Bash" ist nicht erlaubt bei ${a.name}: nur eingeschränkte Muster wie Bash(ls:*)`);
    throw new Error(`Unbekanntes Werkzeug "${tool}" bei ${a.name}; erlaubt sind ${KNOWN_TOOLS.join(", ")} oder Bash(muster)`);
  }
}

export function planOrg(t) {
  if (t?.fullAccess !== undefined && typeof t.fullAccess !== "boolean") throw new Error("fullAccess muss true oder false sein");
  const agents = t?.agents ?? [];
  const byName = new Map();
  for (const a of agents) {
    if (byName.has(a.name)) throw new Error(`Agent doppelt im Template: ${a.name}`);
    if (!ROLES.includes(a.role)) throw new Error(`Ungültige Rolle "${a.role}" bei ${a.name}`);
    checkAllowedTools(a);
    byName.set(a.name, a);
  }
  for (const a of agents) if (a.reportsTo && !byName.has(a.reportsTo)) throw new Error(`${a.name} berichtet an unbekannten Agent: ${a.reportsTo}`);
  const out = [];
  const state = new Map();
  const visit = (a) => {
    if (state.get(a.name) === 2) return;
    if (state.get(a.name) === 1) throw new Error(`Zyklus in der Hierarchie bei ${a.name}`);
    state.set(a.name, 1);
    if (a.reportsTo) visit(byName.get(a.reportsTo));
    state.set(a.name, 2);
    out.push(a);
  };
  agents.forEach(visit);
  return out;
}
