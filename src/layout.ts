// Sankey layout: positions of nodes and the band of each link. Pure, no Obsidian imports.
import type { Flow, FlowLink, FlowNode } from "./model";

export const NODE_W = 10;
const TOP = 6, BOTTOM = 6, LEFT = 2, MIN_RIGHT = 104, MAX_RIGHT = 220, GAP = 20;

export interface Box {
  x: number;
  y: number;
  h: number;
}

/** What a column stacks: a node, or the lane of a link that passes through on its way to a later column. */
interface Slot extends Box {
  size: number;
  node?: FlowNode;
}

export interface Layout {
  height: number;
  nodes: Map<FlowNode, Box>;
  /** SVG path of each link's band. */
  bands: Map<FlowLink, string>;
}

export function layoutFlow(flow: Flow, W: number, H: number, compare: (a: FlowNode, b: FlowNode) => number): Layout {
  const ncol = Math.max(...flow.nodes.map((n) => n.col)) + 1;
  const slotOf = new Map<FlowNode, Slot>();
  const cols = Array.from({ length: ncol }, (_, c): Slot[] =>
    flow.nodes.filter((n) => n.col === c).sort(compare).map((node) => {
      const slot: Slot = { node, size: node.jobs.length, x: 0, y: 0, h: 0 };
      slotOf.set(node, slot);
      return slot;
    }));

  // A link that skips columns gets a lane in each, below the stage, so it never runs over a node.
  const stops = new Map<FlowLink, Slot[]>();
  for (const l of flow.links) {
    const route = [slotOf.get(l.source)!];
    for (let c = l.source.col + 1; c < l.target.col; c++) {
      const lane: Slot = { size: l.jobs.length, x: 0, y: 0, h: 0 };
      const at = cols[c].findIndex((x) => x.node && x.node.kind !== "stage");
      cols[c].splice(at < 0 ? cols[c].length : at, 0, lane);
      route.push(lane);
    }
    stops.set(l, [...route, slotOf.get(l.target)!]);
  }

  // One vertical scale for all columns; the last column's labels set the right margin.
  const longest = Math.max(...flow.nodes.filter((n) => n.col === ncol - 1).map((n) => n.label.length));
  const right = Math.min(MAX_RIGHT, Math.max(MIN_RIGHT, longest * 8 + 36));
  const gap = Math.min(GAP, H / 2 / Math.max(...cols.map((c) => c.length)));
  const k = Math.min(...cols.map((c) => (H - TOP - BOTTOM - gap * (c.length - 1)) / c.reduce((a, x) => a + x.size, 0)));
  const dx = (W - LEFT - right - NODE_W) / Math.max(1, ncol - 1);
  cols.forEach((slots, c) => {
    let y = TOP;
    for (const x of slots) {
      Object.assign(x, { x: LEFT + c * dx, y, h: Math.max(2, x.size * k) });
      y += x.h + gap;
    }
  });

  // Where each band leaves its source and enters its target, ordered to avoid crossings at the node.
  const from = new Map<FlowLink, number>(), to = new Map<FlowLink, number>();
  for (const [n, slot] of slotOf) {
    let y = slot.y;
    for (const l of [...n.out].sort((a, b) => stops.get(a)![1].y - stops.get(b)![1].y)) { from.set(l, y); y += l.jobs.length * k; }
    y = slot.y;
    for (const l of [...n.in].sort((a, b) => stops.get(a)!.at(-2)!.y - stops.get(b)!.at(-2)!.y)) { to.set(l, y); y += l.jobs.length * k; }
  }

  const bands = new Map<FlowLink, string>();
  for (const l of flow.links) {
    const route = stops.get(l)!, w = l.jobs.length * k, last = route.length - 1;
    const ys = route.map((x, i) => (i === 0 ? from.get(l)! : i === last ? to.get(l)! : x.y));
    let top = `M${route[0].x + NODE_W},${ys[0]}`, back = "";
    for (let i = 0; i < last; i++) {
      const x0 = route[i].x + NODE_W, x1 = route[i + 1].x, xm = (x0 + x1) / 2;
      top += `C${xm},${ys[i]} ${xm},${ys[i + 1]} ${x1},${ys[i + 1]}`;
      back = `C${xm},${ys[i + 1] + w} ${xm},${ys[i] + w} ${x0},${ys[i] + w}` + back;
      if (i + 1 < last) {
        top += `L${x1 + NODE_W},${ys[i + 1]}`;
        back = `L${x1},${ys[i + 1] + w}` + back;
      }
    }
    bands.set(l, `${top}L${route[last].x},${ys[last] + w}${back}Z`);
  }
  const height = Math.ceil(Math.max(...cols.flat().map((x) => x.y + x.h)) + BOTTOM);
  return { height, nodes: slotOf, bands };
}
