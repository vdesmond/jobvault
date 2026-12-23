// Settings types and defaults. No Obsidian imports here, so the model stays unit-testable.

export interface FieldNames {
  status: string;
  company: string;
  role: string;
  location: string;
  country: string;
  url: string;
  applied: string;
  offered: string;
  /** Interview rounds are `<interviewPrefix>1`, `<interviewPrefix>2`, … */
  interviewPrefix: string;
  meeting: string;
  prep: string;
}

export interface JobVaultSettings {
  /** Folder holding one subfolder per application. */
  jobsFolder: string;
  /** Name of the tracking note inside each application folder. */
  noteName: string;
  /** Template for new tracking notes; `{{date}}` becomes today. Empty or missing: a built-in default. */
  templatePath: string;
  /** Note opened by "Open application flow". */
  flowNote: string;
  /** Folder name of a new application. Placeholders: {company} {role} {location}. */
  folderPattern: string;
  /** Heading (without #) of the dated log list; it must be the last section of the note. */
  logHeading: string;
  /** Status values offered by "Update status", in order. */
  statuses: string[];
  /** Status values with a meaning in the flow and the commands. */
  newStatus: string;
  appliedStatus: string;
  interviewStatus: string;
  offerStatus: string;
  ghostedStatus: string;
  fields: FieldNames;
  /** Interview prep note created by "Add interview" (inside the application folder). */
  prepNoteName: string;
  /** Subfolder and files copied by "New application" from an earlier application. */
  resumeFolder: string;
  resumeFiles: string[];
  /** "Stale applications" lists applied ones with no log activity for this many days. */
  staleDays: number;
}

export const DEFAULT_SETTINGS: JobVaultSettings = {
  jobsFolder: "current-jobs",
  noteName: "job description.md",
  templatePath: "templates/job description.md",
  flowNote: "application-flow.md",
  folderPattern: "{company} - {role} ({location})",
  logHeading: "Log",
  statuses: ["saved", "applied", "oa", "interview", "offer", "rejected", "ghosted", "withdrawn"],
  newStatus: "saved",
  appliedStatus: "applied",
  interviewStatus: "interview",
  offerStatus: "offer",
  ghostedStatus: "ghosted",
  fields: {
    status: "status",
    company: "company",
    role: "role",
    location: "location",
    country: "country",
    url: "url",
    applied: "applied",
    offered: "offered",
    interviewPrefix: "interview_",
    meeting: "meeting",
    prep: "prep",
  },
  prepNoteName: "interview-prep.md",
  resumeFolder: "resume",
  resumeFiles: ["resume.tex", "Makefile"],
  staleDays: 30,
};

export function withDefaults(saved: Partial<JobVaultSettings> | null | undefined): JobVaultSettings {
  const s = saved ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    fields: { ...DEFAULT_SETTINGS.fields, ...(s.fields ?? {}) },
  };
}
