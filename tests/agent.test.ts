import { describe, expect, it } from "vitest";
import { agentInstructions, instructionsOutdated, withInstructions } from "../src/core/agent";
import { checkJob, looksLikeApplication } from "../src/core/check";
import { makeJob, type Frontmatter } from "../src/core/model";
import { DEFAULT_SETTINGS as S, withDefaults } from "../src/core/settings";
import { demoNotes } from "./fixtures";

const LOG = "\n## Log\n\n- 2026-11-01 saved listing\n";
const check = (fm: Frontmatter, text = LOG, s = S) => checkJob(makeJob("X - Y (Z)", "p", fm, text, s), text, s);

describe("agent instructions", () => {
  it("describe the configured names, statuses and properties", () => {
    const s = withDefaults({
      noteName: "job.md", logHeading: "History", outcomes: ["no"],
      stages: [
        { label: "Sent", status: "sent", property: "date_sent", openLabel: "Quiet", rounds: false, splitRounds: false },
        { label: "Call", status: "call", property: "call_", openLabel: "Calls", rounds: true, splitRounds: false },
      ],
    });
    const out = agentInstructions(s);
    for (const x of ["`job.md`", "## History", "`date_sent`", "`call_1`", "`saved`, `sent`, `call`, `no`"]) expect(out).toContain(x);
    expect(out).not.toMatch(/interview|undefined|application\.md/i);
  });

  it("replace only their own block of an existing file", () => {
    const mine = "# My rules\n\nBe brief.\n";
    const one = withInstructions(mine, "first");
    expect(one).toContain(mine.trim());
    const two = withInstructions(one + "\nMore rules\n", "second");
    expect(two).toContain("Be brief.");
    expect(two).toContain("More rules");
    expect(two).toContain("second");
    expect(two).not.toContain("first");
    expect(withInstructions(two, "second")).toBe(two);
  });
});

describe("outdated instructions", () => {
  const file = withInstructions("My rules\n", agentInstructions(S));

  it("notice changed settings, but not the text around the block or line endings", () => {
    expect(instructionsOutdated(file, S)).toBe(false);
    expect(instructionsOutdated(`${file}\nMore rules\n`, S)).toBe(false);
    expect(instructionsOutdated(file.replace(/\n/g, "\r\n"), S)).toBe(false);
    expect(instructionsOutdated(file, withDefaults({ outcomes: ["no"] }))).toBe(true);
  });

  it("ignore a file without a generated block", () => {
    expect(instructionsOutdated("My rules\n", S)).toBe(false);
  });
});

describe("attention", () => {
  it("accepts well-formed notes", () => {
    for (const d of demoNotes) expect(checkJob(makeJob(d.folder, "p", d.fm, d.text, S), d.text, S)).toEqual([]);
    expect(check({ status: "withdrawn" }, "## Log\n\n- 2026-12-08 closed without applying\n  - detail\n")).toEqual([]);
  });

  it("reports statuses it does not know", () => {
    expect(check({ status: "Interview", applied: "2026-11-01" })).toEqual(['Unknown status "Interview", should be "interview"']);
    expect(check({ applied: "2026-11-01" })).toEqual(["No status"]);
  });

  it("reports applications the flow leaves out by mistake", () => {
    const missing = ['Not in the flow: "applied" is not set'];
    expect(check({ status: "interview" })).toEqual(missing);
    expect(check({ status: "rejected", interview_1: "2026-11-05T10:00:00" })).toEqual(missing);
    expect(check({ status: "rejected" }, "## Log\n\n- 2026-11-01 applied\n")).toEqual(missing);
    expect(check({ status: "saved", applied: "2026-11-01" })).toEqual(['Status is "saved", but "applied" is set']);
  });

  it("reports bad dates, properties and logs", () => {
    expect(check({ status: "applied", applied: "2026-13-45" })).toEqual(['"2026-13-45" is not a date (Applied)']);
    expect(check({})).toHaveLength(1);
    const fm = { status: "applied", applied: "2026-11-01" };
    expect(check(fm, "text")).toEqual(['No "Log" section']);
    expect(check(fm, "## Log\n\n- applied\n- 12/11 called\n")).toEqual(['Log line without a date: "applied" (+1 more)']);
    expect(check(fm, `${LOG}\n## Notes\n\n- a bullet\n`)).toEqual([]);
  });

  it("reports ratings stored as text", () => {
    const fm = { status: "applied", applied: "2026-11-01" };
    expect(check({ ...fm, rating: "4" })).toEqual(['Rating "4" is text, should be a number without quotes']);
    expect(check({ ...fm, rating: 4 })).toEqual([]);
    expect(check({ ...fm, rating: null })).toEqual([]);
  });

  it("expects a note only in folders named like an application", () => {
    expect(looksLikeApplication("Acme - Intern (New York)", S)).toBe(true);
    expect(looksLikeApplication("archive", S)).toBe(false);
  });
});
