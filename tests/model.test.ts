import { describe, expect, it } from "vitest";
import { buildFlow, folderName, folderRegex, hint, makeJob, parseLogs, reason, stagesOf } from "../src/model";
import { DEFAULT_SETTINGS as S, withDefaults } from "../src/settings";
import { demoJobs } from "./fixtures";

const NOW = new Date(2026, 11, 23, 12, 0);
const job = (folder: string) => demoJobs().find((j) => j.folder.startsWith(folder))!;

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
      "Offer>Withdrawn@3": 2,
    });
  });

  it("leaves out applications that were never applied to", () => {
    const flow = buildFlow(demoJobs(), S);
    expect(flow.nodes.find((n) => n.label === "Applied")!.jobs).toHaveLength(25);
  });

  it("counts an offer or an interview status as having interviewed", () => {
    expect(stagesOf(job("Emberline"), S)).toEqual(["Applied", "Interview", "In progress"]);
    const informal = makeJob("X - Y (Z)", "p", { status: "offer", applied: "2026-11-01" }, "", S);
    expect(stagesOf(informal, S)).toEqual(["Applied", "Interview", "Offer", "Open"]);
  });

  it("follows renamed fields and statuses", () => {
    const s = withDefaults({ appliedStatus: "sent", fields: { ...S.fields, applied: "date_applied" } });
    const j = makeJob("X - Y (Z)", "p", { status: "sent", date_applied: "2026-11-01" }, "", s);
    expect(stagesOf(j, s)).toEqual(["Applied", "Waiting"]);
    expect(buildFlow([j], s).nodes).toHaveLength(2);
  });
});

describe("hover details", () => {
  it("summarises interview rounds", () => {
    expect(hint(job("Bluefin"), "In progress", S, NOW)).toBe("next 12 Jan");
    expect(hint(job("Arclight"), "Interview", S, NOW)).toBe("2 rounds");
    expect(hint(job("Emberline"), "In progress", S, NOW)).toBe("invited");
  });

  it("shows age of waiting applications", () => {
    expect(hint(job("Pinecrest"), "Waiting", S, NOW)).toBe("21 Dec · 2d");
  });

  it("picks the log line that explains an outcome", () => {
    expect(reason(job("Corvid"), "Withdrawn")!.text).toMatch(/declined the offer/);
    expect(reason(job("Driftwood"), "Rejected")!.date).toBe("2026-11-14");
    expect(hint(job("Driftwood"), "Rejected", S, NOW)).toBe("14 Nov");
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
    expect(folderName(S.folderPattern, { company: " Acme ", role: "Intern", location: "" })).toBe("Acme - Intern");
  });
});
