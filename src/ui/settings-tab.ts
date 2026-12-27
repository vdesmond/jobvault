import { App, PluginSettingTab, Setting, type DropdownComponent } from "obsidian";
import { writeAgentInstructions } from "../commands/agent-instructions";
import { DEFAULT_SETTINGS, type Stage } from "../core/settings";
import type JobVaultPlugin from "../main";

const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

export class JobVaultSettingTab extends PluginSettingTab {
  private openStage: Stage | null = null;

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

    text("Applications folder", "One subfolder per application.", () => s.jobsFolder, (v) => (s.jobsFolder = v || DEFAULT_SETTINGS.jobsFolder));
    text("Application note", "Name of the tracking note inside each application folder.", () => s.noteName, (v) => (s.noteName = v || DEFAULT_SETTINGS.noteName));
    text("Template", "Template for new application notes. {{date}} becomes today. Leave empty for a built-in one.", () => s.templatePath, (v) => (s.templatePath = v));
    text("Folder name pattern", "Name of a new application folder. Placeholders: {company} {role} {location}.", () => s.folderPattern, (v) => (s.folderPattern = v || DEFAULT_SETTINGS.folderPattern));
    text("Log heading", "Heading of the dated log list (\"- YYYY-MM-DD …\"). It must be the last section of the note.", () => s.logHeading, (v) => (s.logHeading = v || DEFAULT_SETTINGS.logHeading));
    text("Interview prep note", "Created by \"Add interview\" in the application folder.", () => s.prepNoteName, (v) => (s.prepNoteName = v || DEFAULT_SETTINGS.prepNoteName));
    text("Files to copy", "Comma-separated paths inside an application folder. \"New application\" can copy them from an earlier application.", () => s.copyFiles.join(", "), (v) => (s.copyFiles = list(v)));
    new Setting(containerEl)
      .setName("Agent instructions")
      .setDesc("Writes AGENTS.md in the applications folder: the note format, from these settings. Write it again after changing them.")
      .addButton((b) => b.setButtonText("Write").onClick(() => void writeAgentInstructions(this.plugin)));

    new Setting(containerEl).setName("Statuses").setHeading();
    text("Before applying", "Comma-separated, not drawn in the flow. The first one is the status of a new application.", () => s.beforeStatuses.join(", "),
      (v) => (s.beforeStatuses = list(v).length ? list(v) : [...DEFAULT_SETTINGS.beforeStatuses]));
    let stale: DropdownComponent | null = null;
    const fillStale = () => {
      if (!stale) return;
      stale.selectEl.empty();
      for (const x of new Set([...s.outcomes, s.staleOutcome])) stale.addOption(x, x);
      stale.setValue(s.staleOutcome);
    };
    text("Outcomes", "Comma-separated, any words you like: how an application can end. Drawn in this order.", () => s.outcomes.join(", "), (v) => {
      s.outcomes = list(v);
      fillStale();
    });
    new Setting(containerEl)
      .setName("Mark stale applications as")
      .setDesc("The outcome set by \"Stale applications\".")
      .addDropdown((d) => {
        stale = d;
        fillStale();
        d.onChange(async (v) => {
          s.staleOutcome = v;
          await this.plugin.saveSettings();
        });
      });
    new Setting(containerEl)
      .setName("Stale after (days)")
      .setDesc("\"Stale applications\" lists those still at the first stage with no log activity for this long.")
      .addText((t) =>
        t.setValue(String(s.staleDays)).onChange(async (v) => {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) {
            s.staleDays = Math.round(n);
            await this.plugin.saveSettings();
          }
        }),
      );

    this.stages(containerEl);
  }

  /** The pipeline editor: one collapsible block per stage. */
  private stages(containerEl: HTMLElement) {
    const { stages } = this.plugin.settings;
    const save = () => this.plugin.saveSettings();
    const redraw = async (open?: Stage) => {
      await save();
      this.openStage = open ?? null;
      const top = containerEl.scrollTop;
      this.display();
      containerEl.scrollTop = top;
    };

    new Setting(containerEl)
      .setName("Stages")
      .setHeading()
      .setDesc("The columns of the flow, in order. An application passes through the stages it has a date for and skips the others.")
      .addButton((b) => b.setButtonText("Add stage").onClick(() => {
        const stage: Stage = { label: "New stage", status: "new-stage", property: "new_stage", openLabel: "At new stage", rounds: false, splitRounds: false };
        stages.push(stage);
        void redraw(stage);
      }));

    stages.forEach((stage, i) => {
      const box = containerEl.createEl("details", { cls: "jobvault-stage" });
      box.open = stage === this.openStage;
      const summary = box.createEl("summary");
      const title = () => {
        summary.empty();
        summary.createSpan({ text: stage.label });
        summary.createSpan({ cls: "jobvault-muted", text: ` ${stage.status} · ${stage.property}${stage.rounds ? "1, 2, …" : ""}` });
      };
      title();
      const text = (name: string, desc: string, key: "label" | "status" | "property" | "openLabel") =>
        new Setting(box).setName(name).setDesc(desc).addText((t) =>
          t.setValue(stage[key]).onChange(async (v) => {
            if (!v.trim()) return; // a stage needs all four: keep the last value
            stage[key] = v.trim();
            title();
            await save();
          }));
      text("Label", "Name in the flow.", "label");
      text("Status", "Status of an application that is at this stage now.", "status");
      text("Property", "Date that records the stage was reached, so it stays in the flow after the status moves on. With rounds: the prefix before the number.", "property");
      text("Label while there", "For applications still at this stage.", "openLabel");
      new Setting(box).setName("Has rounds").setDesc("It can happen several times: property1, property2, …").addToggle((t) =>
        t.setValue(stage.rounds).onChange((v) => {
          stage.rounds = v;
          void redraw(stage);
        }));
      if (stage.rounds)
        new Setting(box).setName("Show rounds separately").setDesc("One column per round instead of one for the stage.").addToggle((t) =>
          t.setValue(stage.splitRounds).onChange(async (v) => {
            stage.splitRounds = v;
            await save();
          }));
      const move = (to: number) => () => {
        stages.splice(to, 0, ...stages.splice(i, 1));
        void redraw(stage);
      };
      new Setting(box)
        .addExtraButton((b) => b.setIcon("arrow-up").setTooltip("Move earlier").setDisabled(i === 0).onClick(move(i - 1)))
        .addExtraButton((b) => b.setIcon("arrow-down").setTooltip("Move later").setDisabled(i === stages.length - 1).onClick(move(i + 1)))
        .addExtraButton((b) => b.setIcon("trash-2").setTooltip("Remove stage").setDisabled(stages.length === 1).onClick(() => {
          stages.splice(i, 1);
          void redraw();
        }));
    });
  }
}
