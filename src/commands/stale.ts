import { daysSince, shortDate, today } from "../core/dates";
import { lastActivity, statusOf } from "../core/model";
import type JobVaultPlugin from "../main";
import { StaleModal } from "../ui/modals";
import { updateStatus } from "./status";

export async function openStaleList(plugin: JobVaultPlugin) {
  const { app, settings: s, store } = plugin;
  const items = (await store.load()).jobs
    .filter((j) => statusOf(j) === s.stages[0].status)
    .map((job) => {
      const last = lastActivity(job, s);
      return { job, last, lastLabel: shortDate(last), days: daysSince(last) };
    })
    .filter((x) => x.last && x.days >= s.staleDays)
    .sort((a, b) => a.last.localeCompare(b.last));
  new StaleModal(app, s.staleDays, s.staleOutcome, items,
    (job, e) => plugin.openJobs([job], e),
    (item) => updateStatus(plugin, item.job, s.staleOutcome, today(), `marked ${s.staleOutcome}: no reply since ${item.lastLabel}`),
  ).open();
}
