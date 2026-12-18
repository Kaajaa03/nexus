import { useEffect, useMemo, useRef, useState } from "react";
import { Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeChangeset, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./np-aucanvas.css";
import { buildCanvas, reorderMain, sameSteps, type CanvasNode, type CanvasStep, type Pos } from "./auto-flow";

type AuData = { n: CanvasNode; off: boolean; cur: boolean };

/** Karte im Nachleuchtplan-Look: Baustein wie in der Halle, mit Handle oben (Ziel) und unten (Quelle). */
function AuNode({ data }: NodeProps) {
  const { n, off, cur } = data as unknown as AuData;
  return (
    <div className={`au-fnode ${n.kind}${off ? " off" : ""}${cur ? " cur" : ""}`}>
      <Handle type="target" position={Position.Top} />
      <b>{n.label}</b>
      {n.sum && <span>{n.sum}</span>}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { au: AuNode };
const dragableMain = /^s\d+$/;

/** NEX-78: fitView nach Mount (ohne Animation) — die fitView-Prop läuft vor der
 *  Größenmessung des Viewports und kann alle Knoten off-viewport lassen
 *  (E2E „element is not visible“ beim Klick auf den Bedingungsknoten).
 *  NEX-77: Zweiter Fit, wenn die Bounds breiter als hoch sind (Dann/Sonst links+rechts):
 *  Der erste Fit wird am Component-minZoom geklemmt; deshalb steht minZoom auf 0.1,
 *  der zweite Fit passt die volle Breite in den Viewport (Klicks ohne force möglich). */
function FitViewOnMount({ all }: { all: string[] }) {
  const { fitView, getNodesBounds } = useReactFlow();
  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: 0.15, duration: 0 }), 100);
    const t2 = setTimeout(() => {
      const { width, height } = getNodesBounds(all);
      // Zweiglayout (Dann+Sonst) ist breit → der erste fitView wird am Component-minZoom
      // (0.4) geklemmt und Knoten ragen seitlich aus dem Viewport (E2E-Klick „not visible").
      // xyflow 13 ignoriert ein per-call minZoom im fitView — daher steht das Component-
      // minZoom auf 0.1 und der zweite Fit zoomt die volle Breite hinein.
      if (width > height * 1.25) void fitView({ padding: 0.15, duration: 0 });
    }, 1800);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [fitView, getNodesBounds, all]);
  return null;
}

/** Canvas der Automationen: Knoten je Schritt, Kanten = Reihenfolge bzw. Dann/Sonst-Zweige.
 *  Drag ordnet die Hauptschritte neu (semantisch, nicht nur optisch); Klick wählt den Schritt. */
export default function AutoCanvas({ steps, trigSum, offFor, sel, onSelect, onReorder }: {
  steps: CanvasStep[];
  trigSum: string;
  offFor: (n: CanvasNode) => boolean;
  sel: number | null;
  onSelect: (n: CanvasNode) => void;
  onReorder: (steps: CanvasStep[]) => void;
}) {
  const graph = useMemo(() => buildCanvas(steps, trigSum), [steps, trigSum]);
  const nodeIds = useMemo(() => graph.nodes.map((n) => n.id), [graph]);

  // Positionen sind Sitzungszustand: Automatisches Layout bei Strukturwechsel, Drag verschiebt frei.
  const posRef = useRef<Record<string, Pos>>(graph.layout);
  const [, bump] = useState(0);
  const sigRef = useRef(graph.sig);
  useEffect(() => {
    if (sigRef.current !== graph.sig) {
      sigRef.current = graph.sig;
      posRef.current = graph.layout;
      bump((b) => b + 1);
    }
  }, [graph]);

  // Gemessene Knotengrößen behalten: AutoCanvas baut bei jedem Render neue Node-Objekte
  // (ohne `measured`) — xyflow 13 adoptiert beim Re-Render die Messung nur, wenn wir sie
  // selbst weiterreichen, sonst bleiben Knoten „unmesst“ und xyflow blendet sie aus.
  const measuredRef = useRef<Record<string, { width: number; height: number }>>({});

  const nodes: Node[] = graph.nodes.map((n) => {
    const m = measuredRef.current[n.id];
    return {
      id: n.id,
      type: "au" as const,
      position: posRef.current[n.id] ?? graph.layout[n.id],
      draggable: n.kind === "step",
      measured: m ? { width: m.width, height: m.height } : undefined,
      data: { n, off: offFor(n), cur: n.main !== undefined && n.main === sel } as unknown as Record<string, unknown>,
    };
  });
  const edges: Edge[] = graph.edges.map((e) => ({
    id: e.id, source: e.source, target: e.target, label: e.label, className: e.cls, type: "smoothstep",
  }));

  const onNodesChange = (chs: NodeChangeset) => {
    let dirty = false;
    for (const c of chs.getByType("dimensions")) {
      if (c.dimensions) {
        measuredRef.current = { ...measuredRef.current, [c.id]: c.dimensions };
        dirty = true;
      }
    }
    const moved = chs.getByType("position").filter((c) => c.position);
    for (const c of moved) {
      posRef.current = { ...posRef.current, [c.id]: c.position! };
      dirty = true;
    }
    if (dirty) bump((b) => b + 1);
  };
  const onDragStop = (_e: unknown, node: Node) => {
    if (!dragableMain.test(node.id)) return;
    const ordered = reorderMain(steps, posRef.current);
    if (!sameSteps(ordered, steps)) onReorder(ordered);
  };

  return (
    <ReactFlowProvider>
      <div className="au-canvas" aria-label="Ablauf-Canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onNodeDragStop={onDragStop}
          onNodeClick={(_, node) => onSelect((node.data as unknown as AuData).n)}
          fitView
          fitViewOptions={{ padding: 0.15 }}
          minZoom={0.1}
          maxZoom={1.4}
          zoomOnScroll={false}
          preventScrolling={false}
          nodesConnectable={false}
          // NEX-78: Knoten waren nicht klickbar („element is not visible“ im E2E) — Auswahl reaktiviert,
          // Klick-Handling bleibt bei onNodeClick; Drag war ohnehin schon aktiv (draggable je Knoten).
          elementsSelectable
        >
          <FitViewOnMount all={nodeIds} />
        </ReactFlow>
      </div>
      <p className="lab dim au-canvas-hint">Ziehen ordnet die Reihenfolge, Klick öffnet den Schritt-Editor.</p>
    </ReactFlowProvider>
  );
}
