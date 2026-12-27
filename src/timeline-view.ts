// The timeline of the applications: one row each, drawn like the flow (solid markers, translucent bands).
import type JobVaultPlugin from "./main";
import { daysSince, shortDate } from "./dates";
import { fill, moveTip, showAttention, svgEl, type Renderer } from "./flow-view";
import { reason, type Job } from "./model";
import { buildTimeline, shapeRow, timeRange, type TimelineRow } from "./timeline";

const AXIS_H = 32, ROW_H = 28, CLOSED_ROW_H = 20, HEAD_H = 34, MIN_W = 560;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
let gradients = 0;

export class TimelineRenderer implements Renderer {
  private jobs: Job[] | null = null;
  private rows: Element[][] = [];
  private tip!: HTMLDivElement;
  private ro!: ResizeObserver;
  private lastW = 0;

  constructor(private containerEl: HTMLElement, private plugin: JobVaultPlugin, private attentionEl?: HTMLElement) {}

  mount() {
    this.plugin.views.add(this);
    this.containerEl.addClass("jobvault-timeline");
    this.tip = activeDocument.body.createDiv({ cls: "jobvault-tip" });
    this.ro = new ResizeObserver(() => {
      const w = this.containerEl.clientWidth;
      if (w && Math.abs(w - this.lastW) > 4) this.draw();
    });
    this.ro.observe(this.containerEl);
    void this.refresh();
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
    const now = new Date();
    const W = Math.max(MIN_W, el.clientWidth || 700);
    this.lastW = el.clientWidth;
    this.tip.removeClass("is-visible");
    this.rows = [];
    el.empty();

    const { active, closed } = buildTimeline(this.jobs, s, now);
    if (!active.length && !closed.length) {
      el.createDiv({ cls: "jobvault-empty", text: "No applications with a date yet." });
      return;
    }
    // Nothing active: the closed ones are all there is to see.
    const open = s.showClosed || !active.length;
    const shownClosed = open ? closed : [];
    const shown = [...active, ...shownClosed];

    const left = Math.min(290, W * 0.3);
    const right = Math.min(180, Math.max(24, ...active.map((r) => r.hint.length * 6.2 + 20)));
    const [t0, t1] = timeRange(shown, now);
    const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (W - left - right);
    const closedTop = AXIS_H + active.length * ROW_H + (closed.length ? HEAD_H : 0);
    const H = closedTop + shownClosed.length * CLOSED_ROW_H + 6;

    const canvas = el.createDiv({ cls: "jobvault-timeline-canvas" });
    canvas.setCssStyles({ width: `${W}px`, height: `${H}px` });
    const svg = svgEl("svg", { class: "jobvault-svg", width: W, height: H, viewBox: `0 0 ${W} ${H}` });
    canvas.appendChild(svg);
    this.axis(svg, x, t0, t1, left, H, now);

    const heading = (text: string, top: number) => canvas.createDiv({ cls: "jobvault-timeline-head", text }).setCssStyles({ top: `${top}px` });
    if (active.length) heading("Active", 0);
    if (closed.length) {
      const top = closedTop - 20;
      if (!active.length) heading("Closed", 0);
      else {
        const toggle = canvas.createEl("button", { cls: "jobvault-timeline-toggle", text: `${open ? "▾" : "▸"} Closed ${closed.length}` });
        toggle.setCssStyles({ top: `${top}px` });
        toggle.setAttribute("aria-expanded", String(open));
        toggle.addEventListener("click", () => {
          s.showClosed = !open;
          void this.plugin.saveSettings();
        });
      }
    }
    active.forEach((r, i) => this.row(canvas, svg, r, x, AXIS_H + i * ROW_H, ROW_H, W, left, now));
    shownClosed.forEach((r, i) => this.row(canvas, svg, r, x, closedTop + i * CLOSED_ROW_H, CLOSED_ROW_H, W, left, now));
  }

  private axis(svg: SVGElement, x: (t: number) => number, t0: number, t1: number, left: number, H: number, now: Date) {
    const first = new Date(t0);
    let labelEnd = 0;
    for (let d = new Date(first.getFullYear(), first.getMonth(), 1); d.getTime() < t1; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const at = x(d.getTime()), start = Math.max(at, left);
      const next = x(new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime());
      if (at >= left) svgEl("line", { class: "jobvault-timeline-grid", x1: at, x2: at, y1: 18, y2: H }, svg);
      const text = d.getMonth() === 0 ? `Jan ${d.getFullYear()}` : MONTHS[d.getMonth()];
      // A month cut off at the left edge, or a long history: only the labels that fit.
      if (next - start < 28 || start < labelEnd) continue;
      svgEl("text", { class: "jobvault-timeline-month", x: start + 4, y: 13 }, svg).textContent = text;
      labelEnd = start + text.length * 7 + 8;
    }
    const today = x(now.getTime());
    svgEl("line", { class: "jobvault-timeline-today", x1: today, x2: today, y1: 18, y2: H }, svg);
  }

  private row(canvas: HTMLElement, svg: SVGElement, r: TimelineRow, x: (t: number) => number, y: number, h: number, W: number, left: number, now: Date) {
    const { stages, staleDays } = this.plugin.settings;
    const color = (stage: number) => fill(stages[stage].label);
    const isClosed = r.end !== null;
    const cls = isClosed ? " is-closed" : "";
    const bandH = isClosed ? 9 : 14, markH = isClosed ? 13 : 20, mid = y + h / 2;
    const shape = shapeRow(r, x, now, staleDays);

    const g = svgEl("g", { class: `jobvault-timeline-row${cls}` }, svg);
    svgEl("rect", { x: 0, y, width: W, height: h, fill: "transparent" }, g);
    for (const b of shape.bands) {
      const rect = svgEl("rect", { class: "jobvault-timeline-band", x: b.from, y: mid - bandH / 2, width: b.to - b.from, height: bandH }, g);
      rect.style.fill = b.fadeFrom === undefined ? color(b.stage) : `url(#${this.fade(g, b.from, b.to, b.fadeFrom, color(b.stage))})`;
    }
    for (const a of shape.ahead)
      svgEl("line", { class: "jobvault-timeline-ahead", x1: a.from, x2: a.to, y1: mid, y2: mid }, g).style.stroke = color(a.stage);
    const mark = (at: number, c: string, hollow: boolean) => {
      const rect = svgEl("rect", { x: at - 2.5, y: mid - markH / 2, width: 5, height: markH, rx: 2, class: hollow ? "jobvault-timeline-hollow" : "" }, g);
      if (hollow) rect.style.stroke = c;
      else rect.style.fill = c;
    };
    for (const m of shape.marks) mark(m.x, color(m.event.stage), m.hollow);
    if (shape.end !== null) mark(shape.end, fill(r.label), false);
    if (r.hint) svgEl("text", { class: "jobvault-timeline-hint", x: shape.right + 9, y: mid, "dominant-baseline": "central" }, g).textContent = r.hint;

    const label = canvas.createDiv({ cls: `jobvault-timeline-label${cls}` });
    label.setCssStyles({ top: `${y}px`, height: `${h}px`, width: `${left - 18}px` });
    label.createSpan({ cls: "jobvault-tip-co", text: r.job.company });
    label.createSpan({ cls: "jobvault-timeline-role", text: r.job.role });

    const parts: Element[] = [g, label];
    this.rows.push(parts);
    for (const part of parts) {
      part.addEventListener("mouseenter", () => { this.highlight(parts); this.showTip(r); });
      part.addEventListener("mousemove", (e) => moveTip(this.tip, e as MouseEvent));
      part.addEventListener("mouseleave", () => { this.highlight(null); this.tip.removeClass("is-visible"); });
      part.addEventListener("click", (e) => this.plugin.openJobs([r.job], e as MouseEvent));
    }
  }

  /** A gradient from the band's colour to nothing; returns its id. */
  private fade(parent: SVGElement, from: number, to: number, start: number, color: string): string {
    const id = `jobvault-fade-${gradients++}`;
    const grad = svgEl("linearGradient", { id, gradientUnits: "userSpaceOnUse", x1: from, x2: to, y1: 0, y2: 0 }, parent);
    svgEl("stop", { offset: (start - from) / (to - from) }, grad).style.stopColor = color;
    const end = svgEl("stop", { offset: 1, "stop-opacity": 0 }, grad);
    end.style.stopColor = color;
    return id;
  }

  private highlight(row: Element[] | null) {
    for (const parts of this.rows)
      for (const el of parts) {
        el.classList.toggle("is-hot", parts === row);
        el.classList.toggle("is-dim", !!row && parts !== row);
      }
  }

  private showTip(r: TimelineRow) {
    const { stages } = this.plugin.settings;
    const tip = this.tip;
    tip.empty();
    tip.createDiv({ cls: "jobvault-tip-head", text: r.job.company });
    tip.createDiv({ cls: "jobvault-tip-log", text: r.job.role });
    const line = (label: string, text: string, color: string) => {
      const el = tip.createDiv({ cls: "jobvault-tip-line jobvault-tip-event" });
      el.createSpan({ cls: "jobvault-tip-mark" }).setCssStyles({ backgroundColor: color });
      el.createSpan({ text: label });
      el.createSpan({ cls: "jobvault-tip-hint", text });
    };
    for (const e of r.events) {
      const { label } = stages[e.stage];
      line(e.round ? `${label} ${e.round}` : label, e.undated ? "no date yet" : shortDate(e.date), fill(label));
    }
    if (r.end !== null) {
      const days = daysSince(r.events[0].date, new Date(`${r.end}T00:00:00`));
      line(r.label, r.faded ? `quiet since ${shortDate(r.last)}` : `${shortDate(r.end)} · ${days}d`, fill(r.label));
      const why = r.faded ? undefined : reason(r.job);
      if (why) tip.createDiv({ cls: "jobvault-tip-log", text: why.text.length > 140 ? why.text.slice(0, 139).trimEnd() + "…" : why.text });
    }
    tip.addClass("is-visible");
  }
}
