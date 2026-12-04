import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  BACKUP_SCHEMA_VERSION,
  type BackupPayload,
  type Habit,
  type LockedQuest,
  type Profile,
} from "../game/types";
import type { ActiveTimer } from "../proof/types";
import {
  BackupValidationError,
  createStorage,
  parseBackupJson,
  serializeBackup,
  type LifeLevelStore,
} from "./index";

let dbCounter = 0;
const openStores: LifeLevelStore[] = [];

function createTestStore(label: string): {
  dbName: string;
  store: LifeLevelStore;
} {
  dbCounter += 1;
  const dbName = `lifelevel-test-${label}-${Date.now()}-${dbCounter}`;
  const store = createStorage(dbName);
  openStores.push(store);
  return { dbName, store };
}

afterEach(() => {
  while (openStores.length > 0) {
    openStores.pop()?.close();
  }
});

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    id: "hunter",
    name: "Kael",
    awakenedAt: "2026-11-01T08:00:00.000Z",
    lifetimeExp: 420,
    lastRecallWeekKey: "2026-W48",
    lastActiveDayKey: "2026-12-03",
    ...overrides,
  };
}

function makeHabit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: "habit-squats",
    name: "Squats",
    measure: "count",
    target: 30,
    unit: "reps",
    weight: "hard",
    physical: true,
    proofSource: "honor",
    status: "active",
    createdAt: "2026-11-01T08:05:00.000Z",
    retiredAt: null,
    streak: {
      current: 5,
      best: 9,
      health: "intact",
      consecutiveMisses: 0,
      stepDownLevel: 0,
      lastEvaluatedDayKey: "2026-12-03",
      lastClearedDayKey: "2026-12-02",
      lastPenaltyNotice: null,
    },
    ...overrides,
  };
}

function makeQuest(overrides: Partial<LockedQuest> = {}): LockedQuest {
  return {
    id: "2026-12-03:habit-squats",
    dayKey: "2026-12-03",
    habitId: "habit-squats",
    habitName: "Squats",
    measure: "count",
    unit: "reps",
    weight: "hard",
    physical: true,
    kind: "standard",
    baseTarget: 30,
    target: 30,
    status: "cleared",
    reportedAmount: 30,
    expAwarded: 20,
    proofSource: "honor",
    recalled: false,
    systemNotice: null,
    lockedAt: "2026-12-03T06:00:00.000Z",
    completedAt: "2026-12-03T07:15:00.000Z",
    ...overrides,
  };
}

function makeTimer(overrides: Partial<ActiveTimer> = {}): ActiveTimer {
  return {
    questId: "2026-12-03:habit-focus",
    habitId: "habit-focus",
    dayKey: "2026-12-03",
    startedAt: "2026-12-03T09:00:00.000Z",
    ...overrides,
  };
}

describe("LifeLevelStore IndexedDB persistence", () => {
  describe("Profile CRUD", () => {
    it("returns null on a fresh database and persists/updates the hunter profile", async () => {
      const { dbName, store } = createTestStore("profile");

      expect(await store.getProfile()).toBeNull();

      const initial = makeProfile({ lifetimeExp: 0, lastRecallWeekKey: null });
      await store.saveProfile(initial);
      expect(await store.getProfile()).toEqual(initial);

      const updated = makeProfile({ lifetimeExp: 135, lastRecallWeekKey: "2026-W49" });
      await store.saveProfile(updated);
      expect(await store.getProfile()).toEqual(updated);

      // Reopen the same DB name to verify persistence across reloads
      store.close();
      const reopened = createStorage(dbName);
      openStores.push(reopened);
      expect(await reopened.getProfile()).toEqual(updated);
    });
  });

  describe("Habits CRUD", () => {
    it("saves single and batch habits, queries active habits, and retrieves by id", async () => {
      const { store } = createTestStore("habits");

      expect(await store.getHabits()).toEqual([]);
      expect(await store.getActiveHabits()).toEqual([]);
      expect(await store.getHabitById("missing")).toBeNull();

      const habitA = makeHabit({
        id: "habit-1",
        name: "Morning Mobility",
        measure: "checkin",
        target: 1,
        unit: undefined,
        weight: "standard",
        createdAt: "2026-11-01T08:00:00.000Z",
      });
      // Ensure optional unit omitted cleanly
      delete habitA.unit;

      const habitB = makeHabit({
        id: "habit-2",
        name: "Deep Work",
        measure: "duration",
        target: 45,
        unit: "min",
        weight: "brutal",
        physical: false,
        proofSource: "timer",
        createdAt: "2026-11-02T08:00:00.000Z",
      });

      const habitRetired = makeHabit({
        id: "habit-3",
        name: "Old Habit",
        status: "retired",
        createdAt: "2026-10-15T08:00:00.000Z",
        retiredAt: "2026-11-10T10:00:00.000Z",
      });

      await store.saveHabit(habitB);
      expect(await store.getHabitById("habit-2")).toEqual(habitB);

      await store.saveHabits([habitA, habitRetired]);
      await store.saveHabits([]); // no-op should succeed

      // Sorted deterministically by createdAt ascending
      expect(await store.getHabits()).toEqual([habitRetired, habitA, habitB]);
      expect(await store.getActiveHabits()).toEqual([habitA, habitB]);

      // Updating an existing habit persists changes
      const retiredB: Habit = {
        ...habitB,
        status: "retired",
        retiredAt: "2026-12-03T12:00:00.000Z",
      };
      await store.saveHabit(retiredB);
      expect(await store.getActiveHabits()).toEqual([habitA]);
      expect(await store.getHabitById("habit-2")).toEqual(retiredB);
    });
  });

  describe("Quests CRUD and indexed queries", () => {
    it("supports single/batch saves, by-id lookup, by-day lookup, and by-habit history", async () => {
      const { store } = createTestStore("quests");

      expect(await store.getAllQuests()).toEqual([]);
      expect(await store.getQuestById("missing")).toBeNull();
      expect(await store.getQuestsForDay("2026-12-03")).toEqual([]);
      expect(await store.getQuestsForHabit("habit-squats")).toEqual([]);

      const q1 = makeQuest({
        id: "2026-12-01:habit-squats",
        dayKey: "2026-12-01",
        habitId: "habit-squats",
        status: "missed",
        reportedAmount: 0,
        expAwarded: 0,
        proofSource: null,
        lockedAt: "2026-12-01T05:00:00.000Z",
        completedAt: null,
      });

      const q2 = makeQuest({
        id: "2026-12-02:habit-squats",
        dayKey: "2026-12-02",
        habitId: "habit-squats",
        kind: "recovery",
        baseTarget: 30,
        target: 18,
        status: "cleared",
        reportedAmount: 18,
        expAwarded: 20,
        proofSource: "honor",
        systemNotice: "Recovery quest issued at 60% target.",
        lockedAt: "2026-12-02T05:00:00.000Z",
        completedAt: "2026-12-02T18:00:00.000Z",
      });

      const q3 = makeQuest({
        id: "2026-12-02:habit-focus",
        dayKey: "2026-12-02",
        habitId: "habit-focus",
        habitName: "Deep Work",
        measure: "duration",
        unit: "min",
        weight: "brutal",
        physical: false,
        baseTarget: 45,
        target: 45,
        status: "partial",
        reportedAmount: 25,
        expAwarded: 17,
        proofSource: "timer",
        lockedAt: "2026-12-02T05:00:05.000Z",
        completedAt: "2026-12-02T11:30:00.000Z",
      });

      const q4 = makeQuest({
        id: "2026-12-03:habit-focus",
        dayKey: "2026-12-03",
        habitId: "habit-focus",
        habitName: "Deep Work",
        measure: "duration",
        unit: "min",
        weight: "brutal",
        physical: false,
        baseTarget: 45,
        target: 45,
        status: "open",
        reportedAmount: 0,
        expAwarded: 0,
        proofSource: null,
        lockedAt: "2026-12-03T05:00:00.000Z",
        completedAt: null,
      });

      await store.saveQuest(q1);
      await store.saveQuests([q4, q2, q3]);
      await store.saveQuests([]); // no-op should succeed

      expect(await store.getQuestById(q2.id)).toEqual(q2);
      expect(await store.getQuestsForDay("2026-12-02")).toEqual([q2, q3]);
      expect(await store.getQuestsForDay("2026-12-03")).toEqual([q4]);
      expect(await store.getQuestsForHabit("habit-squats")).toEqual([q1, q2]);
      expect(await store.getQuestsForHabit("habit-focus")).toEqual([q3, q4]);
      expect(await store.getAllQuests()).toEqual([q1, q2, q3, q4]);
    });
  });

  describe("Active Timers CRUD", () => {
    it("saves, reads, overwrites, lists, and deletes active timers", async () => {
      const { store } = createTestStore("timers");

      expect(await store.getActiveTimer("q1")).toBeNull();
      expect(await store.getAllActiveTimers()).toEqual([]);

      const timer1 = makeTimer({
        questId: "2026-12-03:habit-focus",
        startedAt: "2026-12-03T09:00:00.000Z",
      });
      const timer2 = makeTimer({
        questId: "2026-12-03:habit-read",
        habitId: "habit-read",
        startedAt: "2026-12-03T10:30:00.000Z",
      });

      await store.saveActiveTimer(timer2);
      await store.saveActiveTimer(timer1);

      expect(await store.getActiveTimer(timer1.questId)).toEqual(timer1);
      expect(await store.getAllActiveTimers()).toEqual([timer1, timer2]);

      const restartedTimer1 = makeTimer({
        questId: timer1.questId,
        startedAt: "2026-12-03T11:00:00.000Z",
      });
      await store.saveActiveTimer(restartedTimer1);
      expect(await store.getActiveTimer(timer1.questId)).toEqual(
        restartedTimer1,
      );

      await store.deleteActiveTimer(timer1.questId);
      expect(await store.getActiveTimer(timer1.questId)).toBeNull();
      expect(await store.getAllActiveTimers()).toEqual([timer2]);

      // Deleting a non-existent timer is safe
      await store.deleteActiveTimer("nonexistent");
      expect(await store.getAllActiveTimers()).toEqual([timer2]);
    });
  });

  describe("Backup export -> clearAll -> import round-trip", () => {
    it("preserves exact profile, EXP, habits, locked quests, and active timers across wipe and restore", async () => {
      const { store } = createTestStore("roundtrip");

      const profile = makeProfile({
        name: "Sung-Original",
        lifetimeExp: 1245,
        lastRecallWeekKey: "2026-W49",
        lastActiveDayKey: "2026-12-03",
      });
      const habit1 = makeHabit({
        id: "habit-squats",
        createdAt: "2026-11-01T08:05:00.000Z",
      });
      const habit2 = makeHabit({
        id: "habit-focus",
        name: "Deep Work",
        measure: "duration",
        target: 45,
        unit: "min",
        weight: "brutal",
        physical: false,
        proofSource: "timer",
        createdAt: "2026-11-02T08:05:00.000Z",
        streak: {
          current: 3,
          best: 12,
          health: "fractured",
          consecutiveMisses: 1,
          stepDownLevel: 0,
          lastEvaluatedDayKey: "2026-12-03",
          lastClearedDayKey: "2026-12-01",
          lastPenaltyNotice: null,
        },
      });
      const habit3 = makeHabit({
        id: "habit-retired",
        name: "Cold Shower",
        measure: "checkin",
        target: 1,
        weight: "standard",
        physical: true,
        status: "retired",
        createdAt: "2026-10-01T08:00:00.000Z",
        retiredAt: "2026-11-15T09:00:00.000Z",
        streak: {
          current: 0,
          best: 14,
          health: "broken",
          consecutiveMisses: 2,
          stepDownLevel: 1,
          lastEvaluatedDayKey: "2026-11-15",
          lastClearedDayKey: "2026-11-12",
          lastPenaltyNotice: "Streak broken. Target stepped down.",
        },
      });
      delete habit3.unit;

      const quest1 = makeQuest({
        id: "2026-12-02:habit-squats",
        dayKey: "2026-12-02",
        habitId: "habit-squats",
        recalled: true,
        proofSource: "honor",
        lockedAt: "2026-12-02T05:00:00.000Z",
        completedAt: "2026-12-03T06:10:00.000Z",
      });
      const quest2 = makeQuest({
        id: "2026-12-03:habit-focus",
        dayKey: "2026-12-03",
        habitId: "habit-focus",
        habitName: "Deep Work",
        measure: "duration",
        unit: "min",
        weight: "brutal",
        physical: false,
        kind: "recovery",
        baseTarget: 45,
        target: 27,
        status: "open",
        reportedAmount: 0,
        expAwarded: 0,
        proofSource: null,
        systemNotice: "Recovery quest: 27 min to mend fracture.",
        lockedAt: "2026-12-03T05:00:00.000Z",
        completedAt: null,
      });
      const timer = makeTimer({
        questId: quest2.id,
        habitId: habit2.id,
        dayKey: "2026-12-03",
        startedAt: "2026-12-03T09:15:00.000Z",
      });

      await store.saveProfile(profile);
      await store.saveHabits([habit1, habit2, habit3]);
      await store.saveQuests([quest1, quest2]);
      await store.saveActiveTimer(timer);

      const exportTime = new Date("2026-12-03T14:30:00.000Z");
      const exported = await store.exportBackup(exportTime);

      expect(exported).toEqual({
        schemaVersion: BACKUP_SCHEMA_VERSION,
        app: "LifeLevel",
        exportedAt: "2026-12-03T14:30:00.000Z",
        profile,
        habits: [habit3, habit1, habit2],
        quests: [quest1, quest2],
        activeTimers: [timer],
      });

      // Serialize to JSON string like a downloaded backup file
      const jsonText = serializeBackup(exported);
      expect(parseBackupJson(jsonText)).toEqual(exported);

      // Wipe all data on device
      await store.clearAll();
      expect(await store.getProfile()).toBeNull();
      expect(await store.getHabits()).toEqual([]);
      expect(await store.getAllQuests()).toEqual([]);
      expect(await store.getAllActiveTimers()).toEqual([]);

      // Restore from serialized JSON string
      const restored = await store.importBackup(jsonText);
      expect(restored).toEqual(exported);

      // Verify every store and index matches exact pre-wipe state
      expect(await store.getProfile()).toEqual(profile);
      expect(await store.getHabits()).toEqual([habit3, habit1, habit2]);
      expect(await store.getActiveHabits()).toEqual([habit1, habit2]);
      expect(await store.getAllQuests()).toEqual([quest1, quest2]);
      expect(await store.getQuestsForDay("2026-12-03")).toEqual([quest2]);
      expect(await store.getQuestsForHabit("habit-squats")).toEqual([quest1]);
      expect(await store.getAllActiveTimers()).toEqual([timer]);
      expect(await store.getActiveTimer(quest2.id)).toEqual(timer);
    });

    it("atomically replaces pre-existing records when importing a different backup (including null profile and omitted activeTimers)", async () => {
      const { store } = createTestStore("replace");

      await store.saveProfile(makeProfile({ name: "OldHunter", lifetimeExp: 900 }));
      await store.saveHabit(makeHabit({ id: "old-habit" }));
      await store.saveQuest(makeQuest({ id: "2026-12-01:old-habit", habitId: "old-habit" }));
      await store.saveActiveTimer(makeTimer({ questId: "2026-12-01:old-habit", habitId: "old-habit" }));

      const replacement: BackupPayload = {
        schemaVersion: BACKUP_SCHEMA_VERSION,
        app: "LifeLevel",
        exportedAt: "2026-12-03T15:00:00.000Z",
        profile: null,
        habits: [],
        quests: [],
      };

      const imported = await store.importBackup(replacement);
      expect(imported.activeTimers).toEqual([]);
      expect(await store.getProfile()).toBeNull();
      expect(await store.getHabits()).toEqual([]);
      expect(await store.getAllQuests()).toEqual([]);
      expect(await store.getAllActiveTimers()).toEqual([]);
    });
  });

  describe("Invalid backup rejection without data corruption", () => {
    it("rejects invalid JSON, wrong app, unsupported schemaVersion, and malformed records while leaving existing data intact", async () => {
      const { store } = createTestStore("reject-invalid");

      const existingProfile = makeProfile({ name: "Protected", lifetimeExp: 550 });
      const existingHabit = makeHabit({ id: "habit-protected" });
      const existingQuest = makeQuest({
        id: "2026-12-03:habit-protected",
        habitId: "habit-protected",
      });
      const existingTimer = makeTimer({
        questId: existingQuest.id,
        habitId: existingHabit.id,
      });

      await store.saveProfile(existingProfile);
      await store.saveHabit(existingHabit);
      await store.saveQuest(existingQuest);
      await store.saveActiveTimer(existingTimer);

      const validBase = await store.exportBackup(
        new Date("2026-12-03T10:00:00.000Z"),
      );

      const invalidPayloads: Array<{ label: string; input: unknown; pattern: RegExp }> = [
        { label: "invalid JSON syntax", input: "{not valid json", pattern: /Invalid backup JSON/i },
        { label: "empty JSON string", input: "   ", pattern: /empty/i },
        { label: "null payload", input: null, pattern: /JSON object/i },
        {
          label: "wrong app",
          input: { ...validBase, app: "NotLifeLevel" },
          pattern: /Unsupported backup app/i,
        },
        {
          label: "unsupported future schemaVersion",
          input: { ...validBase, schemaVersion: 99 },
          pattern: /Unsupported backup schemaVersion 99/i,
        },
        {
          label: "non-integer schemaVersion",
          input: { ...validBase, schemaVersion: "1" },
          pattern: /Invalid schemaVersion/i,
        },
        {
          label: "malformed profile id",
          input: {
            ...validBase,
            profile: { ...existingProfile, id: "someone-else" },
          },
          pattern: /backup\.profile\.id/i,
        },
        {
          label: "negative lifetimeExp",
          input: {
            ...validBase,
            profile: { ...existingProfile, lifetimeExp: -10 },
          },
          pattern: /backup\.profile\.lifetimeExp/i,
        },
        {
          label: "malformed habit measure",
          input: {
            ...validBase,
            habits: [{ ...existingHabit, measure: "steps" }],
          },
          pattern: /backup\.habits\[0\]\.measure/i,
        },
        {
          label: "non-positive habit target",
          input: {
            ...validBase,
            habits: [{ ...existingHabit, target: 0 }],
          },
          pattern: /backup\.habits\[0\]\.target/i,
        },
        {
          label: "duplicate habit ids",
          input: {
            ...validBase,
            habits: [existingHabit, existingHabit],
          },
          pattern: /duplicate habit id/i,
        },
        {
          label: "invalid calendar dayKey in quest",
          input: {
            ...validBase,
            quests: [{ ...existingQuest, dayKey: "2026-02-30" }],
          },
          pattern: /not a valid calendar date/i,
        },
        {
          label: "malformed quest status",
          input: {
            ...validBase,
            quests: [{ ...existingQuest, status: "done" }],
          },
          pattern: /backup\.quests\[0\]\.status/i,
        },
        {
          label: "malformed active timer startedAt",
          input: {
            ...validBase,
            activeTimers: [{ ...existingTimer, startedAt: "yesterday" }],
          },
          pattern: /backup\.activeTimers\[0\]\.startedAt/i,
        },
      ];

      for (const testCase of invalidPayloads) {
        await expect(
          store.importBackup(testCase.input),
          `Expected "${testCase.label}" to reject`,
        ).rejects.toThrow(BackupValidationError);

        await expect(
          store.importBackup(testCase.input),
          `Expected "${testCase.label}" error message to match ${testCase.pattern}`,
        ).rejects.toThrow(testCase.pattern);
      }

      // Verify existing data was never modified or cleared
      expect(await store.getProfile()).toEqual(existingProfile);
      expect(await store.getHabits()).toEqual([existingHabit]);
      expect(await store.getAllQuests()).toEqual([existingQuest]);
      expect(await store.getAllActiveTimers()).toEqual([existingTimer]);
    });
  });

  describe("Atomic commit", () => {
    it("writes profile, habits, quests and timer deletions together", async () => {
      const { store } = createTestStore("commit");
      const timer = makeTimer({ questId: "2026-12-03:habit-squats", habitId: "habit-squats" });
      await store.saveActiveTimer(timer);

      const profile = makeProfile({ lifetimeExp: 440 });
      const habit = makeHabit();
      const quest = makeQuest();
      await store.commit({
        profile,
        habits: [habit],
        quests: [quest],
        deleteTimerIds: [timer.questId],
      });

      expect(await store.getProfile()).toEqual(profile);
      expect(await store.getHabits()).toEqual([habit]);
      expect(await store.getAllQuests()).toEqual([quest]);
      expect(await store.getAllActiveTimers()).toEqual([]);
    });

    it("rolls back every store when one write in the commit fails", async () => {
      const { store } = createTestStore("commit-rollback");
      const before = makeProfile({ lifetimeExp: 100 });
      const timer = makeTimer();
      await store.saveProfile(before);
      await store.saveActiveTimer(timer);

      const questWithoutKey = { ...makeQuest(), id: undefined } as unknown as LockedQuest;
      await expect(
        store.commit({
          profile: makeProfile({ lifetimeExp: 120 }),
          habits: [makeHabit()],
          quests: [questWithoutKey],
          deleteTimerIds: [timer.questId],
        }),
      ).rejects.toThrow();

      expect(await store.getProfile()).toEqual(before);
      expect(await store.getHabits()).toEqual([]);
      expect(await store.getAllQuests()).toEqual([]);
      expect(await store.getAllActiveTimers()).toEqual([timer]);
    });
  });

  describe("Isolated storage instances", () => {
    it("isolates data across multiple createStorage(uniqueDbName) instances", async () => {
      const { store: storeA } = createTestStore("isolated-a");
      const { store: storeB } = createTestStore("isolated-b");

      const profileA = makeProfile({ name: "HunterA", lifetimeExp: 100 });
      const profileB = makeProfile({ name: "HunterB", lifetimeExp: 3500 });
      const habitA = makeHabit({ id: "habit-a", name: "Pushups" });
      const habitB = makeHabit({ id: "habit-b", name: "Reading" });
      const questA = makeQuest({ id: "2026-12-03:habit-a", habitId: "habit-a" });
      const questB = makeQuest({ id: "2026-12-03:habit-b", habitId: "habit-b" });

      await storeA.saveProfile(profileA);
      await storeA.saveHabit(habitA);
      await storeA.saveQuest(questA);

      await storeB.saveProfile(profileB);
      await storeB.saveHabit(habitB);
      await storeB.saveQuest(questB);

      expect(await storeA.getProfile()).toEqual(profileA);
      expect(await storeB.getProfile()).toEqual(profileB);
      expect(await storeA.getHabits()).toEqual([habitA]);
      expect(await storeB.getHabits()).toEqual([habitB]);
      expect(await storeA.getAllQuests()).toEqual([questA]);
      expect(await storeB.getAllQuests()).toEqual([questB]);

      // Clearing storeA must not affect storeB
      await storeA.clearAll();
      expect(await storeA.getProfile()).toBeNull();
      expect(await storeA.getHabits()).toEqual([]);

      expect(await storeB.getProfile()).toEqual(profileB);
      expect(await storeB.getHabits()).toEqual([habitB]);
      expect(await storeB.getAllQuests()).toEqual([questB]);
    });
  });
});
