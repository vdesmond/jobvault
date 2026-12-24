// The live Sankey of the applications: a dedicated view (its own tab) and the optional
// ```jobvault-flow``` code block, both drawn by FlowRenderer.
import { ItemView, MarkdownRenderChild, type WorkspaceLeaf } from "obsidian";
import type JobVaultPlugin from "./main";
import { buildFlow, colorVar, hint, lastActivity, rankNodes, reason, type Flow, type FlowNode, type Job } from "./model";

const SVG = "http://www.w3.org/2000/svg";
const FALLBACK: Record<string, string> = {
  Applied: "#4a90d9", Interview: "#ef8a2b", Offer: "#3fa35b",
  Waiting: "#8ab6e8", "In progress": "#f5b56e", Open: "#80cc94",
  Rejected: "#d9534f", Ghosted: "#9a7550", Withdrawn: "#9466d2", Saved: "#9e9e9e", Oa: "#d4ac0d",
};
export const fill = (label: string) => `var(${colorVar(label)}, ${FALLBACK[label] ?? "#8a8a8a"})`;

const BLOCK_H = 380, MIN_H = 300, TOP = 6, BOTTOM = 6, LEFT = 2, RIGHT = 104, NODE_W = 10, GAP = 20, TIP_MAX = 15;

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const el = activeDocument.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.appendChild(el);
  return el;
}

interface Placed {
  x: number;
  y: number;
  h: number;
}

export const VIEW_TYPE = "jobvault-flow";

/** Draws the Sankey into an element and keeps it in sync with the notes and the element size. */
export class FlowRenderer {
  private jobs: Job[] | null = null;
  private flow: Flow | null = null;
  private linkEls = new Map<string, SVGPathElement>();
  private tip!: HTMLDivElement;
  private ro!: ResizeObserver;
  private lastW = 0;
  private lastH = 0;

  /** fill: use the element's full height (the view); otherwise a fixed height (the code block). */
  constructor(private containerEl: HTMLElement, private plugin: JobVaultPlugin, private fill = false) {}

  mount() {
    this.plugin.views.add(this);
    this.containerEl.addClass("jobvault-flow");
    this.tip = activeDocument.body.createDiv({ cls: "jobvault-tip" });
    this.ro = new ResizeObserver(() => {
      const w = this.containerEl.clientWidth, h = this.height();
      if (w && (Math.abs(w - this.lastW) > 4 || Math.abs(h - this.lastH) > 4)) this.draw();
    });
    this.ro.observe(this.containerEl);
    void this.refresh();
  }

  private height() {
    return this.fill ? Math.max(MIN_H, this.containerEl.clientHeight) : BLOCK_H;
  }

  unmount() {
    this.plugin.views.delete(this);
    this.ro.disconnect();
    this.tip.remove();
  }

  async refresh() {
    this.jobs = await this.plugin.loadJobs();
    this.draw();
  }

  private draw() {
    if (!this.jobs) return;
    const s = this.plugin.settings;
    const el = this.containerEl;
    const W = Math.max(480, el.clientWidth || 700);
    const H = this.height();
    this.lastW = W;
    this.lastH = H;
    this.tip.removeClass("is-visible");
    this.linkEls.clear();
    el.empty();

    const flow = (this.flow = buildFlow(this.jobs, s));
    if (!flow.nodes.length) {
      const empty = el.createDiv({ cls: "jobvault-empty" });
      empty.createDiv({ text: "No applications with an applied date yet." });
      empty.createDiv({ cls: "jobvault-muted", text: `Looking in ${s.jobsFolder}/<application>/${s.noteName}. Change this in the plugin settings.` });
      return;
    }

    // Layout: fixed columns by stage depth, nodes stacked top-down, one scale for all columns.
    const ncol = Math.max(...flow.nodes.map((n) => n.col)) + 1;
    const cols = Array.from({ length: ncol }, (_, c) => flow.nodes.filter((n) => n.col === c).sort(rankNodes));
    const k = Math.min(...cols.map((ns) => (H - TOP - BOTTOM - GAP * (ns.length - 1)) / ns.reduce((a, n) => a + n.jobs.length, 0)));
    const dx = (W - LEFT - RIGHT - NODE_W) / Math.max(1, ncol - 1);
    const pos = new Map<FlowNode, Placed>();
    cols.forEach((ns, c) => {
      let y = TOP;
      for (const n of ns) {
        const h = Math.max(2, n.jobs.length * k);
        pos.set(n, { x: LEFT + c * dx, y, h });
        y += h + GAP;
      }
    });
    const sy = new Map<string, number>(), ty = new Map<string, number>();
    for (const n of flow.nodes) {
      let y = pos.get(n)!.y;
      for (const l of [...n.out].sort((a, b) => pos.get(a.target)!.y - pos.get(b.target)!.y)) { sy.set(l.id, y); y += l.jobs.length * k; }
      y = pos.get(n)!.y;
      for (const l of [...n.in].sort((a, b) => pos.get(a.source)!.y - pos.get(b.source)!.y)) { ty.set(l.id, y); y += l.jobs.length * k; }
    }
    const usedH = Math.ceil(Math.max(...[...pos.values()].map((p) => p.y + p.h)) + BOTTOM);

    const svg = svgEl("svg", { class: "jobvault-svg", width: W, height: usedH, viewBox: `0 0 ${W} ${usedH}` });
    const gLinks = svgEl("g", {}, svg), gNodes = svgEl("g", {}, svg), gText = svgEl("g", {}, svg);

    for (const l of flow.links) {
      const x0 = pos.get(l.source)!.x + NODE_W, x1 = pos.get(l.target)!.x, xm = (x0 + x1) / 2;
      const a = sy.get(l.id)!, b = ty.get(l.id)!, w = l.jobs.length * k;
      const d = `M${x0},${a}C${xm},${a} ${xm},${b} ${x1},${b}L${x1},${b + w}C${xm},${b + w} ${xm},${a + w} ${x0},${a + w}Z`;
      const path = svgEl("path", { d, class: "jobvault-link" }, gLinks);
      path.style.fill = fill(l.target.label);
      this.linkEls.set(l.id, path);
      this.bind(path, l.jobs, l.target, `${l.source.label} → ${l.target.label}`);
    }
    for (const n of flow.nodes) {
      const p = pos.get(n)!;
      const rect = svgEl("rect", { class: "jobvault-node", x: p.x, y: p.y, width: NODE_W, height: p.h, rx: 2 }, gNodes);
      rect.style.fill = fill(n.label);
      this.bind(rect, n.jobs, n, n.label);
      const t = svgEl("text", {
        class: "jobvault-label" + (n.out.length ? " jobvault-halo" : ""),
        x: p.x + NODE_W + 6, y: p.y + p.h / 2, "dominant-baseline": "middle",
      }, gText);
      svgEl("tspan", { class: "jobvault-name" }, t).textContent = n.label;
      svgEl("tspan", { class: "jobvault-count", dx: 5 }, t).textContent = String(n.jobs.length);
    }
    // Keep clicks from putting the editor cursor into the code block in Live Preview.
    for (const ev of ["mousedown", "click"]) svg.addEventListener(ev, (e) => e.stopPropagation());
    el.appendChild(svg);
  }

  private bind(el: SVGElement, jobs: Job[], node: FlowNode, title: string) {
    el.addEventListener("mouseenter", () => { this.highlight(jobs); this.showTip(jobs, node, title); });
    el.addEventListener("mousemove", (e) => this.moveTip(e));
    el.addEventListener("mouseleave", () => { this.highlight(null); this.tip.removeClass("is-visible"); });
    el.addEventListener("click", (e) => this.plugin.openJobs(jobs, e));
  }

  /** Light up every link that carries one of the hovered applications: their whole path. */
  private highlight(jobs: Job[] | null) {
    if (!this.flow) return;
    const set = jobs ? new Set(jobs) : null;
    for (const l of this.flow.links) {
      const on = !!set && l.jobs.some((j) => set.has(j));
      const el = this.linkEls.get(l.id);
      el?.classList.toggle("is-hot", on);
      el?.classList.toggle("is-dim", !!set && !on);
    }
  }

  private showTip(items: Job[], node: FlowNode, title: string) {
    const s = this.plugin.settings;
    const tip = this.tip;
    tip.empty();
    const head = tip.createDiv({ cls: "jobvault-tip-head" });
    head.createSpan({ text: title });
    head.createSpan({ cls: "jobvault-tip-count", text: String(items.length) });
    const jobs = [...items].sort((a, b) => lastActivity(b, s).localeCompare(lastActivity(a, s)));
    const detailed = jobs.length <= 6 && node.out.length === 0;
    for (const j of jobs.slice(0, TIP_MAX)) {
      const row = tip.createDiv({ cls: "jobvault-tip-row" });
      const line = row.createDiv({ cls: "jobvault-tip-line" });
      line.createSpan({ cls: "jobvault-tip-co", text: j.company });
      line.createSpan({ cls: "jobvault-tip-role", text: j.role });
      line.createSpan({ cls: "jobvault-tip-hint", text: hint(j, node.label, s) });
      const why = detailed ? reason(j, node.label) : undefined;
      if (why) row.createDiv({ cls: "jobvault-tip-log", text: why.text.length > 140 ? why.text.slice(0, 139).trimEnd() + "…" : why.text });
    }
    if (jobs.length > TIP_MAX) tip.createDiv({ cls: "jobvault-tip-more", text: `+${jobs.length - TIP_MAX} more · click to list` });
    tip.addClass("is-visible");
  }

  private moveTip(e: MouseEvent) {
    const tip = this.tip, pad = 14, win = activeWindow;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + w > win.innerWidth - 8) x = e.clientX - w - pad;
    if (y + h > win.innerHeight - 8) y = Math.max(8, e.clientY - h - pad);
    tip.setCssStyles({ left: `${x}px`, top: `${y}px` });
  }
}

/** The ```jobvault-flow``` code block. */
export class FlowBlock extends MarkdownRenderChild {
  private renderer: FlowRenderer;
  constructor(el: HTMLElement, plugin: JobVaultPlugin) {
    super(el);
    this.renderer = new FlowRenderer(el, plugin);
  }
  onload() {
    this.renderer.mount();
  }
  onunload() {
    this.renderer.unmount();
  }
}

/** The application flow in its own tab. */
export class FlowItemView extends ItemView {
  private renderer: FlowRenderer | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: JobVaultPlugin) {
    super(leaf);
  }

  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Application flow";
  }
  getIcon() {
    return "waypoints";
  }

  async onOpen() {
    this.addAction("hourglass", "Stale applications", () => void this.plugin.stale());
    this.addAction("plus", "New application", () => void this.plugin.newApplication());
    this.contentEl.empty();
    this.contentEl.addClass("jobvault-view");
    this.renderer = new FlowRenderer(this.contentEl.createDiv({ cls: "jobvault-view-chart" }), this.plugin, true);
    this.renderer.mount();
  }

  async onClose() {
    this.renderer?.unmount();
    this.renderer = null;
  }
}
