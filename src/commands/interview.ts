import { Notice, Setting, normalizePath } from "obsidian";
import { longDateTime, parseDate, shortDate, today } from "../core/dates";
import { addRound, fmGet, setKey } from "../core/edits";
import { meetingKey, stageIndex, type Job } from "../core/model";
import type JobVaultPlugin from "../main";
import { FormModal, textField } from "../ui/modals";

const withScheme = (link: string) => (!link || /^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`);

export function openInterviewForm({ app, settings: s, store }: JobVaultPlugin, job: Job) {
  const withRounds = s.stages.map((x, i) => ({ x, i })).filter(({ x }) => x.rounds);
  if (!withRounds.length) {
    new Notice("JobVault: no stage has rounds. Turn them on for one in the settings.");
    return;
  }
  let stage = withRounds[withRounds.length - 1].i;
  const prepPath = normalizePath(`${store.root}/${job.folder}/${s.prepNoteName}`);
  const prepExists = !!app.vault.getFileByPath(prepPath);
  let date = today(), time = "10:00", meeting = "", note = "", makePrep = !prepExists;

  new FormModal(app, `Interview — ${job.company}`, (el) => {
    if (withRounds.length > 1)
      new Setting(el).setName("Stage").addDropdown((d) => {
        for (const { x, i } of withRounds) d.addOption(String(i), x.label);
        d.setValue(String(stage)).onChange((v) => (stage = Number(v)));
      });
    textField(el, "Date", date, (v) => (date = v), { type: "date" });
    textField(el, "Time", time, (v) => (time = v), { type: "time" });
    textField(el, "Meeting link", "", (v) => (meeting = withScheme(v.trim())), { placeholder: "Optional" });
    textField(el, "Log note", "", (v) => (note = v), { placeholder: "Optional, e.g. who or format" });
    if (!prepExists)
      new Setting(el).setName(`Create ${s.prepNoteName}`).addToggle((t) => t.setValue(makePrep).onChange((v) => (makePrep = v)));
  }, "Add", async () => {
    const when = parseDate(`${date}T${time}`);
    if (!when || !/^\d{2}:\d{2}$/.test(time)) throw new Error("date and time are required");
    const { status } = s.stages[stage];
    let round = 1;
    await store.update(job, today(), (t) => {
      const added = addRound(t, stage, `${date}T${time}:00`, s);
      round = added.round;
      t = added.text;
      const link = meetingKey(added.key, s);
      if (meeting) t = setKey(t, link, meeting, [added.key]);
      // Never move an application back from a later stage.
      if (stageIndex(fmGet(t, s.properties.status), s) <= stage) t = setKey(t, s.properties.status, status);
      if (makePrep || prepExists) t = setKey(t, s.properties.prep, true, [link, added.key]);
      const extra = note.trim() ? `, ${note.trim()}` : "";
      return { text: t, log: `${status} round ${round} booked: ${longDateTime(when)}${extra}` };
    });
    if (makePrep && !prepExists)
      await app.vault.create(prepPath,
        `# ${job.company} interview prep: ${job.role}\n\n- **When**: ${longDateTime(when, true)}\n- **Who**:\n- **Format**:\n\n## Questions to ask\n\n`);
    new Notice(`${job.company}: round ${round} on ${shortDate(date)}`);
  }).open();
}
