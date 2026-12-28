import { App, FuzzySuggestModal, Modal, Notice, Setting } from "obsidian";
import type { Problem } from "../core/check";
import type { Job } from "../core/model";

export function showError(e: unknown) {
  console.error(e);
  new Notice(`JobVault: ${e instanceof Error ? e.message : String(e)}`);
}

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

/** A form: `build` adds the fields, `onSubmit` runs on the button or Enter. An error keeps it open. */
export class FormModal extends Modal {
  constructor(
    app: App,
    private title: string,
    private build: (el: HTMLElement) => void,
    private submitText: string,
    private onSubmit: () => Promise<void>,
  ) {
    super(app);
  }

  onOpen() {
    this.titleEl.setText(this.title);
    this.build(this.contentEl);
    let busy = false;
    const submit = async () => {
      if (busy) return;
      busy = true;
      try {
        await this.onSubmit();
        this.close();
      } catch (e) {
        showError(e);
      } finally {
        busy = false;
      }
    };
    new Setting(this.contentEl).addButton((b) => b.setButtonText(this.submitText).setCta().onClick(submit));
    this.scope.register([], "Enter", (e) => {
      if (e.isComposing || (e.targetNode?.instanceOf(HTMLTextAreaElement))) return;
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

export class ConfirmModal extends Modal {
  constructor(app: App, private title: string, private text: string, private confirmText: string, private onConfirm: () => Promise<void>) {
    super(app);
  }

  onOpen() {
    this.titleEl.setText(this.title);
    this.contentEl.createEl("p", { text: this.text });
    new Setting(this.contentEl)
      .addButton((b) => b.setButtonText("Leave as is").onClick(() => this.close()))
      .addButton((b) => b.setButtonText(this.confirmText).setCta().onClick(() => {
        this.close();
        this.onConfirm().catch(showError);
      }));
  }

  onClose() {
    this.contentEl.empty();
  }
}

export class AttentionModal extends Modal {
  constructor(app: App, private problems: Problem[], private onOpenNote: (path: string) => void, private onWriteInstructions: () => Promise<void>) {
    super(app);
  }

  onOpen() {
    this.titleEl.setText("Needs attention");
    for (const { folder, path, issues, instructions } of this.problems) {
      const s = new Setting(this.contentEl).setName(folder);
      for (const text of issues) s.descEl.createDiv({ text });
      if (instructions)
        s.addButton((b) => b.setButtonText("Update").setCta().onClick(async () => {
          b.setDisabled(true);
          await this.onWriteInstructions();
          s.settingEl.remove();
          if (this.problems.length === 1) this.close();
        }));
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
          b.setDisabled(true);
          try {
            await this.onMark(item);
            s.settingEl.remove();
          } catch (e) {
            b.setDisabled(false);
            showError(e);
          }
        }),
      );
    }
  }

  onClose() {
    this.contentEl.empty();
  }
}
