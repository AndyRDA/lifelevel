import {
  BACKUP_SCHEMA_VERSION,
  type BackupPayload,
  type DayKey,
  type Habit,
  type HabitMeasure,
  type HabitStatus,
  type HabitStreakState,
  type HabitWeight,
  type LockedQuest,
  type Profile,
  type QuestKind,
  type QuestStatus,
  type StreakHealth,
  type WeekKey,
} from "../game/types";
import type { ActiveTimer, ProofSource } from "../proof/types";

const HABIT_MEASURES: ReadonlySet<string> = new Set<HabitMeasure>([
  "checkin",
  "count",
  "duration",
]);

const HABIT_WEIGHTS: ReadonlySet<string> = new Set<HabitWeight>([
  "standard",
  "hard",
  "brutal",
]);

const HABIT_STATUSES: ReadonlySet<string> = new Set<HabitStatus>([
  "active",
  "retired",
]);

const STREAK_HEALTHS: ReadonlySet<string> = new Set<StreakHealth>([
  "intact",
  "fractured",
  "broken",
]);

const PROOF_SOURCES: ReadonlySet<string> = new Set<ProofSource>([
  "honor",
  "timer",
  "camera",
  "health",
]);

const QUEST_KINDS: ReadonlySet<string> = new Set<QuestKind>([
  "standard",
  "recovery",
  "step_down",
]);

const QUEST_STATUSES: ReadonlySet<string> = new Set<QuestStatus>([
  "open",
  "partial",
  "cleared",
  "missed",
]);

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const DAY_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEK_KEY_REGEX = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;

export class BackupValidationError extends Error {
  readonly path?: string;

  constructor(message: string, path?: string) {
    super(message);
    this.name = "BackupValidationError";
    if (path !== undefined) {
      this.path = path;
    }
  }
}

function fail(message: string, path?: string): never {
  throw new BackupValidationError(
    path ? `${path}: ${message}` : message,
    path,
  );
}

function assertRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail("must be a JSON object.", path);
  }
  return value as Record<string, unknown>;
}

function assertNonEmptyString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail("must be a non-empty string.", path);
  }
  return value;
}

function assertOptionalString(
  value: unknown,
  path: string,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    fail("must be a string when provided.", path);
  }
  return value;
}

function assertNullableString(value: unknown, path: string): string | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    fail("must be a string or null.", path);
  }
  return value;
}

function assertBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") {
    fail("must be a boolean.", path);
  }
  return value;
}

function assertFiniteNonNegativeNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    fail("must be a finite number greater than or equal to 0.", path);
  }
  return value;
}

function assertFinitePositiveNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    fail("must be a finite number greater than 0.", path);
  }
  return value;
}

function assertNonNegativeInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail("must be a non-negative integer.", path);
  }
  return value;
}

function assertIsoTimestamp(value: unknown, path: string): string {
  if (
    typeof value !== "string" ||
    !ISO_TIMESTAMP_REGEX.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    fail("must be a valid ISO-8601 timestamp string.", path);
  }
  return value;
}

function assertNullableIsoTimestamp(
  value: unknown,
  path: string,
): string | null {
  if (value === null) {
    return null;
  }
  return assertIsoTimestamp(value, path);
}

function assertDayKey(value: unknown, path: string): DayKey {
  if (typeof value !== "string") {
    fail('must be a valid DayKey in "YYYY-MM-DD" format.', path);
  }
  const match = DAY_KEY_REGEX.exec(value);
  if (!match) {
    fail('must be a valid DayKey in "YYYY-MM-DD" format.', path);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    fail(`"${value}" is not a valid calendar date.`, path);
  }
  return value;
}

function assertNullableDayKey(value: unknown, path: string): DayKey | null {
  if (value === null) {
    return null;
  }
  return assertDayKey(value, path);
}

function assertNullableWeekKey(value: unknown, path: string): WeekKey | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string" || !WEEK_KEY_REGEX.test(value)) {
    fail('must be null or a valid WeekKey in "YYYY-Www" format.', path);
  }
  return value;
}

function assertEnum<T extends string>(
  value: unknown,
  allowed: ReadonlySet<string>,
  label: string,
  path: string,
): T {
  if (typeof value !== "string" || !allowed.has(value)) {
    fail(
      `must be a valid ${label} (${Array.from(allowed).join(", ")}).`,
      path,
    );
  }
  return value as T;
}

function validateProfile(value: unknown, path: string): Profile {
  const obj = assertRecord(value, path);

  if (obj.id !== "hunter") {
    fail('must be "hunter".', `${path}.id`);
  }

  return {
    id: "hunter",
    name: assertNonEmptyString(obj.name, `${path}.name`),
    awakenedAt: assertIsoTimestamp(obj.awakenedAt, `${path}.awakenedAt`),
    lifetimeExp: assertFiniteNonNegativeNumber(
      obj.lifetimeExp,
      `${path}.lifetimeExp`,
    ),
    lastRecallWeekKey: assertNullableWeekKey(
      obj.lastRecallWeekKey,
      `${path}.lastRecallWeekKey`,
    ),
    lastActiveDayKey: assertNullableDayKey(
      obj.lastActiveDayKey,
      `${path}.lastActiveDayKey`,
    ),
  };
}

function validateStreakState(
  value: unknown,
  path: string,
): HabitStreakState {
  const obj = assertRecord(value, path);

  return {
    current: assertNonNegativeInteger(obj.current, `${path}.current`),
    best: assertNonNegativeInteger(obj.best, `${path}.best`),
    health: assertEnum<StreakHealth>(
      obj.health,
      STREAK_HEALTHS,
      "StreakHealth",
      `${path}.health`,
    ),
    consecutiveMisses: assertNonNegativeInteger(
      obj.consecutiveMisses,
      `${path}.consecutiveMisses`,
    ),
    stepDownLevel: assertNonNegativeInteger(
      obj.stepDownLevel,
      `${path}.stepDownLevel`,
    ),
    lastEvaluatedDayKey: assertNullableDayKey(
      obj.lastEvaluatedDayKey,
      `${path}.lastEvaluatedDayKey`,
    ),
    lastClearedDayKey: assertNullableDayKey(
      obj.lastClearedDayKey,
      `${path}.lastClearedDayKey`,
    ),
    lastPenaltyNotice: assertNullableString(
      obj.lastPenaltyNotice,
      `${path}.lastPenaltyNotice`,
    ),
  };
}

function validateHabit(value: unknown, path: string): Habit {
  const obj = assertRecord(value, path);
  const unit = assertOptionalString(obj.unit, `${path}.unit`);

  const habit: Habit = {
    id: assertNonEmptyString(obj.id, `${path}.id`),
    name: assertNonEmptyString(obj.name, `${path}.name`),
    measure: assertEnum<HabitMeasure>(
      obj.measure,
      HABIT_MEASURES,
      "HabitMeasure",
      `${path}.measure`,
    ),
    target: assertFinitePositiveNumber(obj.target, `${path}.target`),
    weight: assertEnum<HabitWeight>(
      obj.weight,
      HABIT_WEIGHTS,
      "HabitWeight",
      `${path}.weight`,
    ),
    physical: assertBoolean(obj.physical, `${path}.physical`),
    proofSource: assertEnum<ProofSource>(
      obj.proofSource,
      PROOF_SOURCES,
      "ProofSource",
      `${path}.proofSource`,
    ),
    status: assertEnum<HabitStatus>(
      obj.status,
      HABIT_STATUSES,
      "HabitStatus",
      `${path}.status`,
    ),
    createdAt: assertIsoTimestamp(obj.createdAt, `${path}.createdAt`),
    retiredAt: assertNullableIsoTimestamp(obj.retiredAt, `${path}.retiredAt`),
    streak: validateStreakState(obj.streak, `${path}.streak`),
  };

  if (unit !== undefined) {
    habit.unit = unit;
  }

  return habit;
}

function validateQuest(value: unknown, path: string): LockedQuest {
  const obj = assertRecord(value, path);
  const unit = assertOptionalString(obj.unit, `${path}.unit`);
  const proofSource =
    obj.proofSource === null
      ? null
      : assertEnum<ProofSource>(
          obj.proofSource,
          PROOF_SOURCES,
          "ProofSource",
          `${path}.proofSource`,
        );

  const quest: LockedQuest = {
    id: assertNonEmptyString(obj.id, `${path}.id`),
    dayKey: assertDayKey(obj.dayKey, `${path}.dayKey`),
    habitId: assertNonEmptyString(obj.habitId, `${path}.habitId`),
    habitName: assertNonEmptyString(obj.habitName, `${path}.habitName`),
    measure: assertEnum<HabitMeasure>(
      obj.measure,
      HABIT_MEASURES,
      "HabitMeasure",
      `${path}.measure`,
    ),
    weight: assertEnum<HabitWeight>(
      obj.weight,
      HABIT_WEIGHTS,
      "HabitWeight",
      `${path}.weight`,
    ),
    physical: assertBoolean(obj.physical, `${path}.physical`),
    kind: assertEnum<QuestKind>(
      obj.kind,
      QUEST_KINDS,
      "QuestKind",
      `${path}.kind`,
    ),
    baseTarget: assertFinitePositiveNumber(
      obj.baseTarget,
      `${path}.baseTarget`,
    ),
    target: assertFinitePositiveNumber(obj.target, `${path}.target`),
    status: assertEnum<QuestStatus>(
      obj.status,
      QUEST_STATUSES,
      "QuestStatus",
      `${path}.status`,
    ),
    reportedAmount: assertFiniteNonNegativeNumber(
      obj.reportedAmount,
      `${path}.reportedAmount`,
    ),
    expAwarded: assertFiniteNonNegativeNumber(
      obj.expAwarded,
      `${path}.expAwarded`,
    ),
    proofSource,
    recalled: assertBoolean(obj.recalled, `${path}.recalled`),
    systemNotice: assertNullableString(
      obj.systemNotice,
      `${path}.systemNotice`,
    ),
    lockedAt: assertIsoTimestamp(obj.lockedAt, `${path}.lockedAt`),
    completedAt: assertNullableIsoTimestamp(
      obj.completedAt,
      `${path}.completedAt`,
    ),
  };

  if (unit !== undefined) {
    quest.unit = unit;
  }

  return quest;
}

function validateActiveTimer(value: unknown, path: string): ActiveTimer {
  const obj = assertRecord(value, path);

  return {
    questId: assertNonEmptyString(obj.questId, `${path}.questId`),
    habitId: assertNonEmptyString(obj.habitId, `${path}.habitId`),
    dayKey: assertDayKey(obj.dayKey, `${path}.dayKey`),
    startedAt: assertIsoTimestamp(obj.startedAt, `${path}.startedAt`),
  };
}

/**
 * Strictly validates an unknown value against the LifeLevel BackupPayload schema
 * and returns a clean, normalized copy safe to persist.
 */
export function validateBackupPayload(payload: unknown): BackupPayload {
  const root = assertRecord(payload, "backup");

  if (root.app !== "LifeLevel") {
    fail(
      `Unsupported backup app "${String(root.app)}". Expected "LifeLevel".`,
      "backup.app",
    );
  }

  if (typeof root.schemaVersion !== "number" || !Number.isInteger(root.schemaVersion)) {
    fail(
      `Invalid schemaVersion. Expected integer ${BACKUP_SCHEMA_VERSION}.`,
      "backup.schemaVersion",
    );
  }

  if (root.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    fail(
      `Unsupported backup schemaVersion ${root.schemaVersion}. Expected ${BACKUP_SCHEMA_VERSION}.`,
      "backup.schemaVersion",
    );
  }

  const exportedAt = assertIsoTimestamp(root.exportedAt, "backup.exportedAt");

  const profile =
    root.profile === null
      ? null
      : validateProfile(root.profile, "backup.profile");

  if (!Array.isArray(root.habits)) {
    fail("must be an array.", "backup.habits");
  }
  const habitIds = new Set<string>();
  const habits: Habit[] = root.habits.map((item, index) => {
    const habit = validateHabit(item, `backup.habits[${index}]`);
    if (habitIds.has(habit.id)) {
      fail(`duplicate habit id "${habit.id}".`, `backup.habits[${index}].id`);
    }
    habitIds.add(habit.id);
    return habit;
  });

  if (!Array.isArray(root.quests)) {
    fail("must be an array.", "backup.quests");
  }
  const questIds = new Set<string>();
  const quests: LockedQuest[] = root.quests.map((item, index) => {
    const quest = validateQuest(item, `backup.quests[${index}]`);
    if (questIds.has(quest.id)) {
      fail(`duplicate quest id "${quest.id}".`, `backup.quests[${index}].id`);
    }
    questIds.add(quest.id);
    return quest;
  });

  let activeTimers: ActiveTimer[] = [];
  if (root.activeTimers !== undefined) {
    if (!Array.isArray(root.activeTimers)) {
      fail("must be an array when provided.", "backup.activeTimers");
    }
    const timerQuestIds = new Set<string>();
    activeTimers = root.activeTimers.map((item, index) => {
      const timer = validateActiveTimer(item, `backup.activeTimers[${index}]`);
      if (timerQuestIds.has(timer.questId)) {
        fail(
          `duplicate active timer for questId "${timer.questId}".`,
          `backup.activeTimers[${index}].questId`,
        );
      }
      timerQuestIds.add(timer.questId);
      return timer;
    });
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: "LifeLevel",
    exportedAt,
    profile,
    habits,
    quests,
    activeTimers,
  };
}

/**
 * Validates and serializes a BackupPayload into a JSON string.
 */
export function serializeBackup(
  payload: BackupPayload,
  pretty: boolean = true,
): string {
  const validated = validateBackupPayload(payload);
  return JSON.stringify(validated, null, pretty ? 2 : undefined);
}

/**
 * Parses a raw JSON string and strictly validates it as a LifeLevel BackupPayload.
 */
export function parseBackupJson(rawJson: string): BackupPayload {
  if (typeof rawJson !== "string" || rawJson.trim().length === 0) {
    throw new BackupValidationError("Backup JSON is empty.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new BackupValidationError(`Invalid backup JSON: ${detail}`);
  }

  return validateBackupPayload(parsed);
}

/**
 * Creates a deterministic download filename for an exported JSON backup.
 */
export function createBackupFilename(now: Date = new Date()): string {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Cannot create backup filename from an invalid Date.");
  }
  const yyyy = String(now.getFullYear());
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `lifelevel-backup-${yyyy}-${mm}-${dd}.json`;
}
