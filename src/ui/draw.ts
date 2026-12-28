import type JobVaultPlugin from "../main";
import type { Problem } from "../core/check";
import type { LogEntry } from "../core/log";
import { colorVar } from "../core/model";

const SVG = "http://www.w3.org/2000/svg";
const COLORS: Record<string, string> = {
  Applied: "#4a90d9", OA: "#d4ac0d", Interview: "#ef8a2b", Offer: "#3fa35b",
  Waiting: "#8ab6e8", "OA pending": "#e6cb5c", "In progress": "#f5b56e", Open: "#80cc94",
  Rejected: "#d9534f", Ghosted: "#9a7550", Declined: "#9466d2", Rescinded: "#c2568f", Withdrawn: "#7d86a8", Saved: "#9e9e9e",
};
/** Colours for the user's own labels, picked by name so a label keeps its colour. */
const PALETTE = ["#4fa8a0", "#b07cc6", "#c98b3c", "#6f8fd6", "#c96f6f", "#7fa650"];

function defaultColor(label: string): string {
  const base = label.replace(/ \d+$/, ""); // "Interview 2" looks like "Interview"
  let hash = 0;
  for (const c of base) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[base] ?? PALETTE[hash % PALETTE.length];
}

export const fill = (label: string) => `var(${colorVar(label)}, ${defaultColor(label)})`;

export interface Renderer {
  mount(): void;
  unmount(): void;
  refresh(): Promise<void>;
}

export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const el = activeDocument.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.appendChild(el);
  return el;
}

export function showAttention(el: HTMLElement | undefined, plugin: JobVaultPlugin, problems: Problem[]) {
  el?.empty();
  if (!el || !problems.length) return;
  el.createEl("button", { cls: "jobvault-attention", text: `${problems.length} need${problems.length === 1 ? "s" : ""} attention` })
    .addEventListener("click", () => plugin.showProblems(problems));
}

/** Keep clicks on a chart from putting the editor cursor into its code block in Live Preview. */
export function keepClicks(el: Element) {
  for (const ev of ["mousedown", "click"]) el.addEventListener(ev, (e) => e.stopPropagation());
}

export function moveTip(tip: HTMLElement, e: MouseEvent) {
  const pad = 14, win = activeWindow;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > win.innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > win.innerHeight - 8) y = Math.max(8, e.clientY - h - pad);
  tip.setCssStyles({ left: `${x}px`, top: `${y}px` });
}

export const logText = ({ text }: LogEntry) => (text.length > 140 ? `${text.slice(0, 139).trimEnd()}…` : text);
