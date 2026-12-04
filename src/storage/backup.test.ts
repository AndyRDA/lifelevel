import { describe, expect, it } from "vitest";
import {
  BACKUP_SCHEMA_VERSION,
  BackupValidationError,
  createBackupFilename,
  parseBackupJson,
  serializeBackup,
  validateBackupPayload,
  type BackupPayload,
} from "./backup";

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
          consecutiveMisses: 0,
          stepDownLevel: 0,
          lastEvaluatedDayKey: "2026-12-03",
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

describe("backup validation and serialization", () => {
  it("round-trips a canonical payload through JSON", () => {
    const payload = createValidPayload();
    expect(parseBackupJson(serializeBackup(payload))).toEqual(payload);
  });

  it("imports a backup written by the earlier app version, dropping its derived fields", () => {
    const oldShape = {
      schemaVersion: 1,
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
          ...createValidPayload().habits[0],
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
      quests: [{ ...createValidPayload().quests[0], systemNotice: "Step-down active." }],
    };

    expect(parseBackupJson(JSON.stringify(oldShape))).toEqual({
      ...createValidPayload(),
      activeTimers: [],
    });
  });

  it("strips unknown fields and returns fresh objects", () => {
    const raw = {
      ...createValidPayload(),
      extraRootProp: "stripped",
      profile: { ...createValidPayload().profile!, secretField: 123 },
    };

    const validated = validateBackupPayload(raw);
    expect("extraRootProp" in validated).toBe(false);
    expect(validated.profile && "secretField" in validated.profile).toBe(false);
    expect(validated.profile).not.toBe(raw.profile);
  });

  it("validates leap-year DayKeys and ISO WeekKeys", () => {
    const validLeap = createValidPayload();
    validLeap.quests[0]!.dayKey = "2024-02-29";
    validLeap.profile!.lastRecallWeekKey = "2026-W53";
    expect(validateBackupPayload(validLeap).quests[0]?.dayKey).toBe("2024-02-29");

    const invalidLeap = createValidPayload();
    invalidLeap.quests[0]!.dayKey = "2026-02-29";
    expect(() => validateBackupPayload(invalidLeap)).toThrow(/backup\.quests\[0\]\.dayKey/);

    for (const week of ["2026-W00", "2026-W54"]) {
      const invalidWeek = createValidPayload();
      invalidWeek.profile!.lastRecallWeekKey = week;
      expect(() => validateBackupPayload(invalidWeek)).toThrow(BackupValidationError);
    }
  });

  it("rejects duplicate quest ids and duplicate timer questIds", () => {
    const dupQuests = createValidPayload();
    dupQuests.quests.push({ ...dupQuests.quests[0]! });
    expect(() => validateBackupPayload(dupQuests)).toThrow(/backup\.quests\[1\]: duplicate id/);

    const dupTimers = createValidPayload();
    dupTimers.activeTimers.push({ ...dupTimers.activeTimers[0]! });
    expect(() => validateBackupPayload(dupTimers)).toThrow(/backup\.activeTimers\[1\]: duplicate id/);
  });

  it("rejects invalid enum values, fractional counts, and non-finite numbers", () => {
    const badMeasure = createValidPayload() as unknown as { habits: { measure: string }[] };
    badMeasure.habits[0]!.measure = "distance";
    expect(() => validateBackupPayload(badMeasure)).toThrow(/backup\.habits\[0\]\.measure/);

    const badStreak = createValidPayload();
    badStreak.habits[0]!.streak.current = 1.5;
    expect(() => validateBackupPayload(badStreak)).toThrow(/backup\.habits\[0\]\.streak\.current/);

    const badExp = createValidPayload();
    badExp.profile!.lifetimeExp = Number.POSITIVE_INFINITY;
    expect(() => validateBackupPayload(badExp)).toThrow(/backup\.profile\.lifetimeExp/);
  });

  it("rejects malformed JSON, other apps, and other schema versions", () => {
    expect(() => parseBackupJson("{not json")).toThrow(/Invalid backup JSON/);
    expect(() => validateBackupPayload({ ...createValidPayload(), app: "Other" })).toThrow(/unsupported app/);
    expect(() => validateBackupPayload({ ...createValidPayload(), schemaVersion: 99 })).toThrow(
      /unsupported schemaVersion 99/,
    );
    expect(() => validateBackupPayload({ ...createValidPayload(), schemaVersion: "1" })).toThrow(
      /unsupported schemaVersion "1"/,
    );
  });

  it("names backup files by local date", () => {
    expect(createBackupFilename(new Date(2026, 11, 3))).toBe("lifelevel-backup-2026-12-03.json");
    expect(createBackupFilename(new Date(2026, 0, 9))).toBe("lifelevel-backup-2026-01-09.json");
  });
});
