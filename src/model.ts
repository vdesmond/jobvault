// The flow model: applications → stage paths → Sankey nodes and links. Pure, no Obsidian imports.
import { daysSince, isoMinute, shortDate } from "./dates";
import type { JobVaultSettings } from "./settings";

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

export interface FlowNode {
  id: string;
  col: number;
  label: string;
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

export const STAGE = { applied: "Applied", interview: "Interview", offer: "Offer" } as const;
const OPEN_LABEL = { applied: "Waiting", interview: "In progress", offer: "Open" } as const;
const ORDER = ["Applied", "Interview", "Offer", "Open", "In progress", "Waiting", "Rejected", "Ghosted", "Withdrawn"];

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
    company: str(front[s.fields.company]) || g.company || folder,
    role: g.role || str(front[s.fields.role]),
    logs: parseLogs(text, s.logHeading),
  };
}

export function interviewDates(fm: Frontmatter, prefix: string): string[] {
  const re = new RegExp(`^${escapeRe(prefix)}(\\d+)$`);
  return Object.keys(fm)
    .map((k) => ({ k, m: k.match(re) }))
    .filter((x) => x.m && has(fm[x.k]))
    .sort((a, b) => +a.m![1] - +b.m![1])
    .map((x) => String(fm[x.k]));
}

export const lastActivity = (job: Job, s: JobVaultSettings): string =>
  [str(job.fm[s.fields.applied]), ...job.logs.map((l) => l.date)].filter(Boolean).sort().pop() ?? "";

// ---------- flow ----------

/** Path of one application: Applied → [Interview] → [Offer] → outcome (from the current status). */
export function stagesOf(job: Job, s: JobVaultSettings): string[] {
  const st = str(job.fm[s.fields.status]) || s.appliedStatus;
  const offered = has(job.fm[s.fields.offered]) || st === s.offerStatus;
  const interviewed = offered || st === s.interviewStatus || interviewDates(job.fm, s.fields.interviewPrefix).length > 0;
  const path: string[] = [STAGE.applied];
  if (interviewed) path.push(STAGE.interview);
  if (offered) path.push(STAGE.offer);
  path.push(outcomeLabel(st, s));
  return path;
}

export function outcomeLabel(status: string, s: JobVaultSettings): string {
  if (status === s.appliedStatus) return OPEN_LABEL.applied;
  if (status === s.interviewStatus) return OPEN_LABEL.interview;
  if (status === s.offerStatus) return OPEN_LABEL.offer;
  return cap(status);
}

export function buildFlow(jobs: Job[], s: JobVaultSettings): Flow {
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  const node = (col: number, label: string) => {
    const id = `${col}|${label}`;
    let n = nodes.get(id);
    if (!n) nodes.set(id, (n = { id, col, label, jobs: [], in: [], out: [] }));
    return n;
  };
  for (const job of jobs) {
    if (!has(job.fm[s.fields.applied])) continue;
    let prev: FlowNode | null = null;
    stagesOf(job, s).forEach((label, col) => {
      const n = node(col, label);
      n.jobs.push(job);
      if (prev) {
        const id = `${prev.id}->${n.id}`;
        let l = links.get(id);
        if (!l) {
          l = { id, source: prev, target: n, jobs: [] };
          links.set(id, l);
          prev.out.push(l);
          n.in.push(l);
        }
        l.jobs.push(job);
      }
      prev = n;
    });
  }
  return { nodes: [...nodes.values()], links: [...links.values()] };
}

/** Within a column: stages that continue first, then outcomes in a fixed order. */
export const rankNodes = (a: FlowNode, b: FlowNode) =>
  Number(b.out.length > 0) - Number(a.out.length > 0) ||
  (ORDER.indexOf(a.label) + 1 || 99) - (ORDER.indexOf(b.label) + 1 || 99) ||
  a.label.localeCompare(b.label);

// ---------- hover details ----------

const REASON: Record<string, RegExp> = {
  Rejected: /reject|not (be )?(moving|move) forward|unfortunately|went to (another|a) candidate/i,
  Withdrawn: /withdr|declin|pulled/i,
  Ghosted: /ghost/i,
  Open: /offer|selected|proposal/i,
};

/** For an outcome, the latest log line that explains it, else the latest line. */
export function reason(job: Job, label: string): LogEntry | undefined {
  const re = REASON[label];
  const hit = re ? [...job.logs].reverse().find((l) => re.test(l.text)) : undefined;
  return hit ?? job.logs[job.logs.length - 1];
}

/** Short right-aligned hint for an application listed under a node. */
export function hint(job: Job, label: string, s: JobVaultSettings, now = new Date()): string {
  const fm = job.fm;
  if (label === STAGE.interview || label === OPEN_LABEL.interview) {
    const ds = interviewDates(fm, s.fields.interviewPrefix);
    const next = ds.find((d) => d >= isoMinute(now));
    if (next) return `next ${shortDate(next)}`;
    return ds.length ? `${ds.length} round${ds.length > 1 ? "s" : ""}` : "invited";
  }
  if (label === STAGE.offer || label === OPEN_LABEL.offer) return `offered ${shortDate(fm[s.fields.offered])}`.trim();
  if (label === OPEN_LABEL.applied) return `${shortDate(fm[s.fields.applied])} · ${daysSince(fm[s.fields.applied], now)}d`;
  if (label === STAGE.applied) return shortDate(fm[s.fields.applied]);
  const r = reason(job, label);
  return shortDate(r ? r.date : lastActivity(job, s));
}

/** CSS custom property name for a node colour: --jobvault-in-progress etc. */
export const colorVar = (label: string) => `--jobvault-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
