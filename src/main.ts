import { Keymap, Menu, Notice, Plugin, Setting, TFile, TFolder, debounce, normalizePath, type TAbstractFile } from "obsidian";
import { agentInstructions, withInstructions } from "./agent";
import { checkJob, looksLikeApplication, type Problem } from "./check";
import { daysSince, longDateTime, parseDate, shortDate, today } from "./dates";
import { appendLog, fillTemplate, fmGet, fmHas, setKey } from "./edits";
import { FlowBlock, FlowItemView, VIEW_TYPE, fill, type Renderer } from "./flow-view";
import { endStep, folderName, hasApplied, hint, lastActivity, makeJob, stageDates, stageIndex, statusOf, type Job } from "./model";
import { AttentionModal, FormModal, JobSuggest, StaleModal, textField, type StaleItem } from "./modals";
import { allStatuses, FIELDS, withDefaults, type JobVaultSettings } from "./settings";
import { JobVaultSettingTab } from "./settings-tab";


export default class JobVaultPlugin extends Plugin {
  settings!: JobVaultSettings;
  views = new Set<Renderer>();
  private statusEl!: HTMLElement;
  private statusFolder: string | null = null;

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new JobVaultSettingTab(this.app, this));
    this.registerView(VIEW_TYPE, (leaf) => new FlowItemView(leaf, this));
    this.registerMarkdownCodeBlockProcessor("jobvault-flow", (_src, el, ctx) => ctx.addChild(new FlowBlock(el, this)));

    const refresh = debounce(() => this.refreshViews(), 400, true);
    const inJobs = (path: string) => path.startsWith(this.root() + "/");
    this.registerEvent(this.app.metadataCache.on("changed", (f) => {
      if (!inJobs(f.path) || f.name !== this.settings.noteName) return;
      refresh();
      if (this.appFolderOf(f.path) === this.statusFolder) void this.updateStatusBar();
    }));
    this.registerEvent(this.app.vault.on("delete", (f) => inJobs(f.path) && refresh()));
    this.registerEvent(this.app.vault.on("rename", (f, old) => (inJobs(f.path) || inJobs(old)) && refresh()));
    this.app.workspace.onLayoutReady(() => {
      refresh();
      // Only now: before, "create" fires for every file of the vault.
      this.registerEvent(this.app.vault.on("create", (f) => inJobs(f.path) && refresh()));
    });
    // On startup the metadata cache can fill after the flow note rendered: redraw once it has.
    const ref = this.app.metadataCache.on("resolved", () => {
      this.app.metadataCache.offref(ref);
      refresh();
    });
    this.registerEvent(ref);

    this.addRibbonIcon("waypoints", "Open application flow", () => this.openFlow());

    // Status bar: the status of the application the active note belongs to; click to update it.
    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("jobvault-status", "mod-clickable");
    this.statusEl.setAttribute("aria-label", "Update status");
    this.statusEl.setAttribute("data-tooltip-position", "top");
    this.statusEl.hide();
    this.registerDomEvent(this.statusEl, "click", async () => {
      const job = this.statusFolder && (await this.jobByFolder(this.statusFolder));
      if (job) this.statusModal(job);
    });
    this.registerEvent(this.app.workspace.on("file-open", () => void this.updateStatusBar()));
    this.app.workspace.onLayoutReady(() => void this.updateStatusBar());

    // File explorer: actions on an application's folder or its files, and on the applications folder.
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file.path === this.root()) {
        menu.addItem((i) => i.setSection("action").setTitle("New application").setIcon("plus").onClick(() => void this.newApplication()));
        return;
      }
      const folder = this.appFolderOf(file.path);
      if (!folder) return;
      const run = (fn: (job: Job) => void) => async () => {
        const job = await this.jobByFolder(folder);
        if (job) fn(job);
      };
      menu.addItem((i) => i.setSection("action").setTitle("Update status").setIcon("tag").onClick(run((j) => this.statusModal(j))));
      menu.addItem((i) => i.setSection("action").setTitle("Add interview").setIcon("calendar-plus").onClick(run((j) => this.interviewModal(j))));
    }));
    this.addCommand({ id: "open-flow", name: "Open application flow", callback: () => this.openFlow() });
    this.addCommand({ id: "new-application", name: "New application", callback: () => this.newApplication() });
    this.addCommand({ id: "update-status", name: "Update status", callback: () => this.withJob((j) => this.statusModal(j)) });
    this.addCommand({
      id: "add-interview",
      name: "Add interview",
      callback: () => this.withJob((j) => this.interviewModal(j), (j) => hasApplied(j, this.settings)),
    });
    this.addCommand({ id: "stale-applications", name: "Stale applications", callback: () => this.stale() });
    this.addCommand({ id: "write-agent-instructions", name: "Write agent instructions", callback: () => this.writeAgentInstructions() });
  }

  async loadSettings() {
    this.settings = withDefaults(await this.loadData());
  }

  /** The settings file changed outside this window: a sync, an agent, an edit by hand. */
  async onExternalSettingsChange() {
    await this.loadSettings();
    this.refreshViews();
    void this.updateStatusBar();
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.refreshViews();
  }

  refreshViews() {
    this.views.forEach((v) => void v.refresh());
  }

  private root() {
    return normalizePath(this.settings.jobsFolder);
  }

  // ---------- data ----------

  async loadJobs(): Promise<Job[]> {
    return (await this.loadChecked()).jobs;
  }

  /** The applications, and what is wrong with their notes. */
  async loadChecked(): Promise<{ jobs: Job[]; problems: Problem[] }> {
    const root = this.app.vault.getAbstractFileByPath(this.root());
    const jobs: Job[] = [];
    const problems: Problem[] = [];
    if (!(root instanceof TFolder)) return { jobs, problems };
    for (const f of root.children) {
      if (!(f instanceof TFolder)) continue;
      const file = this.app.vault.getAbstractFileByPath(normalizePath(`${f.path}/${this.settings.noteName}`));
      if (!(file instanceof TFile)) {
        if (looksLikeApplication(f.name, this.settings))
          problems.push({ folder: f.name, path: null, issues: [`No ${this.settings.noteName} in the folder`] });
        continue;
      }
      const cache = this.app.metadataCache.getFileCache(file);
      const text = await this.app.vault.cachedRead(file);
      const job = makeJob(f.name, file.path, cache?.frontmatter, text, this.settings);
      jobs.push(job);
      const issues = cache ? checkJob(job, text, this.settings) : []; // no cache: not indexed yet
      if (issues.length) problems.push({ folder: f.name, path: file.path, issues });
    }
    return { jobs, problems };
  }

  /** The application folder a vault path belongs to (the folder itself or anything inside it), or null. */
  private appFolderOf(path: string | undefined): string | null {
    const root = this.root();
    if (!path || !path.startsWith(root + "/")) return null;
    const folder = path.slice(root.length + 1).split("/")[0];
    const note = this.app.vault.getAbstractFileByPath(normalizePath(`${root}/${folder}/${this.settings.noteName}`));
    return note instanceof TFile ? folder : null;
  }

  private async jobByFolder(folder: string): Promise<Job | null> {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(`${this.root()}/${folder}/${this.settings.noteName}`));
    if (!(file instanceof TFile)) return null;
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    return makeJob(folder, file.path, fm, await this.app.vault.cachedRead(file), this.settings);
  }

  private async updateStatusBar() {
    const folder = this.appFolderOf(this.app.workspace.getActiveFile()?.path);
    this.statusFolder = folder;
    const job = folder ? await this.jobByFolder(folder) : null;
    if (folder !== this.statusFolder) return; // a newer update is running
    const el = this.statusEl;
    el.empty();
    if (!job) return el.hide();
    const s = this.settings;
    const status = statusOf(job) || this.newStatus();
    const at = endStep(status, s);
    const dot = el.createSpan({ cls: "jobvault-status-dot" });
    dot.setCssStyles({ backgroundColor: fill(at.label) });
    el.createSpan({ text: status });
    if (at.kind === "open" && s.stages[at.stage!].rounds && stageDates(job.fm, s.stages[at.stage!]).length) {
      const h = hint(job, at, s);
      el.createSpan({ cls: "jobvault-status-hint", text: ` · ${h}` });
    }
    el.show();
  }

  private newStatus() {
    return this.settings.beforeStatuses[0] ?? "saved";
  }

  /** Existing keys a stage's property goes after: the stages before it, latest first, then the status. */
  private keysBefore(stage: number): string[] {
    const earlier = this.settings.stages.slice(0, stage).reverse();
    return [...earlier.flatMap((x) => (x.rounds ? [9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `${x.property}${n}`) : [x.property])), FIELDS.status];
  }

  /** Record the next round of a stage in the note text. */
  private addRound(t: string, stage: number, value: string): { text: string; key: string; n: number } {
    const { property } = this.settings.stages[stage];
    let n = 1;
    while (fmHas(t, `${property}${n}`)) n++;
    const key = `${property}${n}`;
    return { text: setKey(t, key, value, [`${property}${n - 1}`, ...this.keysBefore(stage)]), key, n };
  }

  private fileOf(job: Job): TFile {
    const f = this.app.vault.getAbstractFileByPath(job.path);
    if (!(f instanceof TFile)) throw new Error(`${job.path} no longer exists`);
    return f;
  }

  private byRecent = (a: Job, b: Job) => lastActivity(b, this.settings).localeCompare(lastActivity(a, this.settings));

  /** Run `fn` on the application of the active note, or on one picked from a list. */
  private async withJob(fn: (job: Job) => void, filter: (job: Job) => boolean = () => true) {
    const jobs = (await this.loadJobs()).filter(filter);
    const active = this.app.workspace.getActiveFile();
    const here = active && jobs.find((j) => active.path.startsWith(`${this.root()}/${j.folder}/`));
    if (here) return fn(here);
    if (!jobs.length) return new Notice("JobVault: no applications found");
    new JobSuggest(this.app, jobs.sort(this.byRecent), fn).open();
  }

  openJobs(jobs: Job[], e: MouseEvent) {
    const open = (j: Job) => void this.app.workspace.getLeaf(Keymap.isModEvent(e)).openFile(this.fileOf(j));
    if (jobs.length === 1) return open(jobs[0]);
    const menu = new Menu();
    for (const j of [...jobs].sort((a, b) => a.company.localeCompare(b.company)))
      menu.addItem((i) => i.setTitle(`${j.company} — ${j.role}`).onClick(() => open(j)));
    menu.showAtMouseEvent(e);
  }

  /** Show the flow tab: the open one if there is one, else a new tab. */
  async openFlow() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await workspace.revealLeaf(leaf);
  }

  showProblems(problems: Problem[]) {
    new AttentionModal(this.app, problems, (path) => {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) void this.app.workspace.getLeaf("tab").openFile(file);
    }).open();
  }

  // ---------- agent instructions ----------

  async writeAgentInstructions() {
    try {
      const path = normalizePath(`${this.root()}/AGENTS.md`);
      const text = agentInstructions(this.settings);
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) await this.app.vault.process(file, (t) => withInstructions(t, text));
      else {
        await this.ensureFolder(this.root());
        await this.app.vault.create(path, withInstructions("", text));
      }
      new Notice(`JobVault: wrote ${path}`);
    } catch (e) {
      console.error(e);
      new Notice(`JobVault: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // ---------- status ----------

  private statusModal(job: Job) {
    const s = this.settings;
    let status = statusOf(job) || this.newStatus();
    let date = today();
    let note = "";
    let round = false;
    new FormModal(this.app, `${job.company} — ${job.role}`, (el) => {
      let roundRow: Setting | null = null;
      const showRound = () => {
        const x = s.stages[stageIndex(status, s)];
        roundRow?.settingEl.toggle(!!x?.rounds && !stageDates(job.fm, x).length);
      };
      new Setting(el).setName("Status").addDropdown((d) => {
        for (const x of new Set([...allStatuses(s), status])) d.addOption(x, x);
        d.setValue(status).onChange((v) => {
          status = v;
          showRound();
        });
      });
      textField(el, "Date", date, (v) => (date = v), { type: "date" });
      textField(el, "Log note", "", (v) => (note = v), { placeholder: "status → …", focus: true });
      roundRow = new Setting(el)
        .setName("Record this date as round 1")
        .setDesc("Without a recorded round, the stage leaves the flow when the status moves on. \"Add interview\" records one with a time.")
        .addToggle((t) => t.setValue(round).onChange((v) => (round = v)));
      showRound();
    }, "Update", () => this.updateStatus(job, status, date, note, round)).open();
  }

  async updateStatus(job: Job, status: string, date: string, note: string, round = false) {
    const s = this.settings;
    const i = stageIndex(status, s);
    const stage = s.stages[i];
    if (!parseDate(date)) throw new Error("the date is not valid");
    await this.app.vault.process(this.fileOf(job), (t) => {
      t = setKey(t, FIELDS.status, status);
      if (stage && !stage.rounds && !fmHas(t, stage.property)) t = setKey(t, stage.property, date, this.keysBefore(i));
      if (stage?.rounds && round && !fmHas(t, `${stage.property}1`)) t = this.addRound(t, i, date).text;
      return appendLog(t, s.logHeading, date, note.trim() || `status → ${status}`);
    });
    new Notice(`${job.company}: ${status}`);
  }

  // ---------- interview ----------

  private interviewModal(job: Job) {
    const s = this.settings;
    const withRounds = s.stages.map((x, i) => ({ x, i })).filter(({ x }) => x.rounds);
    if (!withRounds.length) return new Notice("JobVault: no stage has rounds. Turn them on for one in the settings.");
    let stage = withRounds[withRounds.length - 1].i;
    const prepPath = normalizePath(`${this.root()}/${job.folder}/${s.prepNoteName}`);
    const prepExists = this.app.vault.getAbstractFileByPath(prepPath) instanceof TFile;
    let date = today(), time = "10:00", meeting = "", note = "", makePrep = !prepExists;
    new FormModal(this.app, `Interview — ${job.company}`, (el) => {
      if (withRounds.length > 1)
        new Setting(el).setName("Stage").addDropdown((d) => {
          for (const { x, i } of withRounds) d.addOption(String(i), x.label);
          d.setValue(String(stage)).onChange((v) => (stage = Number(v)));
        });
      textField(el, "Date", date, (v) => (date = v), { type: "date" });
      textField(el, "Time", time, (v) => (time = v), { type: "time" });
      textField(el, "Meeting link", "", (v) => (meeting = v.trim()), { placeholder: "Optional" });
      textField(el, "Log note", "", (v) => (note = v), { placeholder: "Optional, e.g. who or format" });
      if (!prepExists)
        new Setting(el).setName(`Create ${s.prepNoteName}`).addToggle((t) => t.setValue(makePrep).onChange((v) => (makePrep = v)));
    }, "Add", async () => {
      const when = parseDate(`${date}T${time}`);
      if (!when || !/^\d{2}:\d{2}$/.test(time)) throw new Error("date and time are required");
      const { status } = s.stages[stage];
      let n = 1;
      await this.app.vault.process(this.fileOf(job), (t) => {
        const added = this.addRound(t, stage, `${date}T${time}:00`);
        n = added.n;
        t = added.text;
        if (meeting) t = setKey(t, FIELDS.meeting, meeting, [added.key]);
        // Never move an application back from a later stage.
        if (stageIndex(fmGet(t, FIELDS.status), s) <= stage) t = setKey(t, FIELDS.status, status);
        if (makePrep || prepExists) t = setKey(t, FIELDS.prep, true, [FIELDS.meeting]);
        const extra = note.trim() ? `, ${note.trim()}` : "";
        return appendLog(t, s.logHeading, today(), `${status} round ${n} booked: ${longDateTime(when)}${extra}`);
      });
      if (makePrep && !prepExists) {
        await this.app.vault.create(prepPath,
          `# ${job.company} interview prep: ${job.role}\n\n- **When**: ${longDateTime(when, true)}\n- **Who**:\n- **Format**:\n\n## Questions to ask\n\n`);
      }
      new Notice(`${job.company}: round ${n} on ${shortDate(date)}`);
    }).open();
  }

  // ---------- new application ----------

  async newApplication() {
    const s = this.settings;
    const jobs = (await this.loadJobs()).sort(this.byRecent);
    const v = { company: "", role: "", location: "", country: "", url: "", from: "" };
    let preview: HTMLElement | null = null;
    const name = () => folderName(s.folderPattern, v);
    const update = () => preview?.setText(`${this.root()}/${name()}/ (choose carefully: the folder name is meant to stay)`);
    new FormModal(this.app, "New application", (el) => {
      textField(el, "Company", "", (x) => { v.company = x; update(); }, { focus: true });
      textField(el, "Role", "", (x) => { v.role = x; update(); }, { desc: "Short form, used in the folder name" });
      textField(el, "Location", "", (x) => { v.location = x; update(); }, { placeholder: "City" });
      textField(el, "Country", "", (x) => (v.country = x));
      textField(el, "Listing URL", "", (x) => (v.url = x.trim()));
      if (s.copyFiles.length && jobs.length)
        new Setting(el)
          .setName("Copy files from")
          .setDesc(`${s.copyFiles.join(" + ")} from an earlier application, to tailor`)
          .addDropdown((d) => {
            d.addOption("", "None");
            for (const j of jobs) d.addOption(j.folder, j.folder);
            d.onChange((x) => (v.from = x));
          });
      preview = el.createDiv({ cls: "jobvault-muted" });
      update();
    }, "Create", async () => {
      if (!v.company.trim() || !v.role.trim()) throw new Error("company and role are required");
      if (/[\\/:*?"<>|#^[\]]/.test(name())) throw new Error("the folder name has a character Obsidian cannot use");
      const dir = normalizePath(`${this.root()}/${name()}`);
      if (this.app.vault.getAbstractFileByPath(dir)) throw new Error("that folder already exists");
      await this.ensureFolder(this.root());
      await this.app.vault.createFolder(dir);

      const f = FIELDS;
      let t = fillTemplate(await this.templateText(), today());
      for (const [key, val] of [[f.company, v.company], [f.role, v.role], [f.location, v.location], [f.country, v.country], [f.url, v.url]])
        if (val.trim()) t = setKey(t, key, val.trim(), [f.status]);
      if (v.from) {
        const copied = await this.copyFiles(v.from, dir);
        if (copied.length) t = appendLog(t, s.logHeading, today(), `${copied.join(" + ")} copied from ${v.from}, to tailor`);
      }
      const file = await this.app.vault.create(`${dir}/${s.noteName}`, t);
      await this.app.workspace.getLeaf(false).openFile(file);
    }).open();
  }

  private async ensureFolder(path: string) {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (dir && !this.app.vault.getAbstractFileByPath(dir)) await this.app.vault.createFolder(dir);
    }
  }

  private async templateText(): Promise<string> {
    const s = this.settings;
    const file = s.templatePath ? this.app.vault.getAbstractFileByPath(normalizePath(s.templatePath)) : null;
    if (file instanceof TFile) return this.app.vault.read(file);
    const f = FIELDS;
    const first = s.stages[0];
    const keys = [f.company, f.role, f.location, f.country, f.status, ...(first.rounds ? [] : [first.property]), f.url];
    const fm = keys.map((k) => (k === f.status ? `${k}: ${this.newStatus()}` : `${k}:`)).join("\n");
    return `---\n${fm}\n---\n\n## ${s.logHeading}\n\n- {{date}} saved listing\n`;
  }

  private async copyFiles(fromFolder: string, dir: string): Promise<string[]> {
    const copied: string[] = [];
    for (const name of this.settings.copyFiles) {
      const from = normalizePath(`${this.root()}/${fromFolder}/${name}`);
      const file: TAbstractFile | null = this.app.vault.getAbstractFileByPath(from);
      const exists = file instanceof TFile || (await this.app.vault.adapter.exists(from));
      if (!exists) continue;
      const to = normalizePath(`${dir}/${name}`);
      await this.ensureFolder(to.slice(0, to.lastIndexOf("/")));
      // Files Obsidian does not index (e.g. a Makefile) are not TFiles: copy those through the adapter.
      if (file instanceof TFile) await this.app.vault.copy(file, to);
      else await this.app.vault.adapter.copy(from, to);
      copied.push(name);
    }
    return copied;
  }

  // ---------- stale ----------

  async stale() {
    const s = this.settings;
    const items: StaleItem[] = (await this.loadJobs())
      .filter((j) => statusOf(j) === s.stages[0].status)
      .map((job) => {
        const last = lastActivity(job, s);
        return { job, last, lastLabel: shortDate(last), days: daysSince(last) };
      })
      .filter((x) => x.last && x.days >= s.staleDays)
      .sort((a, b) => a.last.localeCompare(b.last));
    new StaleModal(this.app, s.staleDays, s.staleOutcome, items,
      (job, e) => this.openJobs([job], e),
      (item) => this.updateStatus(item.job, s.staleOutcome, today(), `marked ${s.staleOutcome}: no reply since ${item.lastLabel}`),
    ).open();
  }
}
