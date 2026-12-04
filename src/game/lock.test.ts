import { describe, expect, it } from "vitest";
import {
  computeRecoveryTarget,
  computeStepDownTarget,
  isDaySatisfied,
  lockDay,
  makeQuestId,
} from "./lock";
import { createHabit, createProfile, retireHabit, updateHabit } from "./profile";
import { reportQuest } from "./report";
import { getStreakHealth } from "./streak";
import type { Habit, LockedQuest } from "./types";

function makeSquatsHabit(createdAt: Date, target = 20): Habit {
  return createHabit(
    { name: "Squats", measure: "count", target, unit: "reps", weight: "standard", physical: true },
    [],
    createdAt,
    "h-squats",
  );
}

/** Locks `now` and returns the habits plus the full quest list, as the app would persist them. */
function applyLock(habits: readonly Habit[], quests: readonly LockedQuest[], now: Date) {
  const result = lockDay(habits, quests, now);
  const changed = new Map([...result.missedQuests, ...result.lockedQuests].map((q) => [q.id, q]));
  const merged = quests.map((q) => changed.get(q.id) ?? q);
  const added = result.lockedQuests.filter((q) => !quests.some((existing) => existing.id === q.id));
  const allQuests = [...merged, ...added];
  return {
    ...result,
    allQuests,
    today: allQuests.filter((q) => q.dayKey === result.dayKey),
  };
}

const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 0, 0);
const honor = (amount: number) => ({ amount, source: "honor" as const });

function clearFirstDay(target = 20) {
  const profile = { ...createProfile("Hunter", at(1)), lifetimeExp: 120 };
  const lock1 = applyLock([makeSquatsHabit(at(1), target)], [], at(1));
  return reportQuest(lock1.today[0]!, honor(target), profile, lock1.habits[0]!, at(1, 10));
}

describe("target calculations", () => {
  it("computes the 60% recovery target, rounded, minimum 1", () => {
    expect(computeRecoveryTarget(20)).toBe(12);
    expect(computeRecoveryTarget(10)).toBe(6);
    expect(computeRecoveryTarget(25)).toBe(15);
    expect(computeRecoveryTarget(3)).toBe(2);
    expect(computeRecoveryTarget(1)).toBe(1);
  });

  it("drops the stepped-down target one step (20%, min 1) per level", () => {
    expect(computeStepDownTarget(20, 1)).toBe(16);
    expect(computeStepDownTarget(20, 2)).toBe(12);
    expect(computeStepDownTarget(10, 1)).toBe(8);
    expect(computeStepDownTarget(25, 1)).toBe(20);
    expect(computeStepDownTarget(2, 1)).toBe(1);
    expect(computeStepDownTarget(1, 3)).toBe(1);
  });
});

describe("target lock immutability and idempotency", () => {
  it("snapshots today's target and ignores later habit target changes until tomorrow", () => {
    const profile = createProfile("Hunter", at(1, 8));
    const lock1 = applyLock([makeSquatsHabit(at(1, 8), 20)], [], at(1, 8));
    expect(lock1.dayKey).toBe("2026-12-01");
    expect(lock1.today).toHaveLength(1);
    expect(lock1.today[0]?.target).toBe(20);
    expect(lock1.today[0]?.kind).toBe("standard");

    const loweredHabit = updateHabit(lock1.habits[0]!, { target: 5 });

    const relock = applyLock([loweredHabit], lock1.allQuests, at(1, 18));
    expect(relock.lockedQuests).toHaveLength(0);
    expect(relock.missedQuests).toHaveLength(0);
    expect(relock.habits[0]).toBe(loweredHabit);
    expect(relock.today[0]?.target).toBe(20);

    const cleared = reportQuest(relock.today[0]!, honor(20), profile, loweredHabit, at(1, 19));
    const lock2 = applyLock([cleared.habit], [cleared.quest], at(2, 8));
    expect(lock2.dayKey).toBe("2026-12-02");
    expect(lock2.today[0]?.target).toBe(5);
    expect(lock2.today[0]?.baseTarget).toBe(5);
    expect(lock2.today[0]?.kind).toBe("standard");
  });

  it("locks a newly added habit mid-day without modifying existing today quests", () => {
    const h1 = makeSquatsHabit(at(1, 8), 20);
    const morning = applyLock([h1], [], at(1, 8));
    const h2 = createHabit(
      { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false },
      morning.habits,
      at(1, 14),
      "h-focus",
    );

    const afternoon = applyLock([...morning.habits, h2], morning.allQuests, at(1, 14));
    expect(afternoon.lockedQuests.map((q) => q.habitId)).toEqual(["h-focus"]);
    expect(afternoon.today.find((q) => q.habitId === "h-squats")?.lockedAt).toBe(
      at(1, 8).toISOString(),
    );
    expect(afternoon.today.find((q) => q.habitId === "h-focus")?.lockedAt).toBe(
      at(1, 14).toISOString(),
    );
  });
});

describe("first miss (fracture and recovery) and second miss (break and step-down)", () => {
  it("fractures after one missed day, issues a 60% recovery quest, and mends on clear for full EXP", () => {
    const rep1 = clearFirstDay();
    expect(rep1.habit.streak.current).toBe(1);

    const lock2 = applyLock([rep1.habit], [rep1.quest], at(2));
    const lock3 = applyLock(lock2.habits, lock2.allQuests, at(3));
    const habit = lock3.habits[0]!;

    expect(lock3.missedQuests.map((q) => q.id)).toEqual([makeQuestId("2026-12-02", "h-squats")]);
    expect(lock3.missedQuests[0]?.status).toBe("missed");
    expect(getStreakHealth(habit.streak)).toBe("fractured");
    expect(habit.streak.current).toBe(1);
    expect(habit.streak.consecutiveMisses).toBe(1);

    const recoveryQuest = lock3.today[0]!;
    expect(recoveryQuest.kind).toBe("recovery");
    expect(recoveryQuest.baseTarget).toBe(20);
    expect(recoveryQuest.target).toBe(12);

    const report3 = reportQuest(recoveryQuest, honor(12), rep1.profile, habit, at(3, 12));
    expect(report3.mendedFracture).toBe(true);
    expect(report3.expDelta).toBe(10);
    expect(report3.profile.lifetimeExp).toBe(140);
    expect(getStreakHealth(report3.habit.streak)).toBe("intact");
    expect(report3.habit.streak.current).toBe(2);
    expect(report3.habit.streak.best).toBe(2);
    expect(report3.habit.streak.consecutiveMisses).toBe(0);
  });

  it("breaks on the second consecutive miss, steps the target down, and keeps EXP and rank", () => {
    const rep1 = clearFirstDay();

    const lock2 = applyLock([rep1.habit], [rep1.quest], at(2));
    const lock3 = applyLock(lock2.habits, lock2.allQuests, at(3));
    const lock4 = applyLock(lock3.habits, lock3.allQuests, at(4));
    const habit = lock4.habits[0]!;
    const stepDownQuest = lock4.today[0]!;

    expect(getStreakHealth(habit.streak)).toBe("broken");
    expect(habit.streak.current).toBe(0);
    expect(habit.streak.best).toBe(1);
    expect(habit.streak.consecutiveMisses).toBe(2);
    expect(habit.streak.stepDownLevel).toBe(1);
    expect(stepDownQuest.kind).toBe("step_down");
    expect(stepDownQuest.baseTarget).toBe(20);
    expect(stepDownQuest.target).toBe(16);
    expect(rep1.profile.lifetimeExp).toBe(130);

    const rep4 = reportQuest(stepDownQuest, honor(16), rep1.profile, habit, at(4, 15));
    expect(rep4.expDelta).toBe(10);
    expect(rep4.habit.streak.current).toBe(1);
    expect(getStreakHealth(rep4.habit.streak)).toBe("intact");
    expect(rep4.habit.streak.stepDownLevel).toBe(0);

    const lock5 = applyLock(
      [rep4.habit],
      lock4.allQuests.map((q) => (q.id === rep4.quest.id ? rep4.quest : q)),
      at(5),
    );
    expect(lock5.today[0]?.kind).toBe("standard");
    expect(lock5.today[0]?.target).toBe(20);
  });

  it("steps the target down for every missed day after the break while the app stays closed", () => {
    const rep1 = clearFirstDay();

    const lock7 = applyLock([rep1.habit], [rep1.quest], at(7));
    const habit = lock7.habits[0]!;

    expect(getStreakHealth(habit.streak)).toBe("broken");
    expect(habit.streak.current).toBe(0);
    expect(habit.streak.consecutiveMisses).toBe(5);
    expect(habit.streak.stepDownLevel).toBe(4);
    expect(lock7.today[0]?.kind).toBe("step_down");
    expect(lock7.today[0]?.target).toBe(4);
    expect(rep1.profile.lifetimeExp).toBe(130);
  });

  it("steps down the same whether or not the app was opened on the missed days", () => {
    const rep1 = clearFirstDay();

    let habits = [rep1.habit];
    let quests: LockedQuest[] = [rep1.quest];
    for (let day = 2; day <= 7; day += 1) {
      const lock = applyLock(habits, quests, at(day));
      habits = lock.habits;
      quests = lock.allQuests;
    }

    expect(habits[0]?.streak.stepDownLevel).toBe(4);
    expect(quests.at(-1)?.target).toBe(4);
  });

  it("floors the stepped-down target at 1 and stops growing the step-down level there", () => {
    const rep1 = clearFirstDay();

    const lock = applyLock([rep1.habit], [rep1.quest], at(15));

    expect(lock.habits[0]?.streak.consecutiveMisses).toBe(13);
    expect(lock.habits[0]?.streak.stepDownLevel).toBe(5);
    expect(lock.today[0]?.kind).toBe("step_down");
    expect(lock.today[0]?.target).toBe(1);
  });

  it("still issues a step-down quest for a check-in habit whose target cannot drop", () => {
    const checkin = createHabit(
      { name: "Meditate", measure: "checkin", target: 1, weight: "standard", physical: false },
      [],
      at(1),
      "h-checkin",
    );

    const lock = applyLock([checkin], [], at(4));

    expect(getStreakHealth(lock.habits[0]!.streak)).toBe("broken");
    expect(lock.today[0]?.kind).toBe("step_down");
    expect(lock.today[0]?.target).toBe(1);
  });
});

describe("partial clears and retired habits", () => {
  it("keeps a partial quest partial on rollover and holds an intact streak", () => {
    const rep1 = clearFirstDay();

    const lock2 = applyLock([rep1.habit], [rep1.quest], at(2));
    const partial2 = reportQuest(lock2.today[0]!, honor(10), rep1.profile, lock2.habits[0]!, at(2, 18));
    expect(partial2.quest.status).toBe("partial");
    expect(partial2.habit.streak.current).toBe(1);

    const lock3 = applyLock([partial2.habit], [rep1.quest, partial2.quest], at(3));
    expect(lock3.missedQuests).toHaveLength(0);
    expect(getStreakHealth(lock3.habits[0]!.streak)).toBe("intact");
    expect(lock3.habits[0]?.streak.current).toBe(1);
    expect(lock3.today[0]?.kind).toBe("standard");
    expect(lock3.today[0]?.target).toBe(20);
  });

  it("breaks the streak if a recovery quest only reaches partial", () => {
    const profile = createProfile("Hunter", at(1));
    const lock1 = applyLock([makeSquatsHabit(at(1), 20)], [], at(1));
    const lock2 = applyLock(lock1.habits, lock1.allQuests, at(2));
    expect(lock2.today[0]?.kind).toBe("recovery");

    const partialRecovery = reportQuest(lock2.today[0]!, honor(6), profile, lock2.habits[0]!, at(2, 18));
    const lock3 = applyLock(
      [partialRecovery.habit],
      lock2.allQuests.map((q) => (q.id === partialRecovery.quest.id ? partialRecovery.quest : q)),
      at(3),
    );
    expect(getStreakHealth(lock3.habits[0]!.streak)).toBe("broken");
    expect(lock3.today[0]?.kind).toBe("step_down");
    expect(lock3.today[0]?.target).toBe(16);
  });

  it("rolls a retired habit's open quest over to missed without locking a new one", () => {
    const lock1 = applyLock([makeSquatsHabit(at(1), 20)], [], at(1));
    const retired = retireHabit(lock1.habits[0]!, at(1, 15));

    const lock2 = applyLock([retired], lock1.allQuests, at(2));
    expect(lock2.missedQuests).toHaveLength(1);
    expect(lock2.missedQuests[0]?.status).toBe("missed");
    expect(lock2.lockedQuests).toHaveLength(0);
  });
});

describe("isDaySatisfied", () => {
  it("is true only when there is at least one quest and all are cleared", () => {
    expect(isDaySatisfied([])).toBe(false);
    const lock1 = applyLock([makeSquatsHabit(at(1), 20)], [], at(1));
    expect(isDaySatisfied(lock1.today)).toBe(false);

    const rep = reportQuest(lock1.today[0]!, honor(20), createProfile("Hunter", at(1)), lock1.habits[0]!, at(1, 10));
    expect(isDaySatisfied([rep.quest])).toBe(true);
  });
});
