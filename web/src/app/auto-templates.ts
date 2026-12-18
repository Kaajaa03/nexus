// Vorlagen-Galerie der Automationen: nur Schritt-Typen, die die Engine kann (server/src/automations.ts). Rein, getestet in server/src/automations.test.ts.
// Fragen sind auf die extraktive Vault-Recherche zugeschnitten (server/src/research.ts): Ein Ordnername im Fragetext grenzt den Umfang ein,
// Begriffe wie „offen/Blocker/Risiko“ schalten die Erkennung offener Punkte ein. Bedingungs-Marker („antwortEnthält“) zielen auf die
// deterministischen Fallback-Sätze des Rechercheberichts — zuverlässig, weil die Recherche ohne KI arbeitet und nichts interpretiert.
export type TplBedingung =
  | { type: "notizGefunden"; path: string }
  | { type: "antwortEnthält"; text: string }
  | { type: "letzterSchrittFehlgeschlagen" };
export type TplStep = {
  type: "ask" | "task" | "approve" | "note" | "issue" | "work" | "condition";
  question?: string; title?: string; path?: string; template?: string; agent?: string; description?: string; message?: string; retries?: number; cwd?: string;
  wenn?: TplBedingung; dann?: TplStep[]; sonst?: TplStep[];
};
export type TplTrigger = { type: "manual" } | { type: "interval"; everyMinutes: number } | { type: "daily"; at: string } | { type: "webhook" };
export interface AutoTemplate { id: string; name: string; blurb: string; trigger: TplTrigger; steps: TplStep[] }

// Fallback-Satz des Rechercheberichts, wenn keine offenen Punkte gefunden wurden — Marker für die „Sonst“-Zweige.
const KEINE_OFFENEN = "Keine offenen Punkte in den gelesenen Notizen erkannt.";

export const AUTO_TEMPLATES: AutoTemplate[] = [
  {
    id: "morgenbriefing", name: "Morgenbriefing", blurb: "Frage, Freigabe, Notiz · täglich 08:30", trigger: { type: "daily", at: "08:30" },
    steps: [
      { type: "ask", question: "Was hat sich zuletzt geändert und was ist offen?", retries: 1 },
      { type: "approve", message: "Briefing als Notiz ablegen?" },
      { type: "note", path: "Briefings/{{date}} Briefing.md", template: "# Briefing {{date}}\n\n{{answer}}\n\nQuellen: {{sources}}\n" },
    ],
  },
  {
    id: "wochenrueckblick", name: "Wochenrückblick Vault", blurb: "Frage, Freigabe, Notiz · manuell", trigger: { type: "manual" },
    steps: [
      { type: "ask", question: "Was hat sich in dieser Woche im Vault geändert, welche Entscheidungen fielen und was ist noch offen?", retries: 1 },
      { type: "approve", message: "Wochenrückblick als Notiz ablegen?" },
      { type: "note", path: "Rückblicke/{{date}} Wochenrückblick.md", template: "# Wochenrückblick {{date}}\n\n{{answer}}\n\nQuellen: {{sources}}\n" },
    ],
  },
  {
    id: "offene-punkte", name: "Offene Punkte als Aufgabe", blurb: "Frage, Freigabe, Aufgabe · manuell", trigger: { type: "manual" },
    steps: [
      { type: "ask", question: "Welche offenen Punkte und nächsten Schritte stehen in den Projektnotizen?", retries: 1 },
      { type: "approve", message: "Aufgabe zu den offenen Punkten anlegen?" },
      { type: "task", title: "Offene Punkte prüfen {{date}}" },
    ],
  },
  {
    // Wächter-Prinzip: Der Freigabe-Schritt steht vor der Bedingung, weil Schreibendes nur nach Freigabe laufen darf —
    // auch im Zweig. Die Freigabe dient zugleich als „Befund gesehen“: der Verlauf zeigt die Antwort, bevor entschieden wird.
    id: "inbox-triage", name: "Inbox-Triage", blurb: "Frage, Freigabe, Aufgabe nur bei Treffern · täglich 09:00", trigger: { type: "daily", at: "09:00" },
    steps: [
      { type: "ask", question: "Inbox: Welche Notizen liegen in der Inbox und welche offenen Punkte, Probleme oder Aufgaben stehen in ihnen?", retries: 1 },
      { type: "approve", message: "Sortier-Aufgabe anlegen, falls die Recherche offene Punkte gefunden hat?" },
      { type: "condition", wenn: { type: "antwortEnthält", text: KEINE_OFFENEN }, dann: [], sonst: [{ type: "task", title: "Inbox sortieren {{date}}" }] },
    ],
  },
  {
    id: "agenten-tagesauftrag", name: "Agenten-Tagesauftrag NEXUS", blurb: "Frage, Freigabe, Agent-Auftrag · täglich 08:00", trigger: { type: "daily", at: "08:00" },
    steps: [
      { type: "ask", question: "NEXUS: Was sind die wichtigsten offenen Punkte, Blocker und nächsten Schritte im Projekt?", retries: 1 },
      { type: "approve", message: "Tagesauftrag an den Agent Researcher schicken?" },
      {
        type: "issue", agent: "Researcher", title: "Tagesauftrag NEXUS {{date}}",
        description: "Lies im Obsidian-Vault nach (Pfad in nexus.config.json, Schlüssel vault). Ausgangslage aus der Recherche:\n\n{{answer}}\n\nPrüfe die genannten offenen Punkte, arbeite den wichtigsten ab und lege dein Ergebnis als Notiz im Vault ab. Melde Blocker als Kommentar an dein Issue.\n\nQuellen: {{sources}}",
      },
    ],
  },
  {
    id: "blocker-waechter", name: "Blocker-Wächter NEXUS", blurb: "Frage, Freigabe, Aufgabe nur bei Blockern · alle 24 h", trigger: { type: "interval", everyMinutes: 1440 },
    steps: [
      { type: "ask", question: "NEXUS: Gibt es Blocker, Risiken oder ungeklärte Probleme im Projekt? Liste die offenen Punkte mit Quelle.", retries: 1 },
      { type: "approve", message: "Nachfassen als Aufgabe anlegen, falls Blocker gefunden wurden?" },
      { type: "condition", wenn: { type: "antwortEnthält", text: KEINE_OFFENEN }, dann: [], sonst: [{ type: "task", title: "Blocker im Projekt NEXUS klären {{date}}" }] },
    ],
  },
  {
    id: "tagesabschluss", name: "Tagesabschluss ins Zeiterfassung", blurb: "Frage, Freigabe, Notiz · täglich 17:15", trigger: { type: "daily", at: "17:15" },
    steps: [
      { type: "ask", question: "Was wurde heute geändert und welche offenen Punkte sind im Vault übrig geblieben?", retries: 1 },
      { type: "approve", message: "Tagesabschluss als Notiz im Ordner Zeiterfassung ablegen?" },
      { type: "note", path: "Zeiterfassung/{{date}} Tagesabschluss.md", template: "# Tagesabschluss {{date}}\n\n{{answer}}\n\nQuellen: {{sources}}\n" },
    ],
  },
  {
    // Zeigt die Fehlerbehandlung: Schlägt die Recherche auch nach Wiederholungen fehl, nimmt der Fallback-Zweig
    // „letzterSchrittFehlgeschlagen“ die Meldung als Aufgabe; sonst landet das Ergebnis als Notiz im Vault.
    id: "recherche-fallback", name: "Recherche mit Fallback", blurb: "Frage, Freigabe, Notiz oder Aufgabe · alle 12 h", trigger: { type: "interval", everyMinutes: 720 },
    steps: [
      { type: "ask", question: "Was hat sich im Vault zuletzt geändert und welche offenen Punkte sind neu dazugekommen?", retries: 2 },
      { type: "approve", message: "Ergebnis als Recherche-Notiz ablegen? (Bei fehlgeschlagener Recherche wird stattdessen eine Aufgabe angelegt.)" },
      {
        type: "condition", wenn: { type: "letzterSchrittFehlgeschlagen" },
        dann: [{ type: "task", title: "Automatische Recherche fehlgeschlagen {{date}} — Vault-Anbindung prüfen" }],
        sonst: [{ type: "note", path: "Briefings/{{date}} Recherche.md", template: "# Recherche {{date}}\n\n{{answer}}\n\nQuellen: {{sources}}\n" }],
      },
    ],
  },
  {
    id: "workflows-review", name: "Workflow-Review-Mahner", blurb: "Frage, Freigabe, Aufgabe nur bei Treffern · wöchentlich", trigger: { type: "interval", everyMinutes: 10080 },
    steps: [
      { type: "ask", question: "Workflows: Welche Workflow-Notizen enthalten offene Punkte oder sind noch Entwurf und müssen geprüft werden?", retries: 1 },
      { type: "approve", message: "Review-Liste als Aufgabe anlegen, falls etwas überfällig ist?" },
      { type: "condition", wenn: { type: "antwortEnthält", text: KEINE_OFFENEN }, dann: [], sonst: [{ type: "task", title: "Workflow-Notizen reviewen {{date}}" }] },
    ],
  },
  {
    id: "medistar-meeting", name: "MEDISTAR-Meeting-Vorbereitung", blurb: "Frage, Freigabe, Notiz · manuell", trigger: { type: "manual" },
    steps: [
      { type: "ask", question: "MEDISTAR: Welche offenen Punkte, Entscheidungen und letzten Änderungen betreffen das Projekt? Fasse für das nächste Meeting zusammen.", retries: 1 },
      { type: "approve", message: "Vorbereitung als Notiz im Projektordner ablegen?" },
      { type: "note", path: "Projekte/MEDISTAR/{{date}} Meeting-Vorbereitung.md", template: "# Meeting-Vorbereitung MEDISTAR {{date}}\n\n{{answer}}\n\nQuellen: {{sources}}\n" },
    ],
  },
  {
    id: "lokaler-agent-tagesauftrag", name: "Lokaler Agent: Tagesauftrag", blurb: "Frage, Freigabe, lokaler Agent · täglich 08:30", trigger: { type: "daily", at: "08:30" },
    steps: [
      { type: "ask", question: "Welche offenen Punkte und nächsten Schritte stehen in meinen Projekten?", retries: 1 },
      { type: "approve", message: "Den wichtigsten Punkt an einen lokalen Agent geben?" },
      { type: "work", title: "Tagesauftrag {{date}}", description: "Ausgangslage aus dem Vault:\n\n{{answer}}\n\nArbeite den wichtigsten Punkt ab. Quellen: {{sources}}" },
    ],
  },
  {
    // Skills sind lokal installiert; die Vorlage ist statisch. Fehlt der Skill, kann der Agent ihn nicht nutzen und meldet das im Ergebnis.
    id: "vault-lint-woechentlich", name: "Vault-Lint wöchentlich", blurb: "Freigabe, lokaler Agent mit Skill brain-lint (muss installiert sein) · wöchentlich", trigger: { type: "interval", everyMinutes: 10080 },
    steps: [
      { type: "approve", message: "Vault-Lint mit dem Skill brain-lint durch einen lokalen Agent laufen lassen?" },
      { type: "work", title: "Vault-Lint {{date}}", description: "Nutze den Skill „brain-lint“. Prüfe den Vault auf kaputte Links, fehlendes Frontmatter und verwaiste Notizen und berichte kurz, was du gefunden hast." },
    ],
  },
  {
    id: "inbox-verarbeiten", name: "Inbox verarbeiten", blurb: "Freigabe, lokaler Agent mit Skill brain-ingest (muss installiert sein) · manuell", trigger: { type: "manual" },
    steps: [
      { type: "approve", message: "Die Inbox mit dem Skill brain-ingest durch einen lokalen Agent verarbeiten lassen?" },
      { type: "work", title: "Inbox verarbeiten {{date}}", description: "Nutze den Skill „brain-ingest“. Verarbeite das Rohmaterial in der Inbox zu verlinkten Notizen und berichte kurz, was entstanden ist." },
    ],
  },
  {
    id: "webhook-anstoss", name: "Externer Anstoß per Webhook", blurb: "Frage, Freigabe, Notiz · per Webhook", trigger: { type: "webhook" },
    steps: [
      { type: "ask", question: "Was ist aktuell offen und dringend im Vault? Nenne offene Punkte und zuletzt geänderte Notizen.", retries: 1 },
      { type: "approve", message: "Stand als Notiz ablegen?" },
      { type: "note", path: "Briefings/{{date}} Webhook-Notiz.md", template: "# Webhook-Anstoß {{date}}\n\n{{answer}}\n\nQuellen: {{sources}}\n" },
    ],
  },
];
