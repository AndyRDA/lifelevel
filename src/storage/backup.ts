import { parseDayKey } from "../game/day";
import {
  HABIT_MEASURES,
  HABIT_STATUSES,
  HABIT_WEIGHTS,
  PROOF_SOURCES,
  QUEST_KINDS,
  QUEST_STATUSES,
  type ActiveTimer,
  type DayKey,
  type Habit,
  type HabitStreakState,
  type LockedQuest,
  type Profile,
} from "../game/types";

export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupPayload {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  app: "LifeLevel";
  exportedAt: string;
  profile: Profile | null;
  habits: Habit[];
  quests: LockedQuest[];
  activeTimers: ActiveTimer[];
}

export class BackupValidationError extends Error {
  override name = "BackupValidationError";
}

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const WEEK_KEY = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;

function fail(path: string, message: string): never {
  throw new BackupValidationError(`${path}: ${message}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(path, "must be a JSON object.");
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    fail(path, "must be an array.");
  }
  return value;
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail(path, "must be a non-empty string.");
  }
  return value;
}

function optionalString(value: unknown, path: string): string | undefined {
  if (value !== undefined && typeof value !== "string") {
    fail(path, "must be a string when provided.");
  }
  return value;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") {
    fail(path, "must be a boolean.");
  }
  return value;
}

function number(value: unknown, path: string, { min = 0, integer = false, positive = false } = {}): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    (positive && value <= 0) ||
    (integer && !Number.isInteger(value))
  ) {
    fail(path, `must be a finite ${integer ? "integer" : "number"} ${positive ? "> 0" : ">= 0"}.`);
  }
  return value;
}

function timestamp(value: unknown, path: string): string {
  if (typeof value !== "string" || !ISO_TIMESTAMP.test(value) || Number.isNaN(Date.parse(value))) {
    fail(path, "must be an ISO-8601 timestamp.");
  }
  return value;
}

function dayKey(value: unknown, path: string): DayKey {
  if (typeof value !== "string") {
    fail(path, 'must be a "YYYY-MM-DD" DayKey.');
  }
  try {
    parseDayKey(value);
  } catch (err) {
    fail(path, (err as Error).message);
  }
  return value;
}

function nullable<T>(check: (value: unknown, path: string) => T) {
  return (value: unknown, path: string): T | null => (value === null ? null : check(value, path));
}

function oneOf<T extends string>(allowed: readonly T[]) {
  return (value: unknown, path: string): T => {
    if (!allowed.includes(value as T)) {
      fail(path, `must be one of ${allowed.join(", ")}.`);
    }
    return value as T;
  };
}

function weekKey(value: unknown, path: string): string {
  if (typeof value !== "string" || !WEEK_KEY.test(value)) {
    fail(path, 'must be a "YYYY-Www" WeekKey.');
  }
  return value;
}

function validateProfile(value: unknown, path: string): Profile {
  const obj = record(value, path);
  if (obj.id !== "hunter") {
    fail(`${path}.id`, 'must be "hunter".');
  }
  return {
    id: "hunter",
    name: nonEmptyString(obj.name, `${path}.name`),
    awakenedAt: timestamp(obj.awakenedAt, `${path}.awakenedAt`),
    lifetimeExp: number(obj.lifetimeExp, `${path}.lifetimeExp`),
    lastRecallWeekKey: nullable(weekKey)(obj.lastRecallWeekKey, `${path}.lastRecallWeekKey`),
  };
}

function validateStreak(value: unknown, path: string): HabitStreakState {
  const obj = record(value, path);
  const count = (key: string) => number(obj[key], `${path}.${key}`, { integer: true });
  return {
    current: count("current"),
    best: count("best"),
    consecutiveMisses: count("consecutiveMisses"),
    stepDownLevel: count("stepDownLevel"),
    lastEvaluatedDayKey: nullable(dayKey)(obj.lastEvaluatedDayKey, `${path}.lastEvaluatedDayKey`),
  };
}

function validateHabit(value: unknown, path: string): Habit {
  const obj = record(value, path);
  return {
    id: nonEmptyString(obj.id, `${path}.id`),
    name: nonEmptyString(obj.name, `${path}.name`),
    measure: oneOf(HABIT_MEASURES)(obj.measure, `${path}.measure`),
    target: number(obj.target, `${path}.target`, { positive: true }),
    unit: optionalString(obj.unit, `${path}.unit`),
    weight: oneOf(HABIT_WEIGHTS)(obj.weight, `${path}.weight`),
    physical: boolean(obj.physical, `${path}.physical`),
    proofSource: oneOf(PROOF_SOURCES)(obj.proofSource, `${path}.proofSource`),
    status: oneOf(HABIT_STATUSES)(obj.status, `${path}.status`),
    createdAt: timestamp(obj.createdAt, `${path}.createdAt`),
    retiredAt: nullable(timestamp)(obj.retiredAt, `${path}.retiredAt`),
    streak: validateStreak(obj.streak, `${path}.streak`),
  };
}

function validateQuest(value: unknown, path: string): LockedQuest {
  const obj = record(value, path);
  return {
    id: nonEmptyString(obj.id, `${path}.id`),
    dayKey: dayKey(obj.dayKey, `${path}.dayKey`),
    habitId: nonEmptyString(obj.habitId, `${path}.habitId`),
    habitName: nonEmptyString(obj.habitName, `${path}.habitName`),
    measure: oneOf(HABIT_MEASURES)(obj.measure, `${path}.measure`),
    unit: optionalString(obj.unit, `${path}.unit`),
    weight: oneOf(HABIT_WEIGHTS)(obj.weight, `${path}.weight`),
    physical: boolean(obj.physical, `${path}.physical`),
    kind: oneOf(QUEST_KINDS)(obj.kind, `${path}.kind`),
    baseTarget: number(obj.baseTarget, `${path}.baseTarget`, { positive: true }),
    target: number(obj.target, `${path}.target`, { positive: true }),
    status: oneOf(QUEST_STATUSES)(obj.status, `${path}.status`),
    reportedAmount: number(obj.reportedAmount, `${path}.reportedAmount`),
    expAwarded: number(obj.expAwarded, `${path}.expAwarded`),
    proofSource: nullable(oneOf(PROOF_SOURCES))(obj.proofSource, `${path}.proofSource`),
    recalled: boolean(obj.recalled, `${path}.recalled`),
    lockedAt: timestamp(obj.lockedAt, `${path}.lockedAt`),
    completedAt: nullable(timestamp)(obj.completedAt, `${path}.completedAt`),
  };
}

function validateTimer(value: unknown, path: string): ActiveTimer {
  const obj = record(value, path);
  return {
    questId: nonEmptyString(obj.questId, `${path}.questId`),
    habitId: nonEmptyString(obj.habitId, `${path}.habitId`),
    dayKey: dayKey(obj.dayKey, `${path}.dayKey`),
    startedAt: timestamp(obj.startedAt, `${path}.startedAt`),
  };
}

function uniqueList<T>(
  value: unknown,
  path: string,
  validate: (item: unknown, path: string) => T,
  key: (item: T) => string,
): T[] {
  const seen = new Set<string>();
  return list(value, path).map((item, index) => {
    const validated = validate(item, `${path}[${index}]`);
    if (seen.has(key(validated))) {
      fail(`${path}[${index}]`, `duplicate id "${key(validated)}".`);
    }
    seen.add(key(validated));
    return validated;
  });
}

/**
 * Rebuilds each record field by field, so fields from older app versions are dropped
 * and old backups still import.
 */
export function validateBackupPayload(payload: unknown): BackupPayload {
  const root = record(payload, "backup");
  if (root.app !== "LifeLevel") {
    fail("backup.app", `unsupported app "${String(root.app)}"; expected "LifeLevel".`);
  }
  if (root.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    fail(
      "backup.schemaVersion",
      `unsupported schemaVersion ${JSON.stringify(root.schemaVersion)}; expected ${BACKUP_SCHEMA_VERSION}.`,
    );
  }
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: "LifeLevel",
    exportedAt: timestamp(root.exportedAt, "backup.exportedAt"),
    profile: nullable(validateProfile)(root.profile, "backup.profile"),
    habits: uniqueList(root.habits, "backup.habits", validateHabit, (habit) => habit.id),
    quests: uniqueList(root.quests, "backup.quests", validateQuest, (quest) => quest.id),
    activeTimers: uniqueList(
      root.activeTimers ?? [],
      "backup.activeTimers",
      validateTimer,
      (timer) => timer.questId,
    ),
  };
}

export function parseBackupJson(json: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new BackupValidationError(`Invalid backup JSON: ${(err as Error).message}`);
  }
  return validateBackupPayload(parsed);
}

export function serializeBackup(payload: BackupPayload): string {
  return JSON.stringify(payload, null, 2);
}

export function createBackupFilename(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `lifelevel-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}
