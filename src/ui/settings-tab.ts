import { App, Notice, PluginSettingTab, Setting, type DropdownComponent, type TextComponent } from "obsidian";
import { writeAgentInstructions } from "../commands/agent-instructions";
import { offerNoteRename, offerRename } from "../commands/rename";
import { fieldKeyRename, renameKeys, renameStatus, stageKeyRename } from "../core/edits";
import { DEFAULT_SETTINGS, FIELDS, type Field, type Stage } from "../core/settings";
import type JobVaultPlugin from "../main";

const isKey = (name: string) => /^[^\s:#"'\[\]{}-][^:#]*$/.test(name);
const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

export class JobVaultSettingTab extends PluginSettingTab {
  private openStage: Stage | null = null;
  /** Runs when the name being edited is final. */
  private finishEdit: (() => void) | null = null;

  constructor(app: App, private plugin: JobVaultPlugin) {
    super(app, plugin);
  }

  /** Closing the settings does not always blur the field first. */
  hide() {
    this.finish();
    super.hide();
  }

  private finish() {
    const done = this.finishEdit;
    this.finishEdit = null;
    done?.();
  }

  /**
   * Call `onRename` with the old name once a field is left with a new one. Every keystroke is saved, so when
   * the final text is not accepted, the old name comes back rather than the last accepted part of it.
   */
  private onRenamed(t: TextComponent, get: () => string, set: (v: string) => void, onRename: (from: string, to: string) => unknown, fallback = "") {
    t.inputEl.addEventListener("focus", () => {
      const from = get();
      this.finishEdit = () => {
        const typed = t.getValue().trim(), to = get();
        const accepted = typed === to || (!typed && to === fallback);
        if (!accepted) {
          set(from);
          void this.plugin.saveSettings();
          if (typed) new Notice(`JobVault: "${typed}" is already used or not a valid name`);
        }
        t.setValue(get());
        if (accepted && to !== from) void onRename(from, to);
      };
    });
    t.inputEl.addEventListener("blur", () => this.finish());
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
    text("Application note", "Name of the tracking note inside each application folder. Can use {company} {role} {location}, as they are in the folder name.", () => s.noteName, (v) => (s.noteName = v || DEFAULT_SETTINGS.noteName))
      .then((x) => this.onRenamed(x.components[0] as TextComponent, () => s.noteName, (v) => (s.noteName = v), (noteName) => offerNoteRename(this.plugin, { noteName }), DEFAULT_SETTINGS.noteName));
    text("Template", "Template for new application notes. {{date}} becomes today. Leave empty for a built-in one.", () => s.templatePath, (v) => (s.templatePath = v));
    text("Folder name pattern", "Name of a new application folder. Placeholders: {company} {role} {location}.", () => s.folderPattern, (v) => (s.folderPattern = v || DEFAULT_SETTINGS.folderPattern))
      .then((x) => this.onRenamed(x.components[0] as TextComponent, () => s.folderPattern, (v) => (s.folderPattern = v), (folderPattern) => offerNoteRename(this.plugin, { folderPattern }), DEFAULT_SETTINGS.folderPattern));
    text("Log heading", "Heading of the dated log list (\"- YYYY-MM-DD …\").", () => s.logHeading, (v) => (s.logHeading = v || DEFAULT_SETTINGS.logHeading));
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
    this.properties(containerEl);
  }

  private properties(containerEl: HTMLElement) {
    const s = this.plugin.settings;
    new Setting(containerEl)
      .setName("Property names")
      .setHeading()
      .setDesc("For notes that already use other names. The dates of the stages are set above.");
    const box = containerEl.createEl("details", { cls: "jobvault-stage" });
    box.createEl("summary", { text: "Names" });
    for (const field of Object.keys(FIELDS) as Field[])
      new Setting(box).setName(field[0].toUpperCase() + field.slice(1)).addText((t) => {
        t.setPlaceholder(FIELDS[field]).setValue(s.properties[field]).onChange(async (v) => {
          const name = v.trim() || FIELDS[field];
          if (!isKey(name) || this.usedKeys().filter((k) => k !== s.properties[field]).includes(name)) return;
          s.properties[field] = name;
          await this.plugin.saveSettings();
        });
        this.onRenamed(t, () => s.properties[field], (v) => (s.properties[field] = v), (from, to) =>
          offerRename(this.plugin, from, to, (x) => renameKeys(x, fieldKeyRename(field, from, to, s))), FIELDS[field]);
      });
  }

  private usedKeys() {
    const s = this.plugin.settings;
    return [...Object.values(s.properties), ...s.stages.map((x) => x.property)];
  }

  private usedStatuses(except: Stage) {
    const s = this.plugin.settings;
    return [...s.beforeStatuses, ...s.stages.filter((x) => x !== except).map((x) => x.status), ...s.outcomes];
  }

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
        let n = 1;
        const suffix = (sep: string) => (n > 1 ? `${sep}${n}` : "");
        while (stages.some((x) => x.status === `new-stage${suffix("-")}` || x.property === `new_stage${suffix("_")}`)) n++;
        const stage: Stage = { label: `New stage${suffix(" ")}`, status: `new-stage${suffix("-")}`, property: `new_stage${suffix("_")}`, openLabel: "At new stage", rounds: false, splitRounds: false };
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
        new Setting(box).setName(name).setDesc(desc).addText((t) => {
          t.setValue(stage[key]).onChange(async (v) => {
            const value = v.trim();
            // A stage needs all four, and its status and property to itself.
            if (!value || (key === "property" && !isKey(value))) return;
            if (key === "status" && this.usedStatuses(stage).includes(value)) return;
            if (key === "property" && this.usedKeys().filter((k) => k !== stage.property).includes(value)) return;
            stage[key] = value;
            title();
            await save();
          });
          this.onRenamed(t, () => stage[key], (v) => { stage[key] = v; title(); }, (from, to) => {
            const s = this.plugin.settings;
            if (key === "status") return offerRename(this.plugin, from, to, (x) => renameStatus(x, from, to, s));
            if (key === "property") return offerRename(this.plugin, from, to, (x) => renameKeys(x, stageKeyRename(from, to, stage.rounds, s)));
          });
        });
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
