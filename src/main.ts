import { Keymap, Menu, Notice, Plugin, debounce } from "obsidian";
import { writeAgentInstructions } from "./commands/agent-instructions";
import { openInterviewForm } from "./commands/interview";
import { openNewApplicationForm } from "./commands/new-application";
import { openStaleList } from "./commands/stale";
import { openStatusForm } from "./commands/status";
import type { Problem } from "./core/check";
import { endStep, hasApplied, hint, nextMeeting, stageDates, type Job } from "./core/model";
import { newStatus, withDefaults, type JobVaultSettings } from "./core/settings";
import { ApplicationStore } from "./store";
import { fill, type Renderer } from "./ui/draw";
import { ChartBlock } from "./ui/block";
import { FlowRenderer } from "./ui/flow";
import { AttentionModal, JobSuggest } from "./ui/modals";
import { JobVaultSettingTab } from "./ui/settings-tab";
import { TimelineRenderer } from "./ui/timeline";
import { ApplicationView, VIEW_TYPE } from "./ui/view";

export default class JobVaultPlugin extends Plugin {
  settings!: JobVaultSettings;
  store = new ApplicationStore(this);
  renderers = new Set<Renderer>();
  private statusEl!: HTMLElement;
  private statusFolder: string | null = null;

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new JobVaultSettingTab(this.app, this));
    this.registerView(VIEW_TYPE, (leaf) => new ApplicationView(leaf, this));
    this.registerMarkdownCodeBlockProcessor("jobvault-flow", (_src, el, ctx) => ctx.addChild(new ChartBlock(el, new FlowRenderer(el, this))));
    this.registerMarkdownCodeBlockProcessor("jobvault-timeline", (_src, el, ctx) => ctx.addChild(new ChartBlock(el, new TimelineRenderer(el, this))));
    this.addRibbonIcon("waypoints", "Open application flow", () => this.openFlow());
    this.addCommands();
    this.addFileMenu();
    this.addStatusBar();
    this.watchVault();
  }

  /** The settings file changed outside this window, for example by a sync. */
  async onExternalSettingsChange() {
    await this.loadSettings();
    this.refreshViews();
    void this.updateStatusBar();
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.refreshViews();
  }

  openJobs(jobs: Job[], e: MouseEvent) {
    const open = (j: Job) => void this.app.workspace.getLeaf(Keymap.isModEvent(e)).openFile(this.store.fileOf(j));
    if (jobs.length === 1) return open(jobs[0]);
    const menu = new Menu();
    for (const j of [...jobs].sort((a, b) => a.company.localeCompare(b.company)))
      menu.addItem((i) => i.setTitle(`${j.company} — ${j.role}`).onClick(() => open(j)));
    menu.showAtMouseEvent(e);
  }

  showProblems(problems: Problem[]) {
    new AttentionModal(this.app, problems, (path) => {
      const file = this.app.vault.getFileByPath(path);
      if (file) void this.app.workspace.getLeaf("tab").openFile(file);
    }, () => writeAgentInstructions(this)).open();
  }

  private async loadSettings() {
    this.settings = withDefaults((await this.loadData()) as Partial<JobVaultSettings> | null);
  }

  private refreshViews() {
    this.renderers.forEach((r) => void r.refresh());
  }

  private addCommands() {
    this.addCommand({ id: "open-flow", name: "Open application flow", callback: () => this.openFlow() });
    this.addCommand({ id: "new-application", name: "New application", callback: () => openNewApplicationForm(this) });
    this.addCommand({ id: "update-status", name: "Update status", callback: () => this.withJob((j) => openStatusForm(this, j)) });
    this.addCommand({
      id: "add-interview",
      name: "Add interview",
      callback: () => this.withJob((j) => openInterviewForm(this, j), (j) => hasApplied(j, this.settings)),
    });
    this.addCommand({ id: "stale-applications", name: "Stale applications", callback: () => openStaleList(this) });
    this.addCommand({ id: "write-agent-instructions", name: "Write agent instructions", callback: () => writeAgentInstructions(this) });
  }

  private addFileMenu() {
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      const add = (title: string, icon: string, run: () => unknown) =>
        menu.addItem((i) => i.setSection("action").setTitle(title).setIcon(icon).onClick(() => void run()));
      if (file.path === this.store.root) {
        add("New application", "plus", () => openNewApplicationForm(this));
        return;
      }
      const folder = this.store.folderOf(file.path);
      if (!folder) return;
      const withJob = (fn: (job: Job) => void) => async () => {
        const job = await this.store.get(folder);
        if (job) fn(job);
      };
      const meeting = nextMeeting(this.store.frontmatterOf(folder), this.settings);
      if (meeting) add("Join next interview", "video", () => window.open(meeting));
      add("Update status", "tag", withJob((j) => openStatusForm(this, j)));
      add("Add interview", "calendar-plus", withJob((j) => openInterviewForm(this, j)));
    }));
  }

  private watchVault() {
    const { metadataCache, vault, workspace } = this.app;
    const refresh = debounce(() => this.refreshViews(), 400, true);
    const refreshFor = (...paths: string[]) => {
      if (paths.some((p) => this.store.contains(p))) refresh();
    };
    this.registerEvent(metadataCache.on("changed", (f) => {
      if (f.path === this.store.instructionsPath) return refresh();
      if (!this.store.isNote(f.path)) return;
      refresh();
      if (this.store.folderOf(f.path) === this.statusFolder) void this.updateStatusBar();
    }));
    this.registerEvent(vault.on("delete", (f) => refreshFor(f.path)));
    this.registerEvent(vault.on("rename", (f, old) => refreshFor(f.path, old)));
    workspace.onLayoutReady(() => {
      refresh();
      // Before the layout is ready, "create" fires for every file of the vault.
      this.registerEvent(vault.on("create", (f) => refreshFor(f.path)));
    });
    // On startup the metadata cache can fill after the first drawing: draw again once it has.
    const resolved = metadataCache.on("resolved", () => {
      metadataCache.offref(resolved);
      refresh();
    });
    this.registerEvent(resolved);
  }

  private addStatusBar() {
    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("jobvault-status", "mod-clickable");
    this.statusEl.setAttribute("aria-label", "Update status");
    this.statusEl.setAttribute("data-tooltip-position", "top");
    this.statusEl.hide();
    this.registerDomEvent(this.statusEl, "click", async () => {
      const job = this.statusFolder && (await this.store.get(this.statusFolder));
      if (job) openStatusForm(this, job);
    });
    this.registerEvent(this.app.workspace.on("file-open", () => void this.updateStatusBar()));
    this.app.workspace.onLayoutReady(() => void this.updateStatusBar());
  }

  private async updateStatusBar() {
    const folder = this.store.folderOf(this.app.workspace.getActiveFile()?.path);
    this.statusFolder = folder;
    const job = folder ? await this.store.get(folder) : null;
    if (folder !== this.statusFolder) return; // a newer update is running
    const el = this.statusEl;
    el.empty();
    if (!job) return el.hide();
    const s = this.settings;
    const status = job.status || newStatus(s);
    const at = endStep(status, s);
    el.createSpan({ cls: "jobvault-status-dot" }).setCssStyles({ backgroundColor: fill(at.label) });
    el.createSpan({ text: status });
    const stage = at.kind === "open" ? s.stages[at.stage!] : null;
    if (stage?.rounds && stageDates(job.fm, stage).length)
      el.createSpan({ cls: "jobvault-status-hint", text: ` · ${hint(job, at, s)}` });
    el.show();
  }

  private async withJob(fn: (job: Job) => void, filter: (job: Job) => boolean = () => true) {
    const jobs = (await this.store.recent()).filter(filter);
    const active = this.store.folderOf(this.app.workspace.getActiveFile()?.path);
    const here = jobs.find((j) => j.folder === active);
    if (here) fn(here);
    else if (jobs.length) new JobSuggest(this.app, jobs, fn).open();
    else new Notice("JobVault: no applications found");
  }

  private async openFlow() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
  }
}
