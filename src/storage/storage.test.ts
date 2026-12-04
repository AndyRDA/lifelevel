import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import type { ActiveTimer, Habit, LockedQuest, Profile } from "../game/types";
import { BACKUP_SCHEMA_VERSION, BackupValidationError, serializeBackup } from "./backup";
import { createStorage, type LifeLevelStore } from "./store";

let dbCounter = 0;
const openStores: LifeLevelStore[] = [];

function createTestStore(label: string) {
  dbCounter += 1;
  const dbName = `lifelevel-test-${label}-${dbCounter}`;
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
    streak: { current: 5, best: 9, consecutiveMisses: 0, stepDownLevel: 0, lastEvaluatedDayKey: "2026-12-03" },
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

const EMPTY = { profile: null, habits: [], quests: [], timers: [] };

describe("load and commit", () => {
  it("loads an empty state from a fresh database and persists commits across reopen", async () => {
    const { dbName, store } = createTestStore("persist");
    expect(await store.load()).toEqual(EMPTY);

    const profile = makeProfile();
    const habit = makeHabit();
    await store.commit({ profile, habits: [habit] });
    await store.commit({ profile: { ...profile, lifetimeExp: 500 } });

    store.close();
    const reopened = createStorage(dbName);
    openStores.push(reopened);
    expect(await reopened.load()).toEqual({
      ...EMPTY,
      profile: { ...profile, lifetimeExp: 500 },
      habits: [habit],
    });
  });

  it("returns records in a stable order regardless of write order", async () => {
    const { store } = createTestStore("order");
    const older = makeHabit({ id: "h-old", createdAt: "2026-10-01T08:00:00.000Z" });
    const newer = makeHabit({ id: "h-new", createdAt: "2026-11-01T08:00:00.000Z" });
    const q1 = makeQuest({ id: "2026-12-01:h", dayKey: "2026-12-01" });
    const q2a = makeQuest({ id: "2026-12-02:b", dayKey: "2026-12-02", lockedAt: "2026-12-02T05:00:00.000Z" });
    const q2b = makeQuest({ id: "2026-12-02:a", dayKey: "2026-12-02", lockedAt: "2026-12-02T05:00:05.000Z" });
    const t1 = makeTimer({ questId: "t1", startedAt: "2026-12-03T09:00:00.000Z" });
    const t2 = makeTimer({ questId: "t2", startedAt: "2026-12-03T10:00:00.000Z" });

    await store.commit({ habits: [newer, older], quests: [q2b, q1, q2a], timers: [t2, t1] });

    const state = await store.load();
    expect(state.habits).toEqual([older, newer]);
    expect(state.quests).toEqual([q1, q2a, q2b]);
    expect(state.timers).toEqual([t1, t2]);
  });

  it("writes profile, habits, quests and timer deletions together", async () => {
    const { store } = createTestStore("commit");
    const timer = makeTimer({ questId: "2026-12-03:habit-squats", habitId: "habit-squats" });
    await store.commit({ timers: [timer] });

    const profile = makeProfile({ lifetimeExp: 440 });
    const habit = makeHabit();
    const quest = makeQuest();
    await store.commit({ profile, habits: [habit], quests: [quest], deleteTimerIds: [timer.questId] });

    expect(await store.load()).toEqual({ profile, habits: [habit], quests: [quest], timers: [] });
  });

  it("rolls back every store when one write in the commit fails", async () => {
    const { store } = createTestStore("commit-rollback");
    const before = makeProfile({ lifetimeExp: 100 });
    const timer = makeTimer();
    await store.commit({ profile: before, timers: [timer] });

    const questWithoutKey = { ...makeQuest(), id: undefined } as unknown as LockedQuest;
    await expect(
      store.commit({
        profile: makeProfile({ lifetimeExp: 120 }),
        habits: [makeHabit()],
        quests: [questWithoutKey],
        deleteTimerIds: [timer.questId],
      }),
    ).rejects.toThrow();

    expect(await store.load()).toEqual({ ...EMPTY, profile: before, timers: [timer] });
  });

  it("keeps separately named databases isolated", async () => {
    const { store: storeA } = createTestStore("isolated-a");
    const { store: storeB } = createTestStore("isolated-b");
    await storeA.commit({ profile: makeProfile({ name: "A" }) });
    await storeB.commit({ profile: makeProfile({ name: "B" }) });

    expect((await storeA.load()).profile?.name).toBe("A");
    expect((await storeB.load()).profile?.name).toBe("B");
  });
});

describe("backup export and import", () => {
  it("round-trips every record through a serialized backup into an empty database", async () => {
    const { store: source } = createTestStore("export");
    const profile = makeProfile({ lifetimeExp: 1245, lastRecallWeekKey: "2026-W49" });
    const habits = [
      makeHabit({ id: "habit-retired", status: "retired", createdAt: "2026-10-01T08:00:00.000Z", retiredAt: "2026-11-15T09:00:00.000Z", unit: undefined }),
      makeHabit({ id: "habit-squats" }),
    ];
    const quests = [makeQuest({ id: "2026-12-02:habit-squats", dayKey: "2026-12-02", recalled: true })];
    const timers = [makeTimer()];
    await source.commit({ profile, habits, quests, timers });

    const exported = await source.exportBackup(new Date("2026-12-03T14:30:00.000Z"));
    expect(exported).toEqual({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      app: "LifeLevel",
      exportedAt: "2026-12-03T14:30:00.000Z",
      profile,
      habits,
      quests,
      activeTimers: timers,
    });

    const { store: target } = createTestStore("import");
    const restored = await target.importBackup(serializeBackup(exported));
    expect(restored).toEqual({ profile, habits, quests, timers });
    expect(await target.load()).toEqual(restored);
  });

  it("replaces all existing records, including with a null profile and no timers", async () => {
    const { store } = createTestStore("replace");
    await store.commit({
      profile: makeProfile({ name: "OldHunter" }),
      habits: [makeHabit({ id: "old-habit" })],
      quests: [makeQuest({ id: "2026-12-01:old-habit", habitId: "old-habit" })],
      timers: [makeTimer({ questId: "2026-12-01:old-habit", habitId: "old-habit" })],
    });

    const replacement = JSON.stringify({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      app: "LifeLevel",
      exportedAt: "2026-12-03T15:00:00.000Z",
      profile: null,
      habits: [],
      quests: [],
    });

    expect(await store.importBackup(replacement)).toEqual(EMPTY);
    expect(await store.load()).toEqual(EMPTY);
  });

  it("rejects invalid backups without touching existing data", async () => {
    const { store } = createTestStore("reject-invalid");
    const profile = makeProfile({ name: "Protected" });
    const habit = makeHabit({ id: "habit-protected" });
    const quest = makeQuest({ id: "2026-12-03:habit-protected", habitId: "habit-protected" });
    const timer = makeTimer({ questId: quest.id, habitId: habit.id });
    await store.commit({ profile, habits: [habit], quests: [quest], timers: [timer] });
    const before = await store.load();
    const valid = await store.exportBackup(new Date("2026-12-03T10:00:00.000Z"));

    const invalid: Array<[label: string, json: string, pattern: RegExp]> = [
      ["invalid JSON", "{not valid json", /Invalid backup JSON/],
      ["empty file", "   ", /Invalid backup JSON/],
      ["null payload", "null", /JSON object/],
      ["wrong app", JSON.stringify({ ...valid, app: "Other" }), /unsupported app/],
      ["profile id", JSON.stringify({ ...valid, profile: { ...profile, id: "x" } }), /backup\.profile\.id/],
      ["negative EXP", JSON.stringify({ ...valid, profile: { ...profile, lifetimeExp: -10 } }), /lifetimeExp/],
      ["zero target", JSON.stringify({ ...valid, habits: [{ ...habit, target: 0 }] }), /habits\[0\]\.target/],
      ["duplicate habit", JSON.stringify({ ...valid, habits: [habit, habit] }), /habits\[1\]: duplicate id/],
      ["impossible day", JSON.stringify({ ...valid, quests: [{ ...quest, dayKey: "2026-02-30" }] }), /quests\[0\]\.dayKey/],
      ["quest status", JSON.stringify({ ...valid, quests: [{ ...quest, status: "done" }] }), /quests\[0\]\.status/],
      ["timer start", JSON.stringify({ ...valid, activeTimers: [{ ...timer, startedAt: "yesterday" }] }), /activeTimers\[0\]\.startedAt/],
    ];

    for (const [label, json, pattern] of invalid) {
      const attempt = store.importBackup(json);
      await expect(attempt, label).rejects.toThrow(BackupValidationError);
      await expect(attempt, label).rejects.toThrow(pattern);
    }
    expect(await store.load()).toEqual(before);
  });
});
