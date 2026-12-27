import { MarkdownRenderChild } from "obsidian";
import { layoutFlow, NODE_W } from "../core/flow-layout";
import { buildFlow, hint, lastActivity, rankNodes, reason, type Flow, type FlowNode, type Job } from "../core/model";
import type JobVaultPlugin from "../main";
import { fill, logText, moveTip, showAttention, svgEl, type Renderer } from "./draw";

const BLOCK_H = 380, MIN_H = 300, TIP_MAX = 15;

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
    this.plugin.renderers.add(this);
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
    this.plugin.renderers.delete(this);
    this.ro.disconnect();
    this.tip.remove();
  }

  async refresh() {
    const { jobs, problems } = await this.plugin.store.load();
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
    el.toggleClass("is-empty", !flow.nodes.length);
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
      if (why) row.createDiv({ cls: "jobvault-tip-log", text: logText(why) });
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
