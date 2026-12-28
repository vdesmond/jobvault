import { describe, expect, it } from "vitest";
import { addRound, defaultTemplate, fieldKeyRename, fillTemplate, fmHas, keepLineEndings, newNote, renameKeys, renameStatus, setKey, stageKeyRename, yamlValue } from "../src/core/edits";
import { appendLog } from "../src/core/log";
import { DEFAULT_SETTINGS as S, withDefaults } from "../src/core/settings";

const NOTE = `---
company: Acme
role: "Radio Intern (F/H)"
status: applied
applied: 2026-11-30
interview_1:
meeting:
prep: false
tags:
  - wireless
  - 5g
---

# Radio Intern

Body text.

## Log

- 2026-11-30 applied
`;

describe("setKey", () => {
  it("replaces an existing key in place and leaves every other line alone", () => {
    const out = setKey(NOTE, "status", "interview");
    expect(out).toBe(NOTE.replace("status: applied", "status: interview"));
  });

  it("fills an empty key", () => {
    expect(setKey(NOTE, "interview_1", "2027-01-14T09:30:00")).toContain("\ninterview_1: 2027-01-14T09:30:00\n");
  });

  it("inserts a missing key after the anchor, skipping list items", () => {
    const a = setKey(NOTE, "offered", "2026-12-23", ["applied"]);
    expect(a).toContain("applied: 2026-11-30\noffered: 2026-12-23\ninterview_1:");
    const b = setKey(NOTE, "source", "referral", ["tags"]);
    expect(b).toContain("  - 5g\nsource: referral\n---");
  });

  it("appends at the end of the frontmatter without an anchor", () => {
    expect(setKey(NOTE, "rating", 4)).toContain("  - 5g\nrating: 4\n---");
  });

  it("does not match keys that only share a prefix", () => {
    const t = NOTE.replace("interview_1:", "interview_1: 2026-12-01T10:00:00\ninterview_10: x");
    expect(fmHas(t, "interview_1")).toBe(true);
    expect(setKey(t, "interview_1", "2026-12-02T10:00:00")).toContain("interview_10: x");
  });

  it("refuses a note without frontmatter", () => {
    expect(() => setKey("# no frontmatter", "a", "b")).toThrow();
  });
});

describe("yamlValue", () => {
  it("quotes only what YAML would misread", () => {
    expect(yamlValue("2026-12-23")).toBe("2026-12-23");
    expect(yamlValue("Corvid Space Systems")).toBe("Corvid Space Systems");
    expect(yamlValue("https://example.com/job?id=1#x")).toBe('"https://example.com/job?id=1#x"');
    expect(yamlValue("6G Research")).toBe('"6G Research"');
    expect(yamlValue("yes")).toBe('"yes"');
    expect(yamlValue(true)).toBe("true");
    expect(yamlValue("Role: senior")).toBe('"Role: senior"');
  });
});

describe("fmHas", () => {
  it("is true only for keys with a value", () => {
    expect(fmHas(NOTE, "applied")).toBe(true);
    expect(fmHas(NOTE, "meeting")).toBe(false);
    expect(fmHas(NOTE, "offered")).toBe(false);
  });
});

describe("appendLog", () => {
  it("appends to the log at the end of the note", () => {
    expect(appendLog(NOTE, "Log", "2026-12-23", "status → interview")).toBe(NOTE + "- 2026-12-23 status → interview\n");
  });

  it("creates the log section when it is missing", () => {
    expect(appendLog("---\na: 1\n---\n\nText\n", "Log", "2026-12-23", "x")).toBe("---\na: 1\n---\n\nText\n\n## Log\n\n- 2026-12-23 x\n");
  });

  it("keeps the line on one line", () => {
    expect(appendLog(NOTE, "Log", "2026-12-23", "two\nlines")).toMatch(/- 2026-12-23 two lines\n$/);
  });
});

describe("appendLog with sections after the log", () => {
  it("adds the line inside the log", () => {
    expect(appendLog("## Log\n\n- 2026-11-10 applied\n\n## Notes\n\nText\n", "Log", "2026-12-01", "x"))
      .toBe("## Log\n\n- 2026-11-10 applied\n- 2026-12-01 x\n\n## Notes\n\nText\n");
  });

  it("starts an empty log", () => {
    expect(appendLog("## Log\n## Notes\n", "Log", "2026-12-01", "x")).toBe("## Log\n\n- 2026-12-01 x\n\n## Notes\n");
    expect(appendLog("## Log\n", "Log", "2026-12-01", "x")).toBe("## Log\n\n- 2026-12-01 x\n");
  });

  it("keeps subsections and code blocks in the log", () => {
    const log = "## Log\n\n### 2026\n\n```\n# not a heading\n```\n";
    expect(appendLog(`${log}\n# Next\n`, "Log", "2026-12-01", "x")).toBe(`${log}- 2026-12-01 x\n\n# Next\n`);
  });
});

it("keeps Windows line endings", () => {
  const crlf = NOTE.replace(/\n/g, "\r\n");
  const edit = (t: string) => appendLog(setKey(t, "status", "oa"), "Log", "2026-12-01", "x");
  expect(keepLineEndings(crlf, edit)).toBe(edit(NOTE).replace(/\n/g, "\r\n"));
});

describe("newNote", () => {
  it("adds what a template lacks", () => {
    expect(newNote("# Listing\n", "2026-12-01", S)).toMatch(/^---\ncompany:\n[^]*status: saved\n[^]*---\n\n# Listing\n\n## Log\n\n- 2026-12-01 saved listing\n$/);
    expect(newNote("---\r\ntags: job\r\n---\r\n{{date}}\r\n\r\n## Log\r\n", "2026-12-01", S)).toBe("---\ntags: job\nstatus: saved\n---\n2026-12-01\n\n## Log\n");
  });

  it("keeps a template's own status", () => {
    const t = "---\nstatus: applied\n---\n\n## Log\n";
    expect(newNote(t, "2026-12-01", S)).toBe(t);
  });
});

describe("renames", () => {
  const fm = (...lines: string[]) => `---\n${lines.join("\n")}\n---\n\ncompany: in the text\n`;

  it("rename a stage's rounds with their links, and nothing else", () => {
    const t = fm("interview_1: 2026-12-07", 'interview_1_meeting: "https://a"', "interview_notes: x");
    expect(renameKeys(t, stageKeyRename("interview_", "call_", true, S))).toBe(fm("call_1: 2026-12-07", 'call_1_meeting: "https://a"', "interview_notes: x"));
  });

  it("rename a property, for the meeting link in every round", () => {
    expect(renameKeys(fm("company: Acme"), fieldKeyRename("company", "company", "employer", S))).toBe(fm("employer: Acme"));
    expect(renameKeys(fm("meeting: a", "interview_1_meeting: b"), fieldKeyRename("meeting", "meeting", "link", S))).toBe(fm("link: a", "interview_1_link: b"));
  });

  it("never overwrite a value", () => {
    const rename = fieldKeyRename("url", "url", "link", S);
    const both = fm("url: a", "link: b");
    expect(renameKeys(both, rename)).toBe(both);
    expect(renameKeys(fm("url: a", "link:"), rename)).toBe(fm("link: a"));
    const list = fm("url: a", "link:", "  - b");
    expect(renameKeys(list, rename)).toBe(list);
  });

  it("rename a status only where it is set", () => {
    expect(renameStatus(NOTE, "applied", "sent", S)).toBe(NOTE.replace("status: applied", "status: sent"));
    expect(renameStatus(NOTE, "oa", "test", S)).toBe(NOTE);
  });
});

it("puts a round after the link of the one before", () => {
  const t = "---\ninterview_1: 2026-12-07\ninterview_1_meeting: a\nprep: true\n---\n";
  expect(addRound(t, 2, "2026-12-16", S)).toMatchObject({ round: 2, text: t.replace("prep:", "interview_2: 2026-12-16\nprep:") });
});

it("uses the configured property names", () => {
  expect(defaultTemplate(withDefaults({ properties: { ...S.properties, company: "employer", status: "state" } }))).toContain("employer:\nrole:\nlocation:\ncountry:\nstate: saved\n");
});

it("fills {{date}} in templates", () => {
  expect(fillTemplate("- {{date}} saved listing\n{{date}}", "2026-12-23")).toBe("- 2026-12-23 saved listing\n2026-12-23");
});

it("records rounds in order, next to the ones before", () => {
  const one = addRound(NOTE, 2, "2027-01-14T09:30:00", S);
  expect(one).toMatchObject({ key: "interview_1", round: 1 });
  const two = addRound(one.text, 2, "2027-01-20T09:30:00", S);
  expect(two.round).toBe(2);
  expect(two.text).toContain("interview_1: 2027-01-14T09:30:00\ninterview_2: 2027-01-20T09:30:00\nmeeting:");
});

it("has a template that starts with the first status", () => {
  expect(defaultTemplate(S)).toContain("status: saved\napplied:\nurl:");
});
