// Small local-time date helpers (no moment, so the model is testable outside Obsidian).

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Parse `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM[:SS]` as local time. */
export function parseDate(value: string): Date | null {
  const m = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
}

/** True for a real calendar date, with or without a time. */
export function isDate(value: string): boolean {
  const d = parseDate(value);
  return !!d && isoDate(d) === value.trim().slice(0, 10);
}

export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isoMinute = (d: Date) => `${isoDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const today = (now = new Date()) => isoDate(now);

/** "8 Dec" */
export function shortDate(value: unknown): string {
  const d = parseDate(String(value ?? ""));
  return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : "";
}

/** "Thu 14 Jan 09:30" (withYear: "Thu 14 Jan 2027, 09:30") */
export function longDateTime(d: Date, withYear = false): string {
  const day = `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return withYear ? `${day} ${d.getFullYear()}, ${time}` : `${day} ${time}`;
}

/** Whole days from the given date to `now` (calendar days, local time). */
export function daysSince(value: unknown, now = new Date()): number {
  const d = parseDate(String(value ?? ""));
  if (!d) return 0;
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((b - a) / 86_400_000);
}
