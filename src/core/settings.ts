/** Default names of the properties that do not belong to a stage. */
export const FIELDS = {
  status: "status",
  company: "company",
  role: "role",
  location: "location",
  country: "country",
  url: "url",
  meeting: "meeting",
  prep: "prep",
  rating: "rating",
} as const;

export type Field = keyof typeof FIELDS;

/** One step of the pipeline: a column of the flow. */
export interface Stage {
  label: string;
  /** Status of an application that is currently at this stage. */
  status: string;
  /** Property that records the stage was reached; for a stage with rounds, the prefix of `<property>1`, `<property>2`, … */
  property: string;
  openLabel: string;
  rounds: boolean;
  /** Draw one column per round instead of one for the stage. */
  splitRounds: boolean;
}

export interface JobVaultSettings {
  jobsFolder: string;
  /** Name of the tracking note inside each application folder. Same placeholders as the folder name. */
  noteName: string;
  /** Template for new tracking notes; `{{date}}` becomes today. Empty or missing: a built-in default. */
  templatePath: string;
  /** Folder name of a new application. Placeholders: {company} {role} {location}. */
  folderPattern: string;
  /** Heading (without #) of the dated log list. */
  logHeading: string;
  /** Statuses before applying, not drawn; the first is the status of a new application. */
  beforeStatuses: string[];
  properties: Record<Field, string>;
  /** The pipeline, in order. Only applications that reached the first stage are drawn. */
  stages: Stage[];
  outcomes: string[];
  staleOutcome: string;
  /** Interview prep note created by "Add interview" (inside the application folder). */
  prepNoteName: string;
  /** Files copied by "New application" from an earlier application, as paths inside its folder. */
  copyFiles: string[];
  /** "Stale applications" lists those still at the first stage with no log activity for this many days. */
  staleDays: number;
  /** What the flow tab shows; remembers the last choice. */
  view: "flow" | "timeline";
  /** The timeline lists the closed applications too; remembers the last choice. */
  showClosed: boolean;
}

export const DEFAULT_SETTINGS: JobVaultSettings = {
  jobsFolder: "applications",
  noteName: "application.md",
  templatePath: "",
  folderPattern: "{company} - {role} ({location})",
  logHeading: "Log",
  beforeStatuses: ["saved"],
  properties: { ...FIELDS },
  stages: [
    { label: "Applied", status: "applied", property: "applied", openLabel: "Waiting", rounds: false, splitRounds: false },
    { label: "OA", status: "oa", property: "oa_", openLabel: "OA pending", rounds: true, splitRounds: false },
    { label: "Interview", status: "interview", property: "interview_", openLabel: "In progress", rounds: true, splitRounds: false },
    { label: "Offer", status: "offer", property: "offered", openLabel: "Open", rounds: false, splitRounds: false },
  ],
  outcomes: ["rejected", "ghosted", "declined", "rescinded", "withdrawn"],
  staleOutcome: "ghosted",
  prepNoteName: "interview-prep.md",
  copyFiles: ["resume/resume.tex", "cover-letter/cover-letter.tex"],
  staleDays: 30,
  view: "flow",
  showClosed: false,
};

export function withDefaults(saved: Partial<JobVaultSettings> | null): JobVaultSettings {
  const s = { ...DEFAULT_SETTINGS, ...saved };
  const stages = s.stages.length ? s.stages : DEFAULT_SETTINGS.stages;
  // Copies, so the settings tab never edits the defaults.
  return { ...s, properties: { ...FIELDS, ...s.properties }, stages: stages.map((x) => ({ ...x })), beforeStatuses: [...s.beforeStatuses], outcomes: [...s.outcomes], copyFiles: [...s.copyFiles] };
}

export const newStatus = (s: JobVaultSettings): string => s.beforeStatuses[0] ?? "saved";

export const allStatuses = (s: JobVaultSettings): string[] => [
  ...new Set([...s.beforeStatuses, ...s.stages.map((x) => x.status), ...s.outcomes]),
];
