import { isDate } from "./dates";
import { logLines } from "./log";
import { folderRegex, has, hasApplied, stageDates, stageIndex, type Job } from "./model";
import { allStatuses, type JobVaultSettings } from "./settings";

/** A note the flow would skip or misplace. */
export interface Problem {
  folder: string;
  /** Vault path of the note, or null when it is missing. */
  path: string | null;
  issues: string[];
  /** It is about the agent instructions, which can be written again. */
  instructions?: boolean;
}

export function checkJob(job: Job, text: string, s: JobVaultSettings): string[] {
  if (!Object.keys(job.fm).length) return ["The properties are missing or are not valid YAML"];
  const issues: string[] = [];
  const status = job.status;
  const statuses = allStatuses(s);
  if (!status) issues.push("No status");
  else if (!statuses.includes(status)) {
    const close = statuses.find((x) => x.toLowerCase() === status.toLowerCase());
    issues.push(`Unknown status "${status}"${close ? `, should be "${close}"` : ""}`);
  }

  const first = s.stages[0];
  const firstKey = first.rounds ? `${first.property}1` : first.property;
  if (hasApplied(job, s)) {
    if (s.beforeStatuses.includes(status)) issues.push(`Status is "${status}", but "${firstKey}" is set`);
  } else {
    // An outcome without a date can be right: closed before applying. Not if it got anywhere.
    const got = stageIndex(status, s) >= 0
      || s.stages.some((x) => stageDates(job.fm, x).length)
      || job.logs.some((l) => l.text.toLowerCase().split(/[^\p{L}\p{N}_-]+/u)[0] === first.status.toLowerCase());
    if (got) issues.push(`Not in the flow: "${firstKey}" is not set`);
  }
  for (const x of s.stages)
    for (const d of stageDates(job.fm, x)) if (!isDate(d)) issues.push(`"${d}" is not a date (${x.label})`);

  // Quoted in the YAML, a rating is text and does not sort with the others.
  const rating = job.fm[s.properties.rating];
  if (has(rating) && typeof rating !== "number") issues.push(`Rating "${String(rating)}" is text, should be a number without quotes`);

  issues.push(...checkLog(text, s.logHeading));
  return issues;
}

function checkLog(text: string, heading: string): string[] {
  const log = logLines(text, heading);
  if (!log) return [`No "${heading}" section`];
  // Indented bullets are details of the line above them.
  const undated = log.filter((l) => /^[-*] /.test(l) && !isDate(l.slice(2, 12)));
  return undated.length ? [`Log line without a date: "${undated[0].slice(2, 62)}"${undated.length > 1 ? ` (+${undated.length - 1} more)` : ""}`] : [];
}

/** A folder without a tracking note is a problem only if it is named like an application. */
export const looksLikeApplication = (folder: string, s: JobVaultSettings) => {
  const g = folderRegex(s.folderPattern).exec(folder)?.groups;
  return !!g && has(g.company);
};
