import { MarkdownRenderChild } from "obsidian";
import type { Renderer } from "./draw";

export class ChartBlock extends MarkdownRenderChild {
  constructor(el: HTMLElement, private renderer: Renderer) {
    super(el);
  }
  onload() {
    this.renderer.mount();
  }
  onunload() {
    this.renderer.unmount();
  }
}
