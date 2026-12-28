import { describe, expect, it } from "vitest";
import { buildFlow, fillPattern, folderRegex, hint, makeJob, nextMeeting, noteFileName, pathOf, rankNodes, reason, type Job, type Step } from "../src/core/model";
import { parseLogs } from "../src/core/log";
import { layoutFlow } from "../src/core/flow-layout";
import { DEFAULT_SETTINGS as S, withDefaults } from "../src/core/settings";
import { demoJobs } from "./fixtures";

const NOW = new Date(2026, 11, 23, 12, 0);
const job = (folder: string) => demoJobs().find((j) => j.folder.startsWith(folder))!;

const make = (fm: Record<string, unknown>) => makeJob("X - Y (Z)", "p", fm, "", S);
const labels = (j: Job, s = S) => pathOf(j, s).map((p) => p.label);
const open = (label: string): Step => { const stage = S.stages.findIndex((x) => x.openLabel === label); return { kind: "open", stage, label }; };
const stage = (label: string): Step => ({ kind: "stage", stage: S.stages.findIndex((x) => x.label === label), label });
const outcome = (status: string): Step => ({ kind: "outcome", status, label: status });

describe("flow", () => {
  it("routes every applied application through its stages", () => {
    const flow = buildFlow(demoJobs(), S);
    const links = Object.fromEntries(flow.links.map((l) => [`${l.source.label}>${l.target.label}@${l.target.col}`, l.jobs.length]));
    expect(links).toEqual({
      "Applied>Interview@1": 8,
      "Applied>Waiting@1": 7,
      "Applied>Rejected@1": 9,
      "Applied>Ghosted@1": 1,
      "Interview>Offer@2": 4,
      "Interview>In progress@2": 3,
      "Interview>Rejected@2": 1,
      "Offer>Open@3": 2,
      "Offer>Declined@3": 1,
      "Offer>Rescinded@3": 1,
    });
  });

  it("leaves out applications that were never applied to", () => {
    const flow = buildFlow(demoJobs(), S);
    expect(flow.nodes.find((n) => n.label === "Applied")!.jobs).toHaveLength(25);
  });

  it("draws only the stages there is evidence for", () => {
    expect(labels(job("Emberline"))).toEqual(["Applied", "Interview", "In progress"]);
    expect(labels(make({ status: "offer", applied: "2026-11-01" }))).toEqual(["Applied", "Offer", "Open"]);
    expect(labels(make({ status: "rejected", applied: "2026-11-01", oa_1: "2026-11-05" }))).toEqual(["Applied", "OA", "Rejected"]);
  });

  it("accepts any word as an outcome", () => {
    expect(labels(make({ status: "position frozen", applied: "2026-11-01" }))).toEqual(["Applied", "Position frozen"]);
  });

  it("can split a stage into rounds, in fixed columns", () => {
    const s = withDefaults({ stages: S.stages.map((x) => ({ ...x, splitRounds: x.rounds })) });
    expect(labels(job("Arclight"), s)).toEqual(["Applied", "Interview 1", "Interview 2", "Offer", "Open"]);
    const flow = buildFlow(demoJobs(), s);
    const at = (l: string) => flow.nodes.filter((n) => n.label === l).map((n) => [n.col, n.jobs.length]);
    expect(at("Interview 1")).toEqual([[1, 8]]);
    expect(at("Interview 2")).toEqual([[2, 3]]);
    expect(at("Interview 3")).toEqual([[3, 1]]);
    expect(at("Offer")).toEqual([[4, 4]]);
  });

  it("follows the configured stages", () => {
    const s = withDefaults({ stages: [
      { label: "Sent", status: "sent", property: "date_sent", openLabel: "Quiet", rounds: false, splitRounds: false },
      { label: "Screen", status: "screen", property: "screen", openLabel: "Screening", rounds: false, splitRounds: false },
    ] });
    expect(labels(make({ status: "sent", date_sent: "2026-11-01" }), s)).toEqual(["Sent", "Quiet"]);
    expect(labels(make({ status: "no", date_sent: "2026-11-01", screen: "2026-11-04" }), s)).toEqual(["Sent", "Screen", "No"]);
  });

  it("routes a link that skips a stage around it", () => {
    const flow = buildFlow([...demoJobs(), make({ status: "offer", applied: "2026-11-01" })], S);
    const layout = layoutFlow(flow, 900, 400, rankNodes(S));
    const skip = flow.links.find((l) => l.source.label === "Applied" && l.target.label === "Offer")!;
    const interview = layout.nodes.get(flow.nodes.find((n) => n.label === "Interview")!)!;
    const lane = layout.bands.get(skip)!.match(/L([\d.]+),([\d.]+)/)!; // the flat part in the Interview column
    expect(+lane[1]).toBeCloseTo(interview.x + 10);
    expect(+lane[2]).toBeGreaterThan(interview.y + interview.h);
    for (const d of layout.bands.values()) expect(d).not.toMatch(/NaN|undefined/);
    expect(layout.height).toBeLessThanOrEqual(401);
  });
});

describe("hover details", () => {
  it("summarises interview rounds", () => {
    expect(hint(job("Bluefin"), open("In progress"), S, NOW)).toBe("next 12 Jan");
    expect(hint(job("Arclight"), stage("Interview"), S, NOW)).toBe("2 rounds");
    expect(hint(job("Emberline"), open("In progress"), S, NOW)).toBe("no date yet");
  });

  it("shows age of waiting applications", () => {
    expect(hint(job("Pinecrest"), open("Waiting"), S, NOW)).toBe("21 Dec · 2d");
  });

  it("picks the log line that explains an outcome", () => {
    expect(reason(job("Corvid"))!.text).toMatch(/declined the offer/);
    expect(reason(job("Driftwood"))!.date).toBe("2026-11-14");
    expect(hint(job("Driftwood"), outcome("rejected"), S, NOW)).toBe("14 Nov");
  });
});

describe("notes", () => {
  it("parses dated log lines under the log heading only", () => {
    const text = "- 2026-01-01 not in the log\n\n## Log\n\n- 2026-10-02 applied\n* 2026-10-03: follow-up\n- undated\n";
    expect(parseLogs(text, "Log")).toEqual([
      { date: "2026-10-02", text: "applied" },
      { date: "2026-10-03", text: "follow-up" },
    ]);
  });

  it("reads company and role from the folder name pattern", () => {
    const m = folderRegex(S.folderPattern).exec("Corvid Space Systems - Ingénieur Radio (5G NTN) (Milan)")!.groups!;
    expect(m).toEqual({ company: "Corvid Space Systems", role: "Ingénieur Radio (5G NTN)", location: "Milan" });
    expect(fillPattern(S.folderPattern, { company: " Acme ", role: "Intern", location: "" })).toBe("Acme - Intern");
  });

  it("ends the log at the next heading of its level", () => {
    const text = "## Log\n\n- 2026-10-02 applied\n\n### Later\n\n- 2026-10-03 call\n\n## Dates\n\n- 2026-10-04 not the log\n";
    expect(parseLogs(text, "Log").map((l) => l.text)).toEqual(["applied", "call"]);
    expect(parseLogs(text.replace(/\n/g, "\r\n"), "Log").map((l) => l.text)).toEqual(["applied", "call"]);
  });

  it("drops an empty location with its separator", () => {
    const v = { company: "Acme", role: "Intern", location: "" };
    expect(fillPattern("{company} - {role} - {location}", v)).toBe("Acme - Intern");
    expect(fillPattern("{company} - {location} - {role}", v)).toBe("Acme - Intern");
    expect(fillPattern("{location} - {company}", v)).toBe("Acme");
  });

  it("names the note after the folder", () => {
    const name = (folder: string, note: string) => noteFileName(folder, note, S.folderPattern);
    expect(name("Acme - Intern (Paris)", "application.md")).toBe("application.md");
    expect(name("Acme - Intern (Paris)", "{company}.md")).toBe("Acme.md");
    expect(name("Acme - Intern", "{company} {role}")).toBe("Acme Intern.md");
    expect(name("Something else", "{company}.md")).toBe("Something else.md");
  });

  it("reads the configured property names", () => {
    const s = withDefaults({ properties: { ...S.properties, company: "employer", status: "state" } });
    expect(makeJob("X", "p", { employer: "Acme", state: "oa" }, "", s)).toMatchObject({ company: "Acme", status: "oa" });
  });
});

describe("next meeting", () => {
  const fm = {
    interview_1: "2026-12-07T11:30:00", interview_1_meeting: "https://one",
    interview_2: "2026-12-23T11:45:00", interview_2_meeting: "https://two",
    interview_3: "2027-01-12T15:00:00",
  };
  it("is the link of the next round, still there shortly after the start", () => {
    expect(nextMeeting(fm, S, NOW)).toBe("https://two");
    expect(nextMeeting(fm, S, new Date(2026, 11, 7, 9, 0))).toBe("https://one");
  });
  it("does not offer another round's link", () => {
    expect(nextMeeting(fm, S, new Date(2026, 11, 24))).toBe("");
    expect(nextMeeting({ interview_1: "2027-01-01", interview_1_meeting: "javascript:x" }, S, NOW)).toBe("");
  });
  it("does not count the link as a round", () => {
    expect(hint(make({ status: "interview", applied: "2026-11-01", ...fm }), stage("Interview"), S, new Date(2027, 1, 1))).toBe("3 rounds");
  });
});
