export interface LogEntry {
  date: string;
  text: string;
}

const headingOf = (line: string) => line.match(/^(#+)[ \t]+(.*?)[ \t]*$/);

/**
 * Lines of the log section, from its heading (`start`) up to the next heading of the same or a
 * higher level (`end`, exclusive). Headings inside a code block of the log do not end it.
 */
function findLog(lines: string[], heading: string): { start: number; end: number } | null {
  const start = lines.findIndex((l) => headingOf(l)?.[2] === heading);
  if (start < 0) return null;
  const level = headingOf(lines[start])![1].length;
  let fence = "";
  for (let i = start + 1; i < lines.length; i++) {
    const mark = lines[i].match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) fence = "";
    } else if (mark) fence = mark;
    else if ((headingOf(lines[i])?.[1].length ?? Infinity) <= level) return { start, end: i };
  }
  return { start, end: lines.length };
}

export function logLines(text: string, heading: string): string[] | null {
  const lines = text.split(/\r?\n/);
  const log = findLog(lines, heading);
  return log && lines.slice(log.start + 1, log.end);
}

export function parseLogs(text: string, heading: string): LogEntry[] {
  return (logLines(text, heading) ?? [])
    .map((l) => l.match(/^\s*[-*] (\d{4}-\d{2}-\d{2}):? (.*)$/))
    .filter((x): x is RegExpMatchArray => !!x)
    .map((x) => ({ date: x[1], text: x[2].trim() }));
}

/** Add `- <date> <msg>` at the end of the log; without one, a log is started at the end of the note. */
export function appendLog(text: string, heading: string, date: string, msg: string): string {
  const entry = `- ${date} ${msg.replace(/\s+/g, " ").trim()}`;
  const lines = text.split("\n");
  const log = findLog(lines, heading);
  if (!log) return `${text.trimEnd()}\n\n## ${heading}\n\n${entry}\n`;
  let at = log.end;
  while (at > log.start + 1 && !lines[at - 1].trim()) at--;
  const empty = at === log.start + 1;
  return [...lines.slice(0, at), ...(empty ? [""] : []), entry, "", ...lines.slice(log.end)].join("\n");
}
