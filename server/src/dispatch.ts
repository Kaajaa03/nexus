/** Automatische Agentenwahl für Aufgaben: Schlüsselwörter im Titel → passender Agent. Rein lokal, ohne Modellaufruf. */

const RULES: [RegExp, string][] = [
  [/test|e2e|reproduz/i, "Tester"],
  [/review/i, "Reviewer"],
  [/sicherheits|security|secret|injection|schwachstelle/i, "Security"],
  [/dokument|doku\b|readme|anleitung|bericht|zusammenfass/i, "Docs"],
  [/recherch|recherche|quelle[n]? (suchen|finden)|vergleiche|marktdaten|websearch/i, "Researcher"],
  [/vault|notiz|inbox|obsidian|aufräum|verschlagwort|verlink/i, "Brain-Keeper"],
  [/design|\bui\b|oberfläche|layout|bildschirm/i, "Designer"],
  [/architektur|entwurf|risiko|konzept|machbarkeits/i, "Architekt"],
  [/code|implement|bugfix|refactor|feature|baue|programmier|funktion|skript|fehlermeldung/i, "Coder"],
];

export const FALLBACK_AGENT = "Orchestrator";

/** Erste Regel, deren Stichwort im Titel steht; mit `names` nur Regeln, deren Agent es gibt. `keyword` = getroffener Text (klein). */
export function matchRule(title: string, names?: string[]): { agent: string; keyword: string } | null {
  for (const [re, name] of RULES) {
    if (names && !names.includes(name)) continue;
    const m = re.exec(title);
    if (m) return { agent: name, keyword: m[0].toLowerCase() };
  }
  return null;
}

/** Wahl samt Begründung: Agent, auslösendes Stichwort, oder Fallback (Orchestrator, sonst der erste). Ohne Agents: agent=null. */
export function explainRoute(title: string, names: string[]): { agent: string | null; keyword: string | null; fallback: boolean } {
  if (names.length === 0) return { agent: null, keyword: null, fallback: false };
  const m = matchRule(title, names);
  if (m) return { agent: m.agent, keyword: m.keyword, fallback: false };
  return { agent: names.includes(FALLBACK_AGENT) ? FALLBACK_AGENT : names[0], keyword: null, fallback: true };
}

/** Wählt anhand des Titels einen Agentennamen aus den vorhandenen. Fallback: Orchestrator, sonst der erste. */
export function routeAgentName(title: string, names: string[]): string | null {
  return explainRoute(title, names).agent;
}
