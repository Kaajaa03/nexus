/** Reine Logik der Automationen-Canvas (Aufgabe 17f16dfc / NEX-52): Knoten, Kanten,
 *  automatisches Layout für bestehende (lineare) Abläufe, Neuanordnung der Hauptschritte
 *  per Drag. Ohne React — getestet in server/src/auto-flow.test.ts, wie cmdline.ts. */

export type CanvasStepType = "ask" | "task" | "approve" | "note" | "issue" | "work" | "condition";
export type CanvasCondType = "notizGefunden" | "antwortEnthält" | "letzterSchrittFehlgeschlagen";
export type CanvasCond = { type: CanvasCondType; path?: string; text?: string };
export interface CanvasStep {
  type: CanvasStepType;
  question?: string; title?: string; path?: string; template?: string;
  agent?: string; description?: string; message?: string; retries?: number; cwd?: string;
  wenn?: CanvasCond; dann?: CanvasStep[]; sonst?: CanvasStep[];
}

export const STEP_LABEL: Record<CanvasStepType, string> = {
  ask: "Frage ans Vault", task: "Aufgabe anlegen", approve: "Freigabe",
  note: "Notiz schreiben", issue: "Agent beauftragen", work: "Lokaler Agent", condition: "Bedingung",
};
export const COND_LABEL: Record<CanvasCondType, string> = {
  notizGefunden: "Notiz gefunden", antwortEnthält: "Antwort enthält", letzterSchrittFehlgeschlagen: "letzter Schritt fehlgeschlagen",
};

/** Kurze Belegung für die Karte: was der Schritt konkret tut. */
export function stepSum(s: CanvasStep): string {
  switch (s.type) {
    case "ask": return s.question ?? "";
    case "task": return s.title ?? "";
    case "approve": return s.message ?? "";
    case "note": return s.path ?? "";
    case "issue": return [s.agent, s.title].filter(Boolean).join(" · ");
    case "work": return [s.agent || "automatisch", s.title].filter(Boolean).join(" · ");
    case "condition": return condSum(s.wenn);
  }
}
function condSum(w?: CanvasCond): string {
  if (!w) return "";
  if (w.type === "notizGefunden") return w.path ?? "";
  if (w.type === "antwortEnthält") return w.text ? `„${w.text}“` : "";
  return COND_LABEL[w.type];
}

export type CanvasKind = "trig" | "step" | "dann" | "sonst" | "end";
export interface CanvasNode {
  id: string;
  kind: CanvasKind;
  label: string;
  sum: string;
  main?: number; // Hauptschritt-Index (Knoten „s<i>")
  cond?: number; // Zweig: Index des Bedingungs-Schritts
  j?: number;    // Zweig: Position im Zweig
  step?: CanvasStep;
}
export interface CanvasEdge { id: string; source: string; target: string; label?: string; cls?: string }
export type Pos = { x: number; y: number };
export interface CanvasGraph { nodes: CanvasNode[]; edges: CanvasEdge[]; layout: Record<string, Pos>; sig: string }

/** Knotenmaß fürs Layout (die Karte selbst wächst mit Inhalt; diese Werte reichen fürs Arrangement). */
export const NODE_W = 240;
export const NODE_H = 64;
const MAIN_X = 280;
const GAP_Y = 36;
const BRANCH_GAP_Y = 24;
const BRANCH_X = 210;

/** Baut Knoten, Kanten und das automatische Layout: Hauptschritte vertikal in einer Spalte,
 *  Dann-Zweig links, Sonst-Zweig rechts, beide laufen wieder in den nächsten Hauptschritt (oder Ende). */
export function buildCanvas(steps: CanvasStep[], trigSum = "", endSum = ""): CanvasGraph {
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  const layout: Record<string, Pos> = {};

  nodes.push({ id: "trig", kind: "trig", label: "Auslöser", sum: trigSum });
  layout.trig = { x: MAIN_X, y: 0 };
  let y = NODE_H + GAP_Y;

  /** Kante des letzten Knotens der Kette zum nächsten Ziel (Hauptschritt oder Ende). */
  let lastMain = "trig";
  let prevBranches = false; // vorheriger Schritt ist eine Bedingung mit Zweigen: kein direkter Hauptkanten-Sprung
  steps.forEach((s, i) => {
    const id = `s${i}`;
    nodes.push({ id, kind: "step", label: `${i + 1} · ${STEP_LABEL[s.type]}`, sum: stepSum(s), main: i, step: s });
    layout[id] = { x: MAIN_X, y };
    if (!prevBranches) edges.push({ id: `e-${lastMain}-${id}`, source: lastMain, target: id });
    lastMain = id;
    y += NODE_H + GAP_Y;

    if (s.type === "condition") {
      const branchTop = y;
      let maxLen = 0;
      (["dann", "sonst"] as const).forEach((zw) => {
        const branch = s[zw] ?? [];
        maxLen = Math.max(maxLen, branch.length);
        const bx = zw === "dann" ? MAIN_X - BRANCH_X : MAIN_X + BRANCH_X;
        branch.forEach((b, j) => {
          const bid = `${id}:${zw === "dann" ? "d" : "s"}${j}`;
          nodes.push({ id: bid, kind: zw, label: STEP_LABEL[b.type], sum: stepSum(b), cond: i, j, step: b });
          layout[bid] = { x: bx, y: branchTop + j * (NODE_H + BRANCH_GAP_Y) };
          if (j === 0) edges.push({ id: `e-${id}-${bid}`, source: id, target: bid, label: zw, cls: `au-e-${zw}` });
          else edges.push({ id: `e-${id}:${zw === "dann" ? "d" : "s"}${j - 1}-${bid}`, source: `${id}:${zw === "dann" ? "d" : "s"}${j - 1}`, target: bid });
        });
      });
      y = branchTop + maxLen * (NODE_H + BRANCH_GAP_Y);
      prevBranches = maxLen > 0;
    } else {
      prevBranches = false;
    }
  });

  nodes.push({ id: "end", kind: "end", label: "Ende", sum: endSum });
  layout.end = { x: MAIN_X, y };
  if (!prevBranches) edges.push({ id: `e-${lastMain}-end`, source: lastMain, target: "end" });

  // Zweig-Schlusskanten: letzter Zweigknoten je Zweig → nächster Hauptschritt bzw. Ende.
  steps.forEach((s, i) => {
    if (s.type !== "condition") return;
    const next = steps.length > i + 1 ? `s${i + 1}` : "end";
    (["dann", "sonst"] as const).forEach((zw) => {
      const branch = s[zw] ?? [];
      if (branch.length === 0) return;
      const lastId = `s${i}:${zw === "dann" ? "d" : "s"}${branch.length - 1}`;
      edges.push({ id: `e-${lastId}-${next}`, source: lastId, target: next, cls: `au-e-${zw}` });
    });
  });

  // Struktur-Signatur: nur Typen und Zweiglängen — Textänderungen im Formular verwerfen das Arrangement nicht.
  const sig = JSON.stringify([
    steps.map((s) => [s.type, (s.dann ?? []).map((b) => b.type), (s.sonst ?? []).map((b) => b.type)]),
  ]);

  return { nodes, edges, layout, sig };
}

/** Drag hat die Hauptschritte neu angeordnet: neue Reihenfolge nach y-Position der Knoten. */
export function reorderMain(steps: CanvasStep[], pos: Record<string, Pos>): CanvasStep[] {
  const order = steps.map((_, i) => i).sort((a, b) => (pos[`s${a}`]?.y ?? a * 100) - (pos[`s${b}`]?.y ?? b * 100));
  return order.map((i) => steps[i]);
}

/** Haben sich die Schritte inhaltlich geändert (für onReorder, um unnötige Draft-Schreibvorgänge zu vermeiden)? */
export function sameSteps(a: CanvasStep[], b: CanvasStep[]): boolean {
  return a.length === b.length && a.every((s, i) => s === b[i]);
}
