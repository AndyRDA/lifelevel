import { describe, expect, it } from "vitest";
import { BACKUP_SCHEMA_VERSION, type BackupPayload } from "../game/types";
import {
  BackupValidationError,
  createBackupFilename,
  parseBackupJson,
  serializeBackup,
  validateBackupPayload,
} from "./index";

function createValidPayload(): BackupPayload {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: "LifeLevel",
    exportedAt: "2026-12-03T18:00:00.000Z",
    profile: {
      id: "hunter",
      name: "Vex",
      awakenedAt: "2026-01-10T07:00:00.000Z",
      lifetimeExp: 9000,
      lastRecallWeekKey: "2026-W49",
      lastActiveDayKey: "2026-12-03",
    },
    habits: [
      {
        id: "h1",
        name: "Pull-ups",
        measure: "count",
        target: 20,
        unit: "reps",
        weight: "brutal",
        physical: true,
        proofSource: "camera",
        status: "active",
        createdAt: "2026-01-10T07:05:00.000Z",
        retiredAt: null,
        streak: {
          current: 40,
          best: 40,
          health: "intact",
          consecutiveMisses: 0,
          stepDownLevel: 0,
          lastEvaluatedDayKey: "2026-12-03",
          lastClearedDayKey: "2026-12-03",
          lastPenaltyNotice: null,
        },
      },
    ],
    quests: [
      {
        id: "2026-12-03:h1",
        dayKey: "2026-12-03",
        habitId: "h1",
        habitName: "Pull-ups",
        measure: "count",
        unit: "reps",
        weight: "brutal",
        physical: true,
        kind: "step_down",
        baseTarget: 20,
        target: 16,
        status: "cleared",
        reportedAmount: 16,
        expAwarded: 30,
        proofSource: "health",
        recalled: false,
        systemNotice: "Step-down active.",
        lockedAt: "2026-12-03T04:05:00.000Z",
        completedAt: "2026-12-03T07:30:00.000Z",
      },
    ],
    activeTimers: [
      {
        questId: "2026-12-03:h1",
        habitId: "h1",
        dayKey: "2026-12-03",
        startedAt: "2026-12-03T07:00:00.000Z",
      },
    ],
  };
}

describe("Backup validation and JSON serialization", () => {
  it("validates, serializes (pretty and compact), and parses canonical BackupPayloads", () => {
    const payload = createValidPayload();
    const prettyJson = serializeBackup(payload, true);
    const compactJson = serializeBackup(payload, false);

    expect(prettyJson).toContain("\n");
    expect(compactJson).not.toContain("\n");
    expect(parseBackupJson(prettyJson)).toEqual(payload);
    expect(parseBackupJson(compactJson)).toEqual(payload);
  });

  it("strips unknown extra fields and returns a fresh cloned payload", () => {
    const raw = {
      ...createValidPayload(),
      extraRootProp: "should-be-stripped",
      profile: {
        ...createValidPayload().profile!,
        secretField: 123,
      },
    };

    const validated = validateBackupPayload(raw);
    expect("extraRootProp" in validated).toBe(false);
    expect(validated.profile && "secretField" in validated.profile).toBe(false);
    expect(validated.profile).not.toBe(raw.profile);
  });

  it("validates leap-year DayKeys and ISO WeekKeys accurately", () => {
    const validLeap = createValidPayload();
    validLeap.profile!.lastActiveDayKey = "2024-02-29";
    validLeap.profile!.lastRecallWeekKey = "2026-W53";
    expect(validateBackupPayload(validLeap).profile?.lastActiveDayKey).toBe(
      "2024-02-29",
    );

    const invalidLeap = createValidPayload();
    invalidLeap.profile!.lastActiveDayKey = "2026-02-29";
    expect(() => validateBackupPayload(invalidLeap)).toThrow(
      BackupValidationError,
    );

    const invalidWeek = createValidPayload();
    invalidWeek.profile!.lastRecallWeekKey = "2026-W00";
    expect(() => validateBackupPayload(invalidWeek)).toThrow(
      BackupValidationError,
    );

    const week54 = createValidPayload();
    week54.profile!.lastRecallWeekKey = "2026-W54";
    expect(() => validateBackupPayload(week54)).toThrow(BackupValidationError);
  });

  it("rejects duplicate quest ids and duplicate active timer questIds", () => {
    const dupQuests = createValidPayload();
    dupQuests.quests.push({ ...dupQuests.quests[0]! });
    expect(() => validateBackupPayload(dupQuests)).toThrow(/duplicate quest id/i);

    const dupTimers = createValidPayload();
    dupTimers.activeTimers!.push({ ...dupTimers.activeTimers![0]! });
    expect(() => validateBackupPayload(dupTimers)).toThrow(
      /duplicate active timer/i,
    );
  });

  it("rejects invalid streak fields and NaN/Infinity numbers", () => {
    const badStreak = createValidPayload();
    badStreak.habits[0]!.streak.current = 1.5;
    expect(() => validateBackupPayload(badStreak)).toThrow(
      /backup\.habits\[0\]\.streak\.current/i,
    );

    const badExp = createValidPayload();
    badExp.profile!.lifetimeExp = Number.POSITIVE_INFINITY;
    expect(() => validateBackupPayload(badExp)).toThrow(
      /backup\.profile\.lifetimeExp/i,
    );
  });

  it("creates deterministic backup filenames and rejects invalid dates", () => {
    expect(createBackupFilename(new Date(2026, 11, 3))).toBe(
      "lifelevel-backup-2026-12-03.json",
    );
    expect(createBackupFilename(new Date(2026, 0, 9))).toBe(
      "lifelevel-backup-2026-01-09.json",
    );
    expect(() => createBackupFilename(new Date("not-a-date"))).toThrow(
      /invalid Date/i,
    );
  });
});
