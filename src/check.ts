// Finds notes the flow cannot read as intended, which it would otherwise skip or misplace silently.
import { isDate } from "./dates";
import { folderRegex, has, hasApplied, stageDates, stageIndex, statusOf, type Job } from "./model";
import { allStatuses, FIELDS, type JobVaultSettings } from "./settings";

export interface Problem {
  folder: string;
  /** Vault path of the note, or null when it is missing. */
  path: string | null;
  issues: string[];
}

/** What is wrong with one application's note; empty if it reads fine. */
export function checkJob(job: Job, text: string, s: JobVaultSettings): string[] {
  if (!Object.keys(job.fm).length) return ["The properties are missing or are not valid YAML"];
  const issues: string[] = [];
  const status = statusOf(job);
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
  const rating = job.fm[FIELDS.rating];
  if (has(rating) && typeof rating !== "number") issues.push(`Rating "${String(rating)}" is text, should be a number without quotes`);

  issues.push(...checkLog(text, s.logHeading));
  return issues;
}

function checkLog(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^#+ /.test(l) && l.replace(/^#+ /, "").trim() === heading);
  if (at < 0) return [`No "${heading}" section`];
  const issues: string[] = [];
  const log = lines.slice(at + 1);
  const next = log.find((l) => /^#+ /.test(l));
  if (next) issues.push(`"${next.replace(/^#+ /, "").trim()}" comes after the log, which must be the last section`);
  // Indented bullets are details of the line above them.
  const undated = (next ? log.slice(0, log.indexOf(next)) : log).filter((l) => /^[-*] /.test(l) && !isDate(l.slice(2, 12)));
  if (undated.length) issues.push(`Log line without a date: "${undated[0].slice(2, 62)}"${undated.length > 1 ? ` (+${undated.length - 1} more)` : ""}`);
  return issues;
}

/** A folder without a tracking note is a problem only if it is named like an application. */
export const looksLikeApplication = (folder: string, s: JobVaultSettings) => {
  const g = folderRegex(s.folderPattern).exec(folder)?.groups;
  return !!g && has(g.company);
};
