// Line-level edits of a note's frontmatter and log. The YAML is never re-serialized, so the
// user's own formatting (quoting, lists, comments) is left exactly as it was.

import { escapeRe } from "./model";
import { FIELDS, newStatus, type JobVaultSettings } from "./settings";

interface Bounds {
  start: number;
  end: number;
}

/** Character range of the frontmatter body (between the `---` lines), or null. */
function fmBounds(text: string): Bounds | null {
  if (!text.startsWith("---\n")) return null;
  const end = text.indexOf("\n---", 3);
  return end < 0 ? null : { start: 4, end: end + 1 };
}

/** A scalar as YAML: dates, booleans, numbers and plain words bare, anything else JSON-quoted. */
export function yamlValue(v: string | number | boolean): string {
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  const s = String(v);
  if (s === "") return "";
  if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(s)) return s;
  if (/^(true|false|null|yes|no|on|off|~)$/i.test(s) || /^[-+]?\d/.test(s)) return JSON.stringify(s);
  if (/^[\p{L}][^:#"'\n[\]{}]*$/u.test(s) && !/\s$/.test(s)) return s;
  return JSON.stringify(s);
}

/** True if the frontmatter has `key:` with a non-empty value on the same line. */
export function fmHas(text: string, key: string): boolean {
  const b = fmBounds(text);
  return !!b && new RegExp(`^${escapeRe(key)}:[ \\t]*\\S`, "m").test(text.slice(b.start, b.end));
}

/** The scalar value of `key:` in the frontmatter, unquoted; "" if missing. */
export function fmGet(text: string, key: string): string {
  const b = fmBounds(text);
  const m = b && new RegExp(`^${escapeRe(key)}:[ \\t]*(.*)$`, "m").exec(text.slice(b.start, b.end));
  return m ? m[1].trim().replace(/^(["'])(.*)\1$/, "$2") : "";
}

/**
 * Set a top-level scalar key. An existing `key:` line is replaced in place; otherwise the line is
 * inserted after the first key of `after` that exists (skipping its indented continuation lines),
 * or at the end of the frontmatter.
 */
export function setKey(text: string, key: string, value: string | number | boolean, after: string[] = []): string {
  const b = fmBounds(text);
  if (!b) throw new Error("the note has no frontmatter");
  const fm = text.slice(b.start, b.end);
  const line = `${key}: ${yamlValue(value)}`.trimEnd();
  const re = new RegExp(`^${escapeRe(key)}:.*$`, "m");
  let out: string;
  if (re.test(fm)) {
    out = fm.replace(re, () => line);
  } else {
    const lines = fm.split("\n");
    let idx = -1;
    for (const a of after) {
      idx = lines.findIndex((l) => l.startsWith(a + ":"));
      if (idx >= 0) break;
    }
    if (idx >= 0) {
      let j = idx + 1;
      while (j < lines.length && /^(\s|-\s)/.test(lines[j])) j++;
      lines.splice(j, 0, line);
    } else {
      lines.splice(lines[lines.length - 1] === "" ? lines.length - 1 : lines.length, 0, line);
    }
    out = lines.join("\n");
  }
  return text.slice(0, b.start) + out + text.slice(b.end);
}

/** Append `- <date> <msg>` to the log, which is the last section of the note (created if missing). */
export function appendLog(text: string, heading: string, date: string, msg: string): string {
  const body = text.replace(/\s*$/, "");
  const hasLog = new RegExp(`^#+ ${escapeRe(heading)}[ \\t]*$`, "m").test(body);
  const sep = hasLog ? "\n" : `\n\n## ${heading}\n\n`;
  return `${body}${sep}- ${date} ${msg.replace(/\s+/g, " ").trim()}\n`;
}

/** Fill `{{date}}` placeholders of a template. */
export const fillTemplate = (template: string, date: string) => template.replace(/\{\{date\}\}/g, date);

/** Properties a stage's own one goes after: those of the stages before it, latest first, then the status. */
export function stageAnchors(stage: number, s: JobVaultSettings): string[] {
  const earlier = s.stages.slice(0, stage).reverse();
  return [...earlier.flatMap((x) => (x.rounds ? [9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `${x.property}${n}`) : [x.property])), FIELDS.status];
}

/** Record the next round of a stage. */
export function addRound(text: string, stage: number, value: string, s: JobVaultSettings): { text: string; key: string; round: number } {
  const { property } = s.stages[stage];
  let round = 1;
  while (fmHas(text, `${property}${round}`)) round++;
  const key = `${property}${round}`;
  return { text: setKey(text, key, value, [`${property}${round - 1}`, ...stageAnchors(stage, s)]), key, round };
}

/** The note of a new application when the user has no template. */
export function defaultTemplate(s: JobVaultSettings): string {
  const [first] = s.stages;
  const keys = [FIELDS.company, FIELDS.role, FIELDS.location, FIELDS.country, FIELDS.status, ...(first.rounds ? [] : [first.property]), FIELDS.url];
  const properties = keys.map((k) => (k === FIELDS.status ? `${k}: ${newStatus(s)}` : `${k}:`)).join("\n");
  return `---\n${properties}\n---\n\n## ${s.logHeading}\n\n- {{date}} saved listing\n`;
}
