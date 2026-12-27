import { ItemView, type WorkspaceLeaf } from "obsidian";
import { openNewApplicationForm } from "../commands/new-application";
import { openStaleList } from "../commands/stale";
import type { JobVaultSettings } from "../core/settings";
import type JobVaultPlugin from "../main";
import type { Renderer } from "./draw";
import { FlowRenderer } from "./flow";
import { TimelineRenderer } from "./timeline";

export const VIEW_TYPE = "jobvault-flow";

/** The tab with the flow and the timeline. */
export class ApplicationView extends ItemView {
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
    this.addAction("hourglass", "Stale applications", () => void openStaleList(this.plugin));
    this.addAction("plus", "New application", () => void openNewApplicationForm(this.plugin));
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
    const show = (view: JobVaultSettings["view"]) => {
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
    show(this.plugin.settings.view);
  }

  async onClose() {
    this.renderer?.unmount();
    this.renderer = null;
  }
}
