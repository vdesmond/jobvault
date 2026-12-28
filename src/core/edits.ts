// Line-level edits of a note's frontmatter and log. The YAML is never re-serialized, so the
// user's own formatting (quoting, lists, comments) is left exactly as it was.

import { appendLog, logLines } from "./log";
import { escapeRe, meetingKey } from "./model";
import { newStatus, type Field, type JobVaultSettings } from "./settings";

/** Run an edit on `\n` line endings, and give a note with Windows ones its own back. */
export function keepLineEndings(text: string, edit: (text: string) => string): string {
  if (!text.includes("\r\n")) return edit(text);
  return edit(text.replace(/\r\n/g, "\n")).replace(/\n/g, "\r\n");
}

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

export const fillTemplate = (template: string, date: string) => template.replace(/\{\{date\}\}/g, date);

/** A round's properties, last one first: what comes next goes after its meeting link, if it has one. */
const roundKeys = (key: string, s: JobVaultSettings) => [meetingKey(key, s), key];

/** Properties a stage's own one goes after: those of the stages before it, latest first, then the status. */
export function stageAnchors(stage: number, s: JobVaultSettings): string[] {
  const earlier = s.stages.slice(0, stage).reverse();
  return [...earlier.flatMap((x) => (x.rounds ? [9, 8, 7, 6, 5, 4, 3, 2, 1].flatMap((n) => roundKeys(`${x.property}${n}`, s)) : [x.property])), s.properties.status];
}

export function addRound(text: string, stage: number, value: string, s: JobVaultSettings): { text: string; key: string; round: number } {
  const { property } = s.stages[stage];
  let round = 1;
  while (fmHas(text, `${property}${round}`)) round++;
  const key = `${property}${round}`;
  return { text: setKey(text, key, value, [...roundKeys(`${property}${round - 1}`, s), ...stageAnchors(stage, s)]), key, round };
}

function defaultFrontmatter(s: JobVaultSettings): string {
  const [first] = s.stages;
  const p = s.properties;
  const keys = [p.company, p.role, p.location, p.country, p.status, ...(first.rounds ? [] : [first.property]), p.url];
  return `---\n${keys.map((k) => (k === p.status ? `${k}: ${newStatus(s)}` : `${k}:`)).join("\n")}\n---\n`;
}

/** The note of a new application when the user has no template. */
export const defaultTemplate = (s: JobVaultSettings) => `${defaultFrontmatter(s)}\n## ${s.logHeading}\n\n- {{date}} saved listing\n`;

/** A new note from a template, which may lack the frontmatter, the status or the log. */
export function newNote(template: string, date: string, s: JobVaultSettings): string {
  let text = fillTemplate(template.replace(/\r\n/g, "\n"), date);
  if (!fmBounds(text)) text = `${defaultFrontmatter(s)}\n${text}`;
  if (!fmHas(text, s.properties.status)) text = setKey(text, s.properties.status, newStatus(s));
  return logLines(text, s.logHeading) ? text : appendLog(text, s.logHeading, date, "saved listing");
}

/** Rename top-level properties. One whose new name already has a value is left alone. */
export function renameKeys(text: string, rename: (key: string) => string): string {
  const b = fmBounds(text);
  if (!b) return text;
  const lines = text.slice(b.start, b.end).split("\n");
  const keyOf = (l: string) => l.match(/^([^\s:#-][^:]*):/)?.[1];
  const drop = new Set<number>();
  const out = lines.map((l) => {
    const key = keyOf(l);
    const to = key && rename(key);
    if (!key || !to || to === key || fmHas(text, to)) return l;
    const taken = lines.findIndex((x) => keyOf(x) === to);
    if (taken >= 0) {
      if (/^(\s|-\s)/.test(lines[taken + 1] ?? "")) return l; // a list or a nested value
      drop.add(taken);
    }
    return to + l.slice(key.length);
  });
  return text.slice(0, b.start) + out.filter((_, i) => !drop.has(i)).join("\n") + text.slice(b.end);
}

export const renameStatus = (text: string, from: string, to: string, s: JobVaultSettings) =>
  fmGet(text, s.properties.status) === from ? setKey(text, s.properties.status, to) : text;

/** The new name of a key when a stage's property changes, with all its rounds and their meeting links. */
export function stageKeyRename(from: string, to: string, rounds: boolean, s: JobVaultSettings) {
  const re = new RegExp(`^${escapeRe(from)}(${rounds ? `\\d+(?:_${escapeRe(s.properties.meeting)})?` : ""})$`);
  return (key: string) => key.replace(re, (_, rest: string) => to + rest);
}

/** The new name of a key when a property outside the stages changes. The rounds carry the name of the meeting one. */
export function fieldKeyRename(field: Field, from: string, to: string, s: JobVaultSettings) {
  const prefixes = field === "meeting" ? s.stages.filter((x) => x.rounds).map((x) => `${escapeRe(x.property)}\\d+_`) : [];
  const re = new RegExp(`^(${["", ...prefixes].join("|")})${escapeRe(from)}$`);
  return (key: string) => key.replace(re, (_, prefix: string) => prefix + to);
}
