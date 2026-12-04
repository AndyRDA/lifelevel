import { DAY_ROLLOVER_HOUR, type DawnInfo, type DayKey, type WeekKey } from "./types";

const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function pad4(value: number): string {
  return String(value).padStart(4, "0");
}

/**
 * Formats a calendar date (1-indexed month and day) into a `DayKey` ("YYYY-MM-DD").
 */
export function formatDayKey(year: number, month: number, day: number): DayKey {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Parses and validates a "YYYY-MM-DD" `DayKey` into numeric calendar components.
 */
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
 * Computes the LifeLevel `DayKey` for a local timestamp using the 04:00 local rollover.
 * Times between 00:00:00.000 and 03:59:59.999 belong to the previous calendar day.
 * Uses local calendar arithmetic (at noon) rather than millisecond subtraction so
 * Daylight Saving Time transitions never shift the rollover boundary.
 */
export function getDayKey(now: Date): DayKey {
  const time = now.getTime();
  if (Number.isNaN(time)) {
    throw new Error("Invalid Date passed to getDayKey.");
  }

  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const hours = now.getHours();

  if (hours < DAY_ROLLOVER_HOUR) {
    const shifted = new Date(year, month, day - 1, 12, 0, 0, 0);
    return formatDayKey(
      shifted.getFullYear(),
      shifted.getMonth() + 1,
      shifted.getDate(),
    );
  }

  return formatDayKey(year, month + 1, day);
}

/**
 * Adds a signed integer number of calendar days to a `DayKey`.
 */
export function addDays(dayKey: DayKey, deltaDays: number): DayKey {
  if (!Number.isInteger(deltaDays)) {
    throw new Error(`deltaDays must be an integer, received ${deltaDays}.`);
  }
  const { year, month, day } = parseDayKey(dayKey);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatDayKey(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/**
 * Returns the `DayKey` immediately preceding `dayKey`.
 */
export function getPreviousDayKey(dayKey: DayKey): DayKey {
  return addDays(dayKey, -1);
}

/**
 * Returns the `DayKey` immediately following `dayKey`.
 */
export function getNextDayKey(dayKey: DayKey): DayKey {
  return addDays(dayKey, 1);
}

/**
 * Returns the signed number of calendar days from `fromDayKey` to `toDayKey`.
 * Positive when `toDayKey` is after `fromDayKey`, 0 when equal, negative when before.
 */
export function diffDayKeys(fromDayKey: DayKey, toDayKey: DayKey): number {
  const from = parseDayKey(fromDayKey);
  const to = parseDayKey(toDayKey);
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toUtc - fromUtc) / MS_PER_DAY);
}

/**
 * Compares two `DayKey` values: -1 if `a < b`, 0 if equal, 1 if `a > b`.
 */
export function compareDayKeys(a: DayKey, b: DayKey): -1 | 0 | 1 {
  const diff = diffDayKeys(b, a);
  if (diff < 0) return -1;
  if (diff > 0) return 1;
  return 0;
}

/**
 * Computes the ISO 8601 week identifier ("YYYY-Www", Monday-start) for a `DayKey` or `Date`.
 * When given a `Date`, applies the 04:00 local rollover first via `getDayKey`.
 */
export function getWeekKey(dayKeyOrDate: DayKey | Date): WeekKey {
  const dayKey = dayKeyOrDate instanceof Date ? getDayKey(dayKeyOrDate) : dayKeyOrDate;
  const { year, month, day } = parseDayKey(dayKey);

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const isoDayOfWeek = utcDate.getUTCDay() || 7; // Monday = 1 ... Sunday = 7
  // Shift to Thursday of the same ISO week to determine the canonical ISO week-year.
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - isoDayOfWeek);

  const isoYear = utcDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNumber = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7);

  return `${pad4(isoYear)}-W${pad2(weekNumber)}`;
}

/**
 * Returns the local `Date` of the next 04:00 dawn strictly after `now`.
 */
export function getNextDawn(now: Date): Date {
  const time = now.getTime();
  if (Number.isNaN(time)) {
    throw new Error("Invalid Date passed to getNextDawn.");
  }

  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();

  if (now.getHours() < DAY_ROLLOVER_HOUR) {
    return new Date(year, month, day, DAY_ROLLOVER_HOUR, 0, 0, 0);
  }

  return new Date(year, month, day + 1, DAY_ROLLOVER_HOUR, 0, 0, 0);
}

/**
 * Returns the current `DayKey`, the next 04:00 local dawn `Date`, and remaining milliseconds.
 */
export function getDawnInfo(now: Date): DawnInfo {
  const currentDayKey = getDayKey(now);
  const nextDawnAt = getNextDawn(now);
  const msUntilNextDawn = Math.max(0, nextDawnAt.getTime() - now.getTime());

  return {
    currentDayKey,
    nextDawnAt,
    msUntilNextDawn,
  };
}
