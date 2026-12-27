// The live Sankey of the applications: a dedicated view (its own tab) and the optional
// ```jobvault-flow``` code block, both drawn by FlowRenderer.
import { ItemView, MarkdownRenderChild, type WorkspaceLeaf } from "obsidian";
import type { Problem } from "./check";
import type JobVaultPlugin from "./main";
import { layoutFlow, NODE_W } from "./layout";
import { buildFlow, colorVar, hint, lastActivity, rankNodes, reason, type Flow, type FlowNode, type Job } from "./model";
import { TimelineRenderer } from "./timeline-view";

const SVG = "http://www.w3.org/2000/svg";
const FALLBACK: Record<string, string> = {
  Applied: "#4a90d9", OA: "#d4ac0d", Interview: "#ef8a2b", Offer: "#3fa35b",
  Waiting: "#8ab6e8", "OA pending": "#e6cb5c", "In progress": "#f5b56e", Open: "#80cc94",
  Rejected: "#d9534f", Ghosted: "#9a7550", Declined: "#9466d2", Rescinded: "#c2568f", Withdrawn: "#7d86a8", Saved: "#9e9e9e",
};
/** Colours for labels of the user's own: picked by name, so a label keeps its colour. */
const PALETTE = ["#4fa8a0", "#b07cc6", "#c98b3c", "#6f8fd6", "#c96f6f", "#7fa650"];
function fallback(label: string): string {
  const base = label.replace(/ \d+$/, ""); // "Interview 2" looks like "Interview"
  let h = 0;
  for (const c of base) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FALLBACK[base] ?? PALETTE[h % PALETTE.length];
}
export const fill = (label: string) => `var(${colorVar(label)}, ${fallback(label)})`;

const BLOCK_H = 380, MIN_H = 300, TIP_MAX = 15;

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const el = activeDocument.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.appendChild(el);
  return el;
}

/** Something that draws the applications and follows their changes. */
export interface Renderer {
  mount(): void;
  unmount(): void;
  refresh(): Promise<void>;
}

/** The button with the number of notes that need attention; nothing if all are fine. */
export function showAttention(el: HTMLElement | undefined, plugin: JobVaultPlugin, problems: Problem[]) {
  el?.empty();
  if (!el || !problems.length) return;
  el.createEl("button", { cls: "jobvault-attention", text: `${problems.length} need${problems.length === 1 ? "s" : ""} attention` })
    .addEventListener("click", () => plugin.showProblems(problems));
}

/** Keep a tooltip next to the pointer, inside the window. */
export function moveTip(tip: HTMLElement, e: MouseEvent) {
  const pad = 14, win = activeWindow;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > win.innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > win.innerHeight - 8) y = Math.max(8, e.clientY - h - pad);
  tip.setCssStyles({ left: `${x}px`, top: `${y}px` });
}

export const VIEW_TYPE = "jobvault-flow";

/** Draws the Sankey into an element and keeps it in sync with the notes and the element size. */
export class FlowRenderer implements Renderer {
  private jobs: Job[] | null = null;
  private flow: Flow | null = null;
  private linkEls = new Map<string, SVGPathElement>();
  private tip!: HTMLDivElement;
  private ro!: ResizeObserver;
  private lastW = 0;
  private lastH = 0;

  /**
   * fill: use the element's full height (the view); otherwise a fixed height (the code block).
   * attentionEl: where to show how many notes need attention.
   */
  constructor(private containerEl: HTMLElement, private plugin: JobVaultPlugin, private fill = false, private attentionEl?: HTMLElement) {}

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
    const { jobs, problems } = await this.plugin.loadChecked();
    this.jobs = jobs;
    showAttention(this.attentionEl, this.plugin, problems);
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
      empty.createDiv({ text: `No applications with "${s.stages[0].property}${s.stages[0].rounds ? "1" : ""}" set yet.` });
      empty.createDiv({ cls: "jobvault-muted", text: `Looking in ${s.jobsFolder}/<application>/${s.noteName}. Change this in the plugin settings.` });
      return;
    }

    const layout = layoutFlow(flow, W, H, rankNodes(s));
    const svg = svgEl("svg", { class: "jobvault-svg", width: W, height: layout.height, viewBox: `0 0 ${W} ${layout.height}` });
    const gLinks = svgEl("g", {}, svg), gNodes = svgEl("g", {}, svg), gText = svgEl("g", {}, svg);

    for (const l of flow.links) {
      const path = svgEl("path", { d: layout.bands.get(l)!, class: "jobvault-link" }, gLinks);
      path.style.fill = fill(l.target.label);
      this.linkEls.set(l.id, path);
      this.bind(path, l.jobs, l.target, `${l.source.label} → ${l.target.label}`);
    }
    for (const n of flow.nodes) {
      const p = layout.nodes.get(n)!;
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
    el.addEventListener("mousemove", (e) => moveTip(this.tip, e));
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
      line.createSpan({ cls: "jobvault-tip-hint", text: hint(j, node, s) });
      const why = detailed ? reason(j) : undefined;
      if (why) row.createDiv({ cls: "jobvault-tip-log", text: why.text.length > 140 ? why.text.slice(0, 139).trimEnd() + "…" : why.text });
    }
    if (jobs.length > TIP_MAX) tip.createDiv({ cls: "jobvault-tip-more", text: `+${jobs.length - TIP_MAX} more · click to list` });
    tip.addClass("is-visible");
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
  private renderer: Renderer | null = null;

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
    const bar = this.contentEl.createDiv({ cls: "jobvault-view-bar" });
    const tabs = bar.createDiv({ cls: "jobvault-view-switch" });
    const attention = bar.createDiv();
    const body = this.contentEl.createDiv({ cls: "jobvault-view-body" });
    const buttons = (["flow", "timeline"] as const).map((view) => {
      const el = tabs.createEl("button", { text: view === "flow" ? "Flow" : "Timeline" });
      el.addEventListener("click", () => {
        if (el.hasClass("is-active")) return;
        this.plugin.settings.view = view;
        void this.plugin.saveSettings();
        show(view);
      });
      return { view, el };
    });
    const show = (view: "flow" | "timeline") => {
      this.renderer?.unmount();
      body.empty();
      attention.empty();
      for (const b of buttons) {
        b.el.toggleClass("is-active", b.view === view);
        b.el.setAttribute("aria-pressed", String(b.view === view));
      }
      const chart = body.createDiv({ cls: view === "flow" ? "jobvault-view-chart" : "" });
      this.renderer = view === "flow" ? new FlowRenderer(chart, this.plugin, true, attention) : new TimelineRenderer(chart, this.plugin, attention);
      this.renderer.mount();
    };
    show(this.plugin.settings.view === "timeline" ? "timeline" : "flow");
  }

  async onClose() {
    this.renderer?.unmount();
    this.renderer = null;
  }
}
