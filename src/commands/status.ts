import { Notice, Setting } from "obsidian";
import { parseDate, today } from "../core/dates";
import { addRound, appendLog, fmHas, setKey, stageAnchors } from "../core/edits";
import { stageDates, stageIndex, statusOf, type Job } from "../core/model";
import { allStatuses, FIELDS, newStatus } from "../core/settings";
import type JobVaultPlugin from "../main";
import { FormModal, textField } from "../ui/modals";

export function openStatusForm(plugin: JobVaultPlugin, job: Job) {
  const s = plugin.settings;
  let status = statusOf(job) || newStatus(s);
  let date = today();
  let note = "";
  let round = false;
  new FormModal(plugin.app, `${job.company} — ${job.role}`, (el) => {
    let roundRow: Setting | null = null;
    const showRound = () => {
      const stage = s.stages[stageIndex(status, s)];
      roundRow?.settingEl.toggle(!!stage?.rounds && !stageDates(job.fm, stage).length);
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
  }, "Update", () => updateStatus(plugin, job, status, date, note, round)).open();
}

export async function updateStatus({ app, settings: s, store }: JobVaultPlugin, job: Job, status: string, date: string, note: string, round = false) {
  if (!parseDate(date)) throw new Error("the date is not valid");
  const i = stageIndex(status, s);
  const stage = s.stages[i];
  await app.vault.process(store.fileOf(job), (t) => {
    t = setKey(t, FIELDS.status, status);
    if (stage && !stage.rounds && !fmHas(t, stage.property)) t = setKey(t, stage.property, date, stageAnchors(i, s));
    if (stage?.rounds && round && !fmHas(t, `${stage.property}1`)) t = addRound(t, i, date, s).text;
    return appendLog(t, s.logHeading, date, note.trim() || `status → ${status}`);
  });
  new Notice(`${job.company}: ${status}`);
}
