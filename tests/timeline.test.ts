import { describe, expect, it } from "vitest";
import { makeJob } from "../src/core/model";
import { DEFAULT_SETTINGS as S, withDefaults } from "../src/core/settings";
import { buildTimeline, shapeRow, timeRange, type TimelineRow } from "../src/core/timeline";
import { demoJobs } from "./fixtures";

const NOW = new Date(2026, 11, 23, 12, 0);
const all = buildTimeline(demoJobs(), S, NOW);
const row = (company: string) => [...all.active, ...all.closed].find((r) => r.job.company.startsWith(company))!;
const one = (fm: Record<string, unknown>, log: string[] = [], s = S): TimelineRow => {
  const job = makeJob("X - Y (Z)", "p", fm, `## Log\n\n${log.map((l) => `- ${l}`).join("\n")}\n`, s);
  const t = buildTimeline([job], s, NOW);
  return [...t.active, ...t.closed][0];
};
const x = (t: number) => (t - new Date(2026, 8, 1).getTime()) / 86_400_000 * 5; // 5 px a day
const shape = (r: TimelineRow) => shapeRow(r, x, NOW, S.staleDays);

describe("timeline rows", () => {
  it("lists what was applied to, active and closed apart", () => {
    expect(all.active).toHaveLength(12);
    expect(all.closed).toHaveLength(13);
    expect(all.active.slice(0, 2).map((r) => r.label)).toEqual(["Open", "Open"]);
    expect(all.active[all.active.length - 1].label).toBe("Waiting");
    expect(all.closed[0].end).toBe("2026-11-30");
  });

  it("orders events of one day by stage", () => {
    const r = one({ status: "offer", applied: "2026-10-25", interview_1: "2026-12-14T10:00:00", offered: "2026-12-14" });
    expect(r.events.map((e) => S.stages[e.stage].label)).toEqual(["Applied", "Interview", "Offer"]);
    expect(r.hint).toBe("offer 9d");
  });

  it("says where an open application is", () => {
    expect(row("Bluefin").hint).toBe("next 12 Jan");
    expect(row("Pinecrest").hint).toBe("2d");
    expect(one({ status: "interview", applied: "2026-11-01", interview_1: "2026-12-01T10:00:00" }).hint).toBe("last 1 Dec");
  });

  it("shows a stage without a date from the log line that mentions it, else from today", () => {
    const r = row("Emberline");
    expect(r.events[1]).toEqual({ date: "2026-12-21", stage: 2, round: 0, undated: true });
    expect(r.hint).toBe("no date yet");
    expect(one({ status: "oa", applied: "2026-11-01" }, ["2026-11-02 loaded the form"]).events[1].date).toBe("2026-12-23");
  });

  it("dates an outcome by the log line that explains it", () => {
    expect(row("Driftwood")).toMatchObject({ end: "2026-11-14", faded: false });
    expect(one({ status: "rejected", applied: "2026-11-01" }).end).toBe("2026-11-01");
  });

  it("does not count the day an application was marked ghosted as activity", () => {
    expect(row("Alder")).toMatchObject({ faded: true, last: "2026-09-10" });
  });

  it("skips dates it cannot read", () => {
    expect(one({ status: "applied", applied: "soon" })).toBeUndefined();
  });

  it("follows the configured stages", () => {
    const s = withDefaults({ staleOutcome: "silent", outcomes: ["silent"], stages: [
      { label: "Sent", status: "sent", property: "date_sent", openLabel: "Quiet", rounds: false, splitRounds: false },
    ] });
    expect(one({ status: "silent", date_sent: "2026-11-01" }, ["2026-12-20 marked silent"], s)).toMatchObject({ faded: true, last: "2026-11-01" });
  });
});

describe("timeline shapes", () => {
  it("are finite and in order for every row", () => {
    for (const r of [...all.active, ...all.closed]) {
      const { marks, bands, right } = shape(r);
      expect(Number.isFinite(right)).toBe(true);
      marks.forEach((m, i) => i && expect(m.x).toBeGreaterThanOrEqual(marks[i - 1].x + 7));
      for (const b of bands) expect(b.to).toBeGreaterThan(b.from);
    }
  });

  it("outline what has not happened yet", () => {
    const { marks, ahead } = shape(row("Bluefin"));
    expect(marks.map((m) => m.hollow)).toEqual([false, false, false, true]);
    expect(ahead).toHaveLength(1);
    expect(shape(row("Emberline")).marks[1].hollow).toBe(true);
  });

  it("keep the colour of the furthest stage", () => {
    const r = one({ status: "offer", applied: "2026-10-01", offered: "2026-11-01", interview_1: "2026-11-20T10:00:00" });
    expect(shape(r).bands.map((b) => b.stage)).toEqual([0, 3, 3]);
  });

  it("fade out without an end marker when nobody answered", () => {
    const { end, bands, right } = shape(row("Alder"));
    expect(end).toBeNull();
    expect(bands[0].fadeFrom).toBeCloseTo(bands[0].from);
    expect(right).toBeCloseTo(x(new Date(2026, 9, 10).getTime()), 0);
  });

  it("separate an answer on the day of applying", () => {
    const { marks, end } = shape(one({ status: "rejected", applied: "2026-10-13" }, ["2026-10-13 rejected"]));
    expect(end).toBe(marks[0].x + 7);
  });

  it("zoom to the rows shown", () => {
    const [from] = timeRange(all.active, NOW), [fromAll] = timeRange([...all.active, ...all.closed], NOW);
    expect(from).toBeGreaterThan(fromAll);
  });
});
