// A fictional job search, used by the tests and for the README screenshot.
import { makeJob, type Frontmatter, type Job } from "../src/core/model";
import { DEFAULT_SETTINGS } from "../src/core/settings";

interface Demo {
  folder: string;
  fm: Frontmatter;
  log: string[];
}

const D: Demo[] = [
  { folder: "Arclight Labs - Radio Firmware Intern (Lyon)", fm: { status: "offer", applied: "2026-10-02", offered: "2026-11-20", interview_1: "2026-10-20T10:00:00", interview_2: "2026-11-04T14:00:00" },
    log: ["2026-10-02 applied", "2026-10-20 first interview", "2026-11-04 technical round with the team", "2026-11-20 offer: six months from March, details to follow"] },
  { folder: "Bluefin Networks - 6G Research Intern (Hamburg)", fm: { status: "interview", applied: "2026-11-10", interview_1: "2026-12-07T11:30:00", interview_2: "2026-12-16T10:00:00", interview_3: "2027-01-12T15:00:00" },
    log: ["2026-11-10 applied", "2026-12-07 hiring manager screen", "2026-12-16 two technical interviews", "2026-12-18 invited to a final round"] },
  { folder: "Corvid Systems - Satellite Link Intern (Toulouse)", fm: { status: "declined", applied: "2026-09-15", offered: "2026-10-08", interview_1: "2026-10-01T15:00:00" },
    log: ["2026-09-15 applied", "2026-10-01 interview with the lab", "2026-10-08 verbal offer", "2026-11-28 declined the offer after accepting another one"] },
  { folder: "Driftwood Semi - RF Validation Intern (Grenoble)", fm: { status: "rejected", applied: "2026-10-12", interview_1: "2026-11-03T09:00:00" },
    log: ["2026-10-12 applied", "2026-11-03 interview", "2026-11-14 rejected: the position went to a candidate with lab experience"] },
  { folder: "Emberline - Network Automation Intern (Paris)", fm: { status: "interview", applied: "2026-11-25" },
    log: ["2026-11-25 applied", "2026-12-21 invited to a day of virtual interviews, dates to agree"] },
  { folder: "Fjordlink - Positioning Thesis (Oslo)", fm: { status: "offer", applied: "2026-11-01", offered: "2026-12-12", interview_1: "2026-12-02T13:00:00" },
    log: ["2026-11-01 applied", "2026-12-02 interview with the supervisor", "2026-12-12 selected for the thesis, formal proposal by email"] },
  { folder: "Granite RF - Antenna Test Intern (Stuttgart)", fm: { status: "interview", applied: "2026-12-01", interview_1: "2027-01-14T09:30:00" },
    log: ["2026-12-01 applied", "2026-12-17 interview invitation for 14 Jan"] },
  { folder: "Halcyon Orbital - Ground Segment Intern (Bremen)", fm: { status: "rescinded", applied: "2026-09-20", offered: "2026-11-02", interview_1: "2026-10-15T11:00:00", interview_2: "2026-10-28T15:00:00" },
    log: ["2026-09-20 applied", "2026-10-15 HR call", "2026-10-28 interview with the managers", "2026-11-02 offer", "2026-11-30 offer withdrawn by the company after a hiring freeze"] },
  ...["Ironbark Robotics - Perception Intern (Zurich)", "Kestrel Devices - Embedded Linux Intern (Eindhoven)", "Lanternfish - DSP Intern (Barcelona)",
    "Mossgate - Cloud RAN Intern (Dublin)", "Nightjar Labs - ML for Networks Intern (Paris)", "Oriel Signal - Channel Modelling Intern (Ghent)",
    "Pinecrest - Test Automation Intern (Lyon)"].map((folder, i): Demo => ({
    folder, fm: { status: "applied", applied: `2026-${i < 4 ? "10" : "12"}-${String(3 + i * 3).padStart(2, "0")}` },
    log: [`2026-${i < 4 ? "10" : "12"}-${String(3 + i * 3).padStart(2, "0")} applied`],
  })),
  ...["Quillon - SDR Intern (Rennes)", "Rookery - Protocol Stack Intern (Copenhagen)", "Saltmarsh - Edge AI Intern (Nice)",
    "Tidewater - Wireless Security Intern (Porto)", "Umber - PHY Simulation Intern (Valencia)", "Vireo - Telemetry Intern (Vienna)",
    "Wrenfield - Connectivity Analyst Intern (Turin)", "Yarrow - 5G Core Intern (Grenoble)", "Zephyr Instruments - EMC Intern (Lille)"].map((folder, i): Demo => ({
    folder, fm: { status: "rejected", applied: `2026-10-${String(1 + i * 2).padStart(2, "0")}` },
    log: [`2026-10-${String(1 + i * 2).padStart(2, "0")} applied`, `2026-11-${String(2 + i * 2).padStart(2, "0")} rejected by email, no reason given`],
  })),
  { folder: "Alder Mobility - Telematics Intern (Prague)", fm: { status: "ghosted", applied: "2026-09-10" }, log: ["2026-09-10 applied", "2026-11-15 marked ghosted: no reply since 10 Sep"] },
  { folder: "Birchway - Spectrum Intern (Delft)", fm: { status: "saved" }, log: ["2026-12-20 saved listing"] },
];

const note = (d: Demo) =>
  `---\n${Object.entries(d.fm).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n\nListing text.\n\n## Log\n\n${d.log.map((l) => `- ${l}`).join("\n")}\n`;

export const demoNotes = D.map((d) => ({ folder: d.folder, fm: d.fm, text: note(d) }));

export const demoJobs = (): Job[] =>
  demoNotes.map((d) => makeJob(d.folder, `applications/${d.folder}/application.md`, d.fm, d.text, DEFAULT_SETTINGS));
