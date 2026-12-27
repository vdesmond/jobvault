import { normalizePath, type TFile } from "obsidian";
import { checkJob, looksLikeApplication, type Problem } from "./core/check";
import { lastActivity, makeJob, type Job } from "./core/model";
import type JobVaultPlugin from "./main";

/** Reads the applications from the vault. */
export class ApplicationStore {
  constructor(private plugin: JobVaultPlugin) {}

  get root() {
    return normalizePath(this.plugin.settings.jobsFolder);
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

  async get(folder: string): Promise<Job | null> {
    const file = this.noteIn(folder);
    return file ? (await this.read(folder, file)).job : null;
  }

  /** All applications, and what is wrong with their notes. */
  async load(): Promise<{ jobs: Job[]; problems: Problem[] }> {
    const { app, settings } = this.plugin;
    const jobs: Job[] = [];
    const problems: Problem[] = [];
    for (const { name, path } of app.vault.getFolderByPath(this.root)?.children ?? []) {
      if (!app.vault.getFolderByPath(path)) continue;
      const file = this.noteIn(name);
      if (!file) {
        if (looksLikeApplication(name, settings)) problems.push({ folder: name, path: null, issues: [`No ${settings.noteName} in the folder`] });
        continue;
      }
      const { job, text, indexed } = await this.read(name, file);
      jobs.push(job);
      const issues = indexed ? checkJob(job, text, settings) : [];
      if (issues.length) problems.push({ folder: name, path: file.path, issues });
    }
    return { jobs, problems };
  }

  /** All applications, the most recently active first. */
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

  async ensureFolder(path: string) {
    const { vault } = this.plugin.app;
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (dir && !vault.getAbstractFileByPath(dir)) await vault.createFolder(dir);
    }
  }

  private noteIn(folder: string): TFile | null {
    return this.plugin.app.vault.getFileByPath(normalizePath(`${this.root}/${folder}/${this.plugin.settings.noteName}`));
  }

  private async read(folder: string, file: TFile) {
    const { app, settings } = this.plugin;
    const cache = app.metadataCache.getFileCache(file);
    const text = await app.vault.cachedRead(file);
    return { job: makeJob(folder, file.path, cache?.frontmatter, text, settings), text, indexed: !!cache };
  }
}
