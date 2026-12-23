import { App, PluginSettingTab, Setting } from "obsidian";
import type JobVaultPlugin from "./main";
import { DEFAULT_SETTINGS, type FieldNames } from "./settings";

const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

export class JobVaultSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: JobVaultPlugin) {
    super(app, plugin);
  }

  display() {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();

    const text = (name: string, desc: string, get: () => string, set: (v: string) => void, placeholder = "") =>
      new Setting(containerEl).setName(name).setDesc(desc).addText((t) =>
        t.setPlaceholder(placeholder).setValue(get()).onChange(async (v) => {
          set(v.trim());
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl).setName("Files").setHeading();
    text("Applications folder", "One subfolder per application.", () => s.jobsFolder, (v) => (s.jobsFolder = v || DEFAULT_SETTINGS.jobsFolder));
    text("Application note", "Name of the tracking note inside each application folder.", () => s.noteName, (v) => (s.noteName = v || DEFAULT_SETTINGS.noteName));
    text("Template", "Template for new application notes. {{date}} becomes today. Leave empty for a built-in one.", () => s.templatePath, (v) => (s.templatePath = v));
    text("Flow note", "Note opened by \"Open application flow\".", () => s.flowNote, (v) => (s.flowNote = v || DEFAULT_SETTINGS.flowNote));
    text("Folder name pattern", "Name of a new application folder. Placeholders: {company} {role} {location}.", () => s.folderPattern, (v) => (s.folderPattern = v || DEFAULT_SETTINGS.folderPattern));
    text("Log heading", "Heading of the dated log list (\"- YYYY-MM-DD …\"). It must be the last section of the note.", () => s.logHeading, (v) => (s.logHeading = v || DEFAULT_SETTINGS.logHeading));
    text("Interview prep note", "Created by \"Add interview\" in the application folder.", () => s.prepNoteName, (v) => (s.prepNoteName = v || DEFAULT_SETTINGS.prepNoteName));
    text("Files to copy", "Comma-separated; \"New application\" copies them from an earlier application's subfolder below.", () => s.resumeFiles.join(", "), (v) => (s.resumeFiles = list(v)));
    text("Copy subfolder", "Subfolder those files live in.", () => s.resumeFolder, (v) => (s.resumeFolder = v));

    new Setting(containerEl).setName("Statuses").setHeading();
    text("Statuses", "Comma-separated, in pipeline order. Offered by \"Update status\".", () => s.statuses.join(", "), (v) => (s.statuses = list(v).length ? list(v) : DEFAULT_SETTINGS.statuses));
    text("New", "Status of a freshly saved listing.", () => s.newStatus, (v) => (s.newStatus = v || DEFAULT_SETTINGS.newStatus));
    text("Applied", "Waiting for a reply.", () => s.appliedStatus, (v) => (s.appliedStatus = v || DEFAULT_SETTINGS.appliedStatus));
    text("Interview", "Interviews ongoing.", () => s.interviewStatus, (v) => (s.interviewStatus = v || DEFAULT_SETTINGS.interviewStatus));
    text("Offer", "Offer received, not decided.", () => s.offerStatus, (v) => (s.offerStatus = v || DEFAULT_SETTINGS.offerStatus));
    text("Ghosted", "Set by \"Stale applications\".", () => s.ghostedStatus, (v) => (s.ghostedStatus = v || DEFAULT_SETTINGS.ghostedStatus));
    new Setting(containerEl)
      .setName("Stale after (days)")
      .setDesc("\"Stale applications\" lists applied ones with no log activity for this long.")
      .addText((t) =>
        t.setValue(String(s.staleDays)).onChange(async (v) => {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) {
            s.staleDays = Math.round(n);
            await this.plugin.saveSettings();
          }
        }),
      );

    new Setting(containerEl).setName("Properties").setHeading();
    const fields: [keyof FieldNames, string][] = [
      ["status", "Status"], ["company", "Company"], ["role", "Role"], ["location", "Location"], ["country", "Country"],
      ["url", "Listing URL"], ["applied", "Applied date"], ["offered", "Offer date"],
      ["interviewPrefix", "Interview prefix (rounds are prefix1, prefix2, …)"], ["meeting", "Meeting link"], ["prep", "Prep note checkbox"],
    ];
    for (const [key, name] of fields)
      text(name, "", () => s.fields[key], (v) => (s.fields[key] = v || DEFAULT_SETTINGS.fields[key]), DEFAULT_SETTINGS.fields[key]);
  }
}
