import { normalizePath, type TFile } from "obsidian";
import { instructionsOutdated } from "./core/agent";
import { checkJob, looksLikeApplication, type Problem } from "./core/check";
import { appendLog } from "./core/log";
import { keepLineEndings } from "./core/edits";
import { lastActivity, makeJob, noteFileName, type Frontmatter, type Job } from "./core/model";
import type { JobVaultSettings } from "./core/settings";
import type JobVaultPlugin from "./main";

/** The settings that decide what the note of an application is called. */
type NoteNames = Pick<JobVaultSettings, "noteName" | "folderPattern">;

export class ApplicationStore {
  constructor(private plugin: JobVaultPlugin) {}

  get root() {
    return normalizePath(this.plugin.settings.jobsFolder);
  }

  get instructionsPath() {
    return `${this.root}/AGENTS.md`;
  }

  contains(path: string) {
    return path.startsWith(`${this.root}/`);
  }

  /** The application folder a vault path belongs to (the folder itself or anything inside it), or null. */
  folderOf(path: string | undefined): string | null {
    if (!path || !this.contains(path)) return null;
    const folder = path.slice(this.root.length + 1).split("/")[0];
    return this.noteIn(folder) ? folder : null;
  }

  isNote(path: string) {
    const folder = this.folderOf(path);
    return !!folder && this.noteIn(folder)?.path === path;
  }

  folders(): string[] {
    const { vault } = this.plugin.app;
    return (vault.getFolderByPath(this.root)?.children ?? []).filter((x) => vault.getFolderByPath(x.path)).map((x) => x.name);
  }

  notes(): TFile[] {
    return this.folders().map((f) => this.noteIn(f)).filter((f): f is TFile => !!f);
  }

  template(): TFile | null {
    const { app, settings } = this.plugin;
    if (!settings.templatePath) return null;
    const path = normalizePath(settings.templatePath);
    return app.vault.getFileByPath(path) ?? app.vault.getFileByPath(`${path}.md`);
  }

  /** The properties of an application, as far as Obsidian has indexed them. */
  frontmatterOf(folder: string): Frontmatter {
    const file = this.noteIn(folder);
    return (file && this.plugin.app.metadataCache.getFileCache(file)?.frontmatter) ?? {};
  }

  async get(folder: string): Promise<Job | null> {
    const file = this.noteIn(folder);
    return file ? (await this.read(folder, file)).job : null;
  }

  async load(): Promise<{ jobs: Job[]; problems: Problem[] }> {
    const { app, settings } = this.plugin;
    const jobs: Job[] = [];
    const problems: Problem[] = [];
    const instructions = app.vault.getFileByPath(this.instructionsPath);
    if (instructions && instructionsOutdated(await app.vault.cachedRead(instructions), settings))
      problems.push({ folder: "Agent instructions", path: instructions.path, issues: ["AGENTS.md does not match the current settings"], instructions: true });
    for (const name of this.folders()) {
      const file = this.noteIn(name);
      if (!file) {
        if (looksLikeApplication(name, settings)) problems.push({ folder: name, path: null, issues: [`No ${this.noteName(name)} in the folder`] });
        continue;
      }
      const { job, text, indexed } = await this.read(name, file);
      jobs.push(job);
      const issues = indexed ? checkJob(job, text, settings) : [];
      if (issues.length) problems.push({ folder: name, path: file.path, issues });
    }
    return { jobs, problems };
  }

  async recent(): Promise<Job[]> {
    const { settings } = this.plugin;
    const { jobs } = await this.load();
    return jobs.sort((a, b) => lastActivity(b, settings).localeCompare(lastActivity(a, settings)));
  }

  fileOf(job: Job): TFile {
    const file = this.plugin.app.vault.getFileByPath(job.path);
    if (!file) throw new Error(`${job.path} no longer exists`);
    return file;
  }

  /** Edit an application's note, then add a line to its log. */
  async update(job: Job, date: string, edit: (text: string) => { text: string; log: string }) {
    const { app, settings } = this.plugin;
    await app.vault.process(this.fileOf(job), (t) =>
      keepLineEndings(t, (x) => {
        const { text, log } = edit(x);
        return appendLog(text, settings.logHeading, date, log);
      }));
  }

  async ensureFolder(path: string) {
    const { vault } = this.plugin.app;
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (dir && !vault.getAbstractFileByPath(dir)) await vault.createFolder(dir);
    }
  }

  noteName(folder: string, names: Partial<NoteNames> = {}) {
    const { noteName, folderPattern } = { ...this.plugin.settings, ...names };
    return noteFileName(folder, noteName, folderPattern);
  }

  noteIn(folder: string, names?: Partial<NoteNames>): TFile | null {
    return this.plugin.app.vault.getFileByPath(normalizePath(`${this.root}/${folder}/${this.noteName(folder, names)}`));
  }

  private async read(folder: string, file: TFile) {
    const { app, settings } = this.plugin;
    const cache = app.metadataCache.getFileCache(file);
    const text = await app.vault.cachedRead(file);
    return { job: makeJob(folder, file.path, cache?.frontmatter, text, settings), text, indexed: !!cache };
  }
}
