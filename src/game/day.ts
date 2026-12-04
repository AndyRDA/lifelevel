import { DAY_ROLLOVER_HOUR, type DayKey, type WeekKey } from "./types";

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function formatDayKey(year: number, month: number, day: number): DayKey {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function parseDayKey(dayKey: DayKey): { year: number; month: number; day: number } {
  const match = DAY_KEY_PATTERN.exec(dayKey);
  if (!match) {
    throw new Error(`Invalid DayKey "${dayKey}": expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date in DayKey "${dayKey}".`);
  }
  return { year, month, day };
}

/**
 * Times from 00:00 to 03:59 local belong to the previous day. Shifting by calendar day
 * at noon, rather than subtracting hours, keeps DST transitions from moving the boundary.
 */
export function getDayKey(now: Date): DayKey {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to getDayKey.");
  }
  const dayOffset = now.getHours() < DAY_ROLLOVER_HOUR ? -1 : 0;
  const local = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 12);
  return formatDayKey(local.getFullYear(), local.getMonth() + 1, local.getDate());
}

export function addDays(dayKey: DayKey, deltaDays: number): DayKey {
  const { year, month, day } = parseDayKey(dayKey);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatDayKey(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/** Signed whole days from `from` to `to`. */
export function diffDayKeys(from: DayKey, to: DayKey): number {
  const a = parseDayKey(from);
  const b = parseDayKey(to);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / MS_PER_DAY,
  );
}

export function getWeekKey(dayKey: DayKey): WeekKey {
  const { year, month, day } = parseDayKey(dayKey);
  const date = new Date(Date.UTC(year, month - 1, day));
  const isoDayOfWeek = date.getUTCDay() || 7;
  // The Thursday of an ISO week decides which year the week belongs to.
  date.setUTCDate(date.getUTCDate() + 4 - isoDayOfWeek);
  const isoYear = date.getUTCFullYear();
  const week = Math.ceil(((date.getTime() - Date.UTC(isoYear, 0, 1)) / MS_PER_DAY + 1) / 7);
  return `${pad(isoYear, 4)}-W${pad(week)}`;
}

/** The first 04:00 local strictly after `now`. */
export function getNextDawn(now: Date): Date {
  const dayOffset = now.getHours() < DAY_ROLLOVER_HOUR ? 0 : 1;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, DAY_ROLLOVER_HOUR);
}
