import { App, FuzzySuggestModal, Modal, Notice, Setting } from "obsidian";
import type { Problem } from "./check";
import type { Job } from "./model";

export class JobSuggest extends FuzzySuggestModal<Job> {
  constructor(app: App, private jobs: Job[], private onPick: (job: Job) => void) {
    super(app);
    this.setPlaceholder("Pick an application");
  }
  getItems() {
    return this.jobs;
  }
  getItemText(job: Job) {
    return job.folder;
  }
  onChooseItem(job: Job) {
    this.onPick(job);
  }
}

/** A modal form: `build` adds the fields, `onSubmit` runs on the button or Enter; return false to keep it open. */
export class FormModal extends Modal {
  constructor(
    app: App,
    private title: string,
    private build: (el: HTMLElement) => void,
    private submitText: string,
    private onSubmit: () => Promise<boolean | void> | boolean | void,
  ) {
    super(app);
  }

  onOpen() {
    this.titleEl.setText(this.title);
    this.build(this.contentEl);
    const submit = async () => {
      try {
        if ((await this.onSubmit()) !== false) this.close();
      } catch (e) {
        console.error(e);
        new Notice(`JobVault: ${e instanceof Error ? e.message : String(e)}`);
      }
    };
    new Setting(this.contentEl).addButton((b) => b.setButtonText(this.submitText).setCta().onClick(submit));
    this.scope.register([], "Enter", (e) => {
      if (e.isComposing || (e.target instanceof HTMLElement && e.target.tagName === "TEXTAREA")) return;
      e.preventDefault();
      void submit();
      return false;
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

export interface FieldOpts {
  desc?: string;
  type?: string;
  placeholder?: string;
  focus?: boolean;
}

export function textField(el: HTMLElement, name: string, value: string, onChange: (v: string) => void, opts: FieldOpts = {}) {
  return new Setting(el)
    .setName(name)
    .setDesc(opts.desc ?? "")
    .addText((t) => {
      if (opts.type) t.inputEl.type = opts.type;
      if (opts.placeholder) t.setPlaceholder(opts.placeholder);
      t.setValue(value);
      t.onChange(onChange);
      if (opts.focus) window.setTimeout(() => t.inputEl.focus(), 0);
    });
}

/** Notes the flow cannot read as intended, each with the reasons. */
export class AttentionModal extends Modal {
  constructor(app: App, private problems: Problem[], private onOpenNote: (path: string) => void) {
    super(app);
  }

  onOpen() {
    this.titleEl.setText("Needs attention");
    for (const { folder, path, issues } of this.problems) {
      const s = new Setting(this.contentEl).setName(folder);
      for (const text of issues) s.descEl.createDiv({ text });
      if (path)
        s.addButton((b) => b.setButtonText("Open").onClick(() => {
          this.close();
          this.onOpenNote(path);
        }));
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}

export interface StaleItem {
  job: Job;
  last: string;
  lastLabel: string;
  days: number;
}

export class StaleModal extends Modal {
  constructor(
    app: App,
    private days: number,
    private outcome: string,
    private items: StaleItem[],
    private onOpenJob: (job: Job, e: MouseEvent) => void,
    private onMark: (item: StaleItem) => Promise<void>,
  ) {
    super(app);
  }

  onOpen() {
    this.titleEl.setText(`No reply for ${this.days}+ days`);
    if (!this.items.length) {
      this.contentEl.createEl("p", { cls: "jobvault-muted", text: "Nothing stale." });
      return;
    }
    for (const item of this.items) {
      const s = new Setting(this.contentEl)
        .setName(`${item.job.company} — ${item.job.role}`)
        .setDesc(`Last activity ${item.lastLabel} · ${item.days} days ago`);
      s.addButton((b) => b.setButtonText("Open").onClick((e) => this.onOpenJob(item.job, e)));
      s.addButton((b) =>
        b.setButtonText(`Mark ${this.outcome}`).setWarning().onClick(async () => {
          await this.onMark(item);
          s.settingEl.remove();
        }),
      );
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}
