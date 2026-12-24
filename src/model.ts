// The flow model: applications → stage paths → Sankey nodes and links. Pure, no Obsidian imports.
import { daysSince, isoMinute, shortDate } from "./dates";
import { FIELDS, type JobVaultSettings, type Stage } from "./settings";

export type Frontmatter = Record<string, unknown>;

export interface LogEntry {
  date: string;
  text: string;
}

export interface Job {
  /** Folder name of the application. */
  folder: string;
  /** Vault path of its tracking note. */
  path: string;
  fm: Frontmatter;
  company: string;
  role: string;
  logs: LogEntry[];
}

/** One step of an application's path: a stage it reached, or where it is now (still open, or an outcome). */
export interface Step {
  kind: "stage" | "open" | "outcome";
  label: string;
  /** Index in the configured stages (stage and open steps). */
  stage?: number;
  /** Round number, when the stage is drawn as one column per round. */
  round?: number;
  /** Status behind an outcome. */
  status?: string;
}

export interface FlowNode extends Step {
  id: string;
  col: number;
  jobs: Job[];
  in: FlowLink[];
  out: FlowLink[];
}

export interface FlowLink {
  id: string;
  source: FlowNode;
  target: FlowNode;
  jobs: Job[];
}

export interface Flow {
  nodes: FlowNode[];
  links: FlowLink[];
}

export const has = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
const str = (v: unknown) => (has(v) ? String(v).trim() : "");
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------- notes ----------

export function parseLogs(text: string, heading: string): LogEntry[] {
  const m = new RegExp(`^#+ ${escapeRe(heading)}[ \\t]*$`, "m").exec(text);
  if (!m) return [];
  return text
    .slice(m.index)
    .split("\n")
    .map((l) => l.match(/^\s*[-*] (\d{4}-\d{2}-\d{2}):? (.*)$/))
    .filter((x): x is RegExpMatchArray => !!x)
    .map((x) => ({ date: x[1], text: x[2].trim() }));
}

/** Regex for a folder-name pattern like "{company} - {role} ({location})". */
export function folderRegex(pattern: string): RegExp {
  const names: string[] = [];
  const src = pattern
    .split(/(\{company\}|\{role\}|\{location\})/)
    .map((part) => {
      const m = part.match(/^\{(company|role|location)\}$/);
      if (!m) return escapeRe(part);
      names.push(m[1]);
      return m[1] === "role" ? "(?<role>.+)" : `(?<${m[1]}>.+?)`;
    })
    .join("");
  return new RegExp(`^${src}$`);
}

export function folderName(pattern: string, v: { company: string; role: string; location: string }): string {
  return pattern
    .replace("{company}", v.company.trim())
    .replace("{role}", v.role.trim())
    .replace("{location}", v.location.trim())
    .replace(/\s*\(\s*\)/, "")
    .trim();
}

export function makeJob(folder: string, path: string, fm: Frontmatter | undefined, text: string, s: JobVaultSettings): Job {
  const front = fm ?? {};
  const g = folderRegex(s.folderPattern).exec(folder)?.groups ?? {};
  return {
    folder,
    path,
    fm: front,
    company: str(front[FIELDS.company]) || g.company || folder,
    role: g.role || str(front[FIELDS.role]),
    logs: parseLogs(text, s.logHeading),
  };
}

/** The dates recorded for a stage: one per round, or the single date. Empty if there is no record of it. */
export function stageDates(fm: Frontmatter, stage: Stage): string[] {
  if (!stage.rounds) return has(fm[stage.property]) ? [str(fm[stage.property])] : [];
  const re = new RegExp(`^${escapeRe(stage.property)}(\\d+)$`);
  return Object.keys(fm)
    .map((k) => ({ k, m: k.match(re) }))
    .filter((x) => x.m && has(fm[x.k]))
    .sort((a, b) => +a.m![1] - +b.m![1])
    .map((x) => str(fm[x.k]));
}

export const statusOf = (job: Job): string => str(job.fm[FIELDS.status]);

/** Index of the stage a status stands for, or -1 (not applied yet, or an outcome). */
export const stageIndex = (status: string, s: JobVaultSettings) => s.stages.findIndex((x) => x.status === status);

export const hasApplied = (job: Job, s: JobVaultSettings) => stageDates(job.fm, s.stages[0]).length > 0;

export const lastActivity = (job: Job, s: JobVaultSettings): string =>
  [...stageDates(job.fm, s.stages[0]), ...job.logs.map((l) => l.date)].sort().pop() ?? "";

// ---------- flow ----------

/** Where a status puts an application: still open at a stage, or an outcome. */
export function endStep(status: string, s: JobVaultSettings): Step {
  const stage = stageIndex(status, s);
  return stage >= 0
    ? { kind: "open", stage, label: s.stages[stage].openLabel }
    : { kind: "outcome", status, label: cap(status) };
}

/**
 * Path of one application: the stages there is evidence for (a recorded date, or being there now),
 * in the configured order, then where it is now. Stages without evidence are skipped.
 */
export function pathOf(job: Job, s: JobVaultSettings): Step[] {
  const end = endStep(statusOf(job) || s.stages[0].status, s);
  const path: Step[] = [];
  s.stages.forEach((x, stage) => {
    const n = stageDates(job.fm, x).length || (end.stage === stage ? 1 : 0);
    if (!n) return;
    if (!x.rounds || !x.splitRounds) path.push({ kind: "stage", stage, label: x.label });
    else for (let round = 1; round <= n; round++) path.push({ kind: "stage", stage, round, label: `${x.label} ${round}` });
  });
  return [...path, end];
}

export function buildFlow(jobs: Job[], s: JobVaultSettings): Flow {
  const paths = jobs.filter((j) => hasApplied(j, s)).map((job) => ({ job, path: pathOf(job, s) }));

  // A stage has the same column for everyone; stages nobody reached take no space.
  const width = s.stages.map(() => 0);
  for (const { path } of paths)
    for (const p of path) if (p.kind === "stage") width[p.stage!] = Math.max(width[p.stage!], p.round ?? 1);
  const start = width.map((_, i) => width.slice(0, i).reduce((a, b) => a + b, 0));

  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  for (const { job, path } of paths) {
    let prev: FlowNode | null = null;
    for (const step of path) {
      const col: number = step.kind === "stage" ? start[step.stage!] + (step.round ?? 1) - 1 : prev!.col + 1;
      const id = `${col}|${step.kind}|${step.stage ?? step.status}`;
      let n = nodes.get(id);
      if (!n) nodes.set(id, (n = { ...step, id, col, jobs: [], in: [], out: [] }));
      n.jobs.push(job);
      if (prev) {
        const lid = `${prev.id}->${id}`;
        let l = links.get(lid);
        if (!l) {
          l = { id: lid, source: prev, target: n, jobs: [] };
          links.set(lid, l);
          prev.out.push(l);
          n.in.push(l);
        }
        l.jobs.push(job);
      }
      prev = n;
    }
  }
  return { nodes: [...nodes.values()], links: [...links.values()] };
}

/** Order within a column: the stage, then open applications (furthest first), then outcomes as configured. */
export function rankNodes(s: JobVaultSettings) {
  const rank = (n: FlowNode) => {
    if (n.kind === "stage") return -1;
    if (n.kind === "open") return s.stages.length - n.stage!;
    const i = s.outcomes.indexOf(n.status!);
    return 1000 + (i < 0 ? s.outcomes.length : i);
  };
  return (a: FlowNode, b: FlowNode) => rank(a) - rank(b) || a.label.localeCompare(b.label);
}

// ---------- hover details ----------

/** Words that explain common outcomes and stages in a log line; any other status is searched by its own name. */
const REASON: Record<string, RegExp> = {
  rejected: /reject|not (be )?(moving|move) forward|unfortunately|went to (another|a) candidate/i,
  ghosted: /ghost/i,
  declined: /declin|turned down/i,
  rescinded: /rescind|pulled|withdr|not (be )?(moving|move) forward/i,
  withdrawn: /withdr|declin|pulled/i,
  offer: /offer|selected|proposal/i,
};

/** The latest log line that explains where an application ended up, else the latest line. */
export function reason(job: Job): LogEntry | undefined {
  const status = statusOf(job);
  const re = REASON[status] ?? new RegExp(escapeRe(status), "i");
  return [...job.logs].reverse().find((l) => re.test(l.text)) ?? job.logs[job.logs.length - 1];
}

/** Short right-aligned hint for an application listed under a node. */
export function hint(job: Job, at: Step, s: JobVaultSettings, now = new Date()): string {
  if (at.kind === "outcome") return shortDate(reason(job)?.date ?? lastActivity(job, s));
  const stage = s.stages[at.stage!];
  const dates = stageDates(job.fm, stage);
  if (at.round) return shortDate(dates[at.round - 1]) || "no date yet";
  if (stage.rounds) {
    const next = dates.find((d) => d >= isoMinute(now));
    if (next) return `next ${shortDate(next)}`;
    return dates.length ? `${dates.length} round${dates.length > 1 ? "s" : ""}` : "no date yet";
  }
  const date = shortDate(dates[0]);
  return at.kind === "open" && at.stage === 0 && date ? `${date} · ${daysSince(dates[0], now)}d` : date;
}

/** CSS custom property name for a node colour: --jobvault-in-progress etc. */
export const colorVar = (label: string) => `--jobvault-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
