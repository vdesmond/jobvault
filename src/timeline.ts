// The timeline model: applications → rows of dated events, and where they go on a time axis. Pure, no Obsidian imports.
import { daysSince, isDate, isoDate, isoMinute, parseDate, shortDate } from "./dates";
import { endStep, hasApplied, reason, stageDates, statusOf, type Job } from "./model";
import type { JobVaultSettings } from "./settings";

const DAY = 86_400_000;
/** Smallest distance between two markers, so events on the same day stay apart. */
const MIN_GAP = 7;

export interface TimelineEvent {
  date: string;
  /** Index in the configured stages. */
  stage: number;
  /** Round number, or 0 for a stage without rounds. */
  round: number;
  /** The application is at this stage, but its date is not recorded: `date` is where the log first mentions it. */
  undated?: boolean;
}

export interface TimelineRow {
  job: Job;
  events: TimelineEvent[];
  /** Label of the outcome, or of the stage it is still at. */
  label: string;
  /** Date of the outcome, or null while the application is open. */
  end: string | null;
  /** Closed without an answer: the row fades out after the last activity instead of ending in a marker. */
  faded: boolean;
  /** Last recorded activity, not counting the line that closed it. */
  last: string;
  /** Short text after an open application. */
  hint: string;
}

export interface Timeline {
  /** Furthest stage first. */
  active: TimelineRow[];
  /** Most recently closed first. */
  closed: TimelineRow[];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole words; longer ones also with an ending ("interviews", "offered"). */
const mentions = (text: string, words: string[]) =>
  words.some((w) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(w)}${w.length > 3 ? "" : "(?![\\p{L}\\p{N}])"}`, "iu").test(text));
const day = (date: string) => date.slice(0, 10);

function makeRow(job: Job, s: JobVaultSettings, now: Date): TimelineRow | null {
  const events: TimelineEvent[] = s.stages.flatMap((x, stage) =>
    stageDates(job.fm, x).filter(isDate).map((date, i) => ({ date, stage, round: x.rounds ? i + 1 : 0 })));
  if (!events.some((e) => e.stage === 0)) return null;
  const today = isoDate(now);
  const byDate = (a: TimelineEvent, b: TimelineEvent) =>
    day(a.date).localeCompare(day(b.date)) || a.stage - b.stage || a.date.localeCompare(b.date);
  events.sort(byDate);

  const status = statusOf(job) || s.stages[0].status;
  const at = endStep(status, s);
  const logs = job.logs.filter((l) => isDate(l.date) && l.date <= today);
  if (at.kind === "open" && !events.some((e) => e.stage === at.stage)) {
    const { label, status: word } = s.stages[at.stage!];
    const from = day(events[0].date);
    const line = logs.find((l) => l.date >= from && mentions(l.text, [label, word]));
    events.push({ date: line?.date ?? today, stage: at.stage!, round: 0, undated: true });
    events.sort(byDate);
  }

  const why = reason(job);
  const faded = at.kind === "outcome" && status === s.staleOutcome;
  const active = [...events.map((e) => day(e.date)), ...logs.filter((l) => !faded || l !== why).map((l) => l.date)];
  const last = active.filter((d) => d <= today).sort().pop() ?? day(events[0].date);
  const end = at.kind === "outcome" ? (why && isDate(why.date) ? why.date : last) : null;
  return { job, events, label: at.label, end, faded, last, hint: end === null ? openHint(events, at.stage!, s, now) : "" };
}

function openHint(events: TimelineEvent[], stage: number, s: JobVaultSettings, now: Date): string {
  const next = events.find((e) => isFuture(e, now));
  if (next) return `next ${shortDate(next.date)}`;
  const here = events.filter((e) => e.stage === stage).pop()!;
  if (here.undated) return "no date yet";
  if (s.stages[stage].rounds) return `last ${shortDate(here.date)}`;
  const days = `${daysSince(here.date, now)}d`;
  return stage === 0 ? days : `${s.stages[stage].label.toLowerCase()} ${days}`;
}

/** A date without a time counts as past for the whole day. */
export const isFuture = (e: TimelineEvent, now: Date) =>
  e.date.length > 10 ? e.date.slice(0, 16) > isoMinute(now) : e.date > isoDate(now);

export function buildTimeline(jobs: Job[], s: JobVaultSettings, now = new Date()): Timeline {
  const rows = jobs.filter((j) => hasApplied(j, s)).map((j) => makeRow(j, s, now)).filter((r): r is TimelineRow => !!r);
  const at = (r: TimelineRow) => endStep(statusOf(r.job) || s.stages[0].status, s).stage ?? -1;
  const closedOn = (r: TimelineRow) => (r.faded ? r.last : r.end!);
  return {
    active: rows.filter((r) => r.end === null).sort((a, b) => at(b) - at(a) || a.events[0].date.localeCompare(b.events[0].date)),
    closed: rows.filter((r) => r.end !== null).sort((a, b) => closedOn(b).localeCompare(closedOn(a))),
  };
}

const time = (date: string) => parseDate(date)!.getTime();

/** First and last moment to show for these rows, with a little room around them. */
export function timeRange(rows: TimelineRow[], now: Date): [number, number] {
  const all = [now.getTime(), ...rows.flatMap((r) => r.events.map((e) => time(e.date)))];
  return [Math.min(...all) - 3 * DAY, Math.max(...all) + 2 * DAY];
}

export interface Mark {
  x: number;
  event: TimelineEvent;
  /** Not there yet, or without a date: drawn as an outline. */
  hollow: boolean;
}

export interface Band {
  from: number;
  to: number;
  /** Stage whose colour it has: the furthest one reached so far. */
  stage: number;
  /** Where the band starts to fade out, if it does. */
  fadeFrom?: number;
}

export interface RowShape {
  marks: Mark[];
  bands: Band[];
  /** From today to the last planned event. */
  ahead: { from: number; to: number; stage: number }[];
  /** The outcome marker, or null. */
  end: number | null;
  /** Where the row's last shape ends. */
  right: number;
}

/** Positions of one row, given the x of a moment in time. */
export function shapeRow(r: TimelineRow, x: (t: number) => number, now: Date, fadeDays: number): RowShape {
  const today = x(now.getTime());
  const past = r.events.filter((e) => !isFuture(e, now));
  const future = r.end === null ? r.events.filter((e) => isFuture(e, now)) : [];
  const marks: Mark[] = [];
  const place = (at: number, event: TimelineEvent, hollow: boolean) => {
    const prev = marks[marks.length - 1];
    marks.push({ x: prev ? Math.max(at, prev.x + MIN_GAP) : at, event, hollow });
  };
  for (const e of past) place(x(time(e.date)), e, !!e.undated);

  const lastMark = marks.length ? marks[marks.length - 1].x : today;
  let stop = today;
  if (r.faded) stop = Math.min(today, x(time(r.last) + fadeDays * DAY));
  else if (r.end !== null) stop = x(time(r.end));
  stop = Math.max(stop, lastMark + (r.end !== null && !r.faded ? MIN_GAP : 0));

  const bands: Band[] = [];
  let far = 0;
  marks.forEach((m, i) => {
    far = Math.max(far, m.event.stage);
    const to = i + 1 < marks.length ? marks[i + 1].x : stop;
    const band: Band = { from: m.x, to, stage: far };
    if (r.faded && i === marks.length - 1) band.fadeFrom = Math.min(to, Math.max(m.x, x(time(r.last))));
    if (to > m.x) bands.push(band);
  });

  const ahead: RowShape["ahead"] = [];
  let from = Math.max(today, lastMark);
  for (const e of future) {
    place(x(time(e.date)), e, true);
    const to = marks[marks.length - 1].x;
    ahead.push({ from, to, stage: e.stage });
    from = to;
  }
  return { marks, bands, ahead, end: r.end !== null && !r.faded ? stop : null, right: ahead.length ? from : stop };
}
