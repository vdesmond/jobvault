import { meetingKey } from "./model";
import { allStatuses, newStatus, type JobVaultSettings } from "./settings";

const START = "<!-- jobvault:start (generated: edits between these markers are overwritten) -->";
const END = "<!-- jobvault:end -->";
const code = (x: string) => `\`${x}\``;

export function agentInstructions(s: JobVaultSettings): string {
  const [first] = s.stages;
  const firstKey = first.rounds ? `${first.property}1` : first.property;
  const saved = newStatus(s);
  const note = s.noteName.replace(/(\.md)?$/i, ".md");
  const rounds = s.stages.filter((x) => x.rounds);
  const example = rounds[rounds.length - 1];
  const stageRow = (x: (typeof s.stages)[number]) =>
    `| ${x.label} | ${code(x.status)} | ${x.rounds
      ? `${code(`${x.property}1`)}, ${code(`${x.property}2`)}, … one per round, \`YYYY-MM-DDTHH:MM:SS\``
      : `${code(x.property)}, \`YYYY-MM-DD\``} |`;

  return `# Job applications

Each application is one folder here, named \`${s.folderPattern}\`, with its tracking note in \`${note}\`${note.includes("{") ? " (the same values as in the folder name)" : ""}.
The JobVault plugin for Obsidian draws its diagram from these notes, so keep to the format below.

## The note

\`\`\`markdown
---
${s.properties.company}: Northwind Signal
${s.properties.role}: Firmware Intern
${s.properties.location}: New York
${s.properties.status}: ${first.status}
${firstKey}: 2026-11-10${first.rounds ? "T10:00:00" : ""}
${s.properties.url}: "https://example.com/job"
---

The job listing.

## ${s.logHeading}

- 2026-11-10 applied
\`\`\`

- Use exactly one of these statuses, spelled as here: ${allStatuses(s).map(code).join(", ")}.
- ${code(s.properties.rating)}, if used, is a plain number without quotes: ${code(`${s.properties.rating}: 4`)}.
- Leave other properties and the text of the note as they are.

## Stages

| Stage | Status | Property |
| --- | --- | --- |
${s.stages.map(stageRow).join("\n")}

- When an application reaches a stage, set its status and its property. Leave the property out if the date is not known yet.
- Keep the properties of earlier stages when the status moves on: they record that the stage was reached.
- An application without ${code(firstKey)} is not in the diagram. Before applying, the status is ${s.beforeStatuses.map(code).join(" or ") || code(saved)}.
- When it ends, set the status to an outcome: ${s.outcomes.map(code).join(", ")}.

## Log

- Every change also adds one line at the end of the \`## ${s.logHeading}\` section: \`- YYYY-MM-DD what happened\`. Newest last, one line per event.
- For an outcome, say why in the line (for example the reason given in the email).

## Common tasks

- **New application**: create the folder and \`${note}\`${s.templatePath ? ` (from \`${s.templatePath}\` in the vault, if it exists)` : ""} with status ${code(saved)}, paste the listing, add a log line.
- **Applied**: status ${code(first.status)}, ${code(firstKey)}, log line.
${example ? `- **${example.label} booked**: next free ${code(`${example.property}N`)}, status ${code(example.status)} unless it is already at a later stage, ${code(meetingKey(`${example.property}N`, s))} for the call link, log line.\n` : ""}- **Closed**: status, log line with the reason. Nothing else changes.

Do not guess dates or outcomes: ask when they are not clear.
`;
}

/** Put the instructions into a file's text: replaces an earlier generated block, and keeps everything around it. */
export function withInstructions(existing: string, instructions: string): string {
  const block = `${START}\n${instructions.trim()}\n${END}`;
  const a = existing.indexOf(START), b = existing.indexOf(END, a);
  if (a >= 0 && b >= 0) return existing.slice(0, a) + block + existing.slice(b + END.length);
  return existing.trim() ? `${existing.trimEnd()}\n\n${block}\n` : `${block}\n`;
}

export function instructionsOutdated(existing: string, s: JobVaultSettings): boolean {
  const text = existing.replace(/\r\n/g, "\n");
  return text.includes(START) && text.includes(END) && withInstructions(text, agentInstructions(s)) !== text;
}
