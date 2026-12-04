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
import type { Habit, LockedQuest } from "./types";

function makeSquatsHabit(createdAt: Date, target = 20): Habit {
  return createHabit(
    {
      name: "Squats",
      measure: "count",
      target,
      unit: "reps",
      weight: "standard",
      physical: true,
    },
    [],
    createdAt,
    "h-squats",
  );
}

describe("day locking, target immutability, recovery & step-down", () => {
  describe("target calculations", () => {
    it("computes 60% recovery target rounded, minimum 1", () => {
      expect(computeRecoveryTarget(20, "count")).toBe(12);
      expect(computeRecoveryTarget(10, "count")).toBe(6);
      expect(computeRecoveryTarget(25, "duration")).toBe(15);
      expect(computeRecoveryTarget(3, "count")).toBe(2); // 1.8 -> 2
      expect(computeRecoveryTarget(1, "count")).toBe(1);
      expect(computeRecoveryTarget(1, "checkin")).toBe(1);
    });

    it("computes stepped-down target dropping by one step (20%, min 1) per level", () => {
      expect(computeStepDownTarget(20, 1, "count")).toBe(16);
      expect(computeStepDownTarget(20, 2, "count")).toBe(12);
      expect(computeStepDownTarget(10, 1, "count")).toBe(8);
      expect(computeStepDownTarget(25, 1, "duration")).toBe(20);
      expect(computeStepDownTarget(2, 1, "count")).toBe(1);
      expect(computeStepDownTarget(1, 3, "count")).toBe(1);
      expect(computeStepDownTarget(1, 2, "checkin")).toBe(1);
    });
  });

  describe("target lock immutability & idempotency", () => {
    it("snapshots today's target and ignores later habit target changes until tomorrow", () => {
      const day1 = new Date(2026, 11, 1, 8, 0, 0);
      const habit = makeSquatsHabit(day1, 20);
      const profile = createProfile("Hunter", day1);

      const lock1 = lockDay([habit], [], day1);
      expect(lock1.dayKey).toBe("2026-12-01");
      expect(lock1.quests).toHaveLength(1);
      expect(lock1.quests[0]?.target).toBe(20);
      expect(lock1.quests[0]?.kind).toBe("standard");

      // Lower habit target to 5 after today is already locked
      const loweredHabit = updateHabit(lock1.updatedHabits[0]!, { target: 5 });

      // Re-locking on the same day keeps today's locked target at 20
      const relock = lockDay([loweredHabit], lock1.quests, new Date(2026, 11, 1, 18, 0, 0));
      expect(relock.quests[0]?.target).toBe(20);
      expect(relock.quests[0]?.baseTarget).toBe(20);
      expect(relock.rolledOverQuests).toHaveLength(0);
      expect(relock.notices).toHaveLength(0);

      // Clear day 1 at target 20, then roll to day 2: tomorrow uses the new target (5)
      const cleared = reportQuest(
        relock.quests[0]!,
        { amount: 20, source: "honor" },
        profile,
        loweredHabit,
        new Date(2026, 11, 1, 19, 0, 0),
      );

      const day2 = new Date(2026, 11, 2, 8, 0, 0);
      const lock2 = lockDay([cleared.habit], [cleared.quest], day2);
      expect(lock2.dayKey).toBe("2026-12-02");
      expect(lock2.quests[0]?.target).toBe(5);
      expect(lock2.quests[0]?.baseTarget).toBe(5);
      expect(lock2.quests[0]?.kind).toBe("standard");
    });

    it("locks a newly added habit mid-day without modifying existing today quests", () => {
      const day1Morning = new Date(2026, 11, 1, 8, 0, 0);
      const h1 = makeSquatsHabit(day1Morning, 20);
      const lockMorning = lockDay([h1], [], day1Morning);

      const day1Afternoon = new Date(2026, 11, 1, 14, 0, 0);
      const h2 = createHabit(
        { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false },
        lockMorning.updatedHabits,
        day1Afternoon,
        "h-focus",
      );

      const lockAfternoon = lockDay(
        [...lockMorning.updatedHabits, h2],
        lockMorning.quests,
        day1Afternoon,
      );
      expect(lockAfternoon.quests).toHaveLength(2);
      expect(lockAfternoon.quests.find((q) => q.habitId === "h-squats")?.lockedAt).toBe(
        day1Morning.toISOString(),
      );
      expect(lockAfternoon.quests.find((q) => q.habitId === "h-focus")?.lockedAt).toBe(
        day1Afternoon.toISOString(),
      );
    });
  });

  describe("1st miss (fracture + recovery) & 2nd miss (break + step-down)", () => {
    it("fractures streak after 1 missed day, issues 60% recovery quest, and mends on clear for full EXP", () => {
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      let profile = createProfile("Hunter", day1);
      let habit = makeSquatsHabit(day1, 20);
      const allQuests: LockedQuest[] = [];

      // Day 1: Lock and clear (streak -> 1)
      const lock1 = lockDay([habit], allQuests, day1);
      habit = lock1.updatedHabits[0]!;
      const report1 = reportQuest(
        lock1.quests[0]!,
        { amount: 20, source: "honor" },
        profile,
        habit,
        new Date(2026, 11, 1, 10, 0, 0),
      );
      profile = report1.profile;
      habit = report1.habit;
      allQuests.push(report1.quest);
      expect(habit.streak.current).toBe(1);
      expect(profile.lifetimeExp).toBe(10);

      // Day 2: Lock and leave open (miss!)
      const day2 = new Date(2026, 11, 2, 9, 0, 0);
      const lock2 = lockDay([habit], allQuests, day2);
      habit = lock2.updatedHabits[0]!;
      allQuests.push(lock2.quests[0]!);

      // Day 3: Rollover! Day 2 becomes missed, streak fractures (current preserved at 1),
      // Day 3 quest is a 60% recovery quest (12 reps).
      const day3 = new Date(2026, 11, 3, 9, 0, 0);
      const lock3 = lockDay([habit], allQuests, day3);
      habit = lock3.updatedHabits[0]!;

      expect(lock3.rolledOverQuests).toHaveLength(1);
      expect(lock3.rolledOverQuests[0]?.id).toBe(makeQuestId("2026-12-02", "h-squats"));
      expect(lock3.rolledOverQuests[0]?.status).toBe("missed");

      expect(habit.streak.health).toBe("fractured");
      expect(habit.streak.current).toBe(1); // held intact!
      expect(habit.streak.consecutiveMisses).toBe(1);

      const recoveryQuest = lock3.quests[0]!;
      expect(recoveryQuest.kind).toBe("recovery");
      expect(recoveryQuest.baseTarget).toBe(20);
      expect(recoveryQuest.target).toBe(12); // 60% of 20
      expect(recoveryQuest.systemNotice).toMatch(/fractured/i);
      expect(lock3.notices).toHaveLength(1);

      // Clear recovery quest at 12 reps -> mends fracture, continues streak to 2, awards FULL 10 EXP!
      const report3 = reportQuest(
        recoveryQuest,
        { amount: 12, source: "honor" },
        profile,
        habit,
        new Date(2026, 11, 3, 12, 0, 0),
      );
      expect(report3.mendedFracture).toBe(true);
      expect(report3.expDelta).toBe(10); // Full EXP!
      expect(report3.profile.lifetimeExp).toBe(20);
      expect(report3.habit.streak.health).toBe("intact");
      expect(report3.habit.streak.current).toBe(2);
      expect(report3.habit.streak.best).toBe(2);
      expect(report3.habit.streak.consecutiveMisses).toBe(0);
    });

    it("breaks streak on 2nd consecutive miss, steps target down, emits 1-line penalty, keeps EXP & rank", () => {
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      let profile = createProfile("Hunter", day1);
      profile = { ...profile, lifetimeExp: 120 }; // D Initiate
      let habit = makeSquatsHabit(day1, 20);
      const allQuests: LockedQuest[] = [];

      // Clear Day 1 -> streak 1, EXP 130
      const lock1 = lockDay([habit], allQuests, day1);
      const rep1 = reportQuest(
        lock1.quests[0]!,
        { amount: 20, source: "honor" },
        profile,
        lock1.updatedHabits[0]!,
        new Date(2026, 11, 1, 11, 0, 0),
      );
      profile = rep1.profile;
      habit = rep1.habit;
      allQuests.push(rep1.quest);

      // Day 2: Open and missed
      const lock2 = lockDay([habit], allQuests, new Date(2026, 11, 2, 9, 0, 0));
      habit = lock2.updatedHabits[0]!;
      allQuests.push(lock2.quests[0]!);

      // Day 3: Recovery quest issued, ALSO missed
      const lock3 = lockDay([habit], allQuests, new Date(2026, 11, 3, 9, 0, 0));
      habit = lock3.updatedHabits[0]!;
      // Persist rolled-over day 2 and new day 3 quest
      const questsAfterDay3 = [
        allQuests[0]!,
        lock3.rolledOverQuests[0]!,
        lock3.quests[0]!,
      ];

      // Day 4: 2nd consecutive miss -> streak breaks, target drops one step (20 -> 16)
      const lock4 = lockDay([habit], questsAfterDay3, new Date(2026, 11, 4, 9, 0, 0));
      habit = lock4.updatedHabits[0]!;
      const stepDownQuest = lock4.quests[0]!;

      expect(habit.streak.health).toBe("broken");
      expect(habit.streak.current).toBe(0);
      expect(habit.streak.best).toBe(1);
      expect(habit.streak.consecutiveMisses).toBe(2);
      expect(habit.streak.stepDownLevel).toBe(1);

      expect(stepDownQuest.kind).toBe("step_down");
      expect(stepDownQuest.baseTarget).toBe(20);
      expect(stepDownQuest.target).toBe(16);
      expect(stepDownQuest.systemNotice).toBeTruthy();
      expect(stepDownQuest.systemNotice).not.toContain("\n"); // concise 1-line notice
      expect(stepDownQuest.systemNotice).toMatch(/streak broken/i);
      expect(lock4.notices).toHaveLength(1);

      // Profile EXP & rank untouched
      expect(profile.lifetimeExp).toBe(130);

      // Clearing the step-down quest rebuilds streak to 1 and restores normal target tomorrow
      const rep4 = reportQuest(
        stepDownQuest,
        { amount: 16, source: "honor" },
        profile,
        habit,
        new Date(2026, 11, 4, 15, 0, 0),
      );
      expect(rep4.expDelta).toBe(10);
      expect(rep4.habit.streak.current).toBe(1);
      expect(rep4.habit.streak.health).toBe("intact");
      expect(rep4.habit.streak.stepDownLevel).toBe(0);

      const lock5 = lockDay(
        [rep4.habit],
        [...questsAfterDay3.slice(0, 2), lock4.rolledOverQuests[0]!, rep4.quest],
        new Date(2026, 11, 5, 9, 0, 0),
      );
      expect(lock5.quests[0]?.kind).toBe("standard");
      expect(lock5.quests[0]?.target).toBe(20);
    });

    function clearFirstDay(target = 20) {
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      const profile = { ...createProfile("Hunter", day1), lifetimeExp: 120 };
      const lock1 = lockDay([makeSquatsHabit(day1, target)], [], day1);
      return reportQuest(
        lock1.quests[0]!,
        { amount: target, source: "honor" },
        profile,
        lock1.updatedHabits[0]!,
        new Date(2026, 11, 1, 10, 0, 0),
      );
    }

    it("steps the target down for every missed day after the break while the app stays closed", () => {
      const rep1 = clearFirstDay();

      // Dec 2–6 missed without opening the app: fracture, break, then three more steps.
      const lock7 = lockDay([rep1.habit], [rep1.quest], new Date(2026, 11, 7, 9, 0, 0));
      const updatedHabit = lock7.updatedHabits[0]!;
      const quest7 = lock7.quests[0]!;

      expect(updatedHabit.streak.health).toBe("broken");
      expect(updatedHabit.streak.current).toBe(0);
      expect(updatedHabit.streak.consecutiveMisses).toBe(5);
      expect(updatedHabit.streak.stepDownLevel).toBe(4);
      expect(quest7.kind).toBe("step_down");
      expect(quest7.target).toBe(4);
      expect(quest7.systemNotice).toMatch(/streak broken/i);
      expect(rep1.profile.lifetimeExp).toBe(130);
    });

    it("steps down the same whether or not the app was opened on the missed days", () => {
      const rep1 = clearFirstDay();

      let habits = [rep1.habit];
      let quests: LockedQuest[] = [rep1.quest];
      for (let day = 2; day <= 6; day += 1) {
        const lock = lockDay(habits, quests, new Date(2026, 11, day, 9, 0, 0));
        habits = lock.updatedHabits;
        quests = [
          ...quests.filter((q) => !lock.rolledOverQuests.some((m) => m.id === q.id)),
          ...lock.rolledOverQuests,
          ...lock.quests,
        ];
      }
      const lock7 = lockDay(habits, quests, new Date(2026, 11, 7, 9, 0, 0));

      expect(lock7.updatedHabits[0]?.streak.stepDownLevel).toBe(4);
      expect(lock7.quests[0]?.target).toBe(4);
    });

    it("floors the stepped-down target at 1 and stops growing the step-down level there", () => {
      const rep1 = clearFirstDay();

      const lock = lockDay([rep1.habit], [rep1.quest], new Date(2026, 11, 15, 9, 0, 0));

      expect(lock.updatedHabits[0]?.streak.consecutiveMisses).toBe(13);
      expect(lock.updatedHabits[0]?.streak.stepDownLevel).toBe(5);
      expect(lock.quests[0]?.kind).toBe("step_down");
      expect(lock.quests[0]?.target).toBe(1);
    });

    it("still issues a step-down quest for a check-in habit whose target cannot drop", () => {
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      const checkin = createHabit(
        { name: "Meditate", measure: "checkin", target: 1, weight: "standard", physical: false },
        [],
        day1,
        "h-checkin",
      );

      const lock = lockDay([checkin], [], new Date(2026, 11, 4, 9, 0, 0));

      expect(lock.updatedHabits[0]?.streak.health).toBe("broken");
      expect(lock.quests[0]?.kind).toBe("step_down");
      expect(lock.quests[0]?.target).toBe(1);
    });
  });

  describe("partial clear & retired habit rollover edge cases", () => {
    it("preserves partial status on rollover and holds intact streak without fracturing", () => {
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      const profile = createProfile("Hunter", day1);
      const habit = makeSquatsHabit(day1, 20);

      const lock1 = lockDay([habit], [], day1);
      const rep1 = reportQuest(
        lock1.quests[0]!,
        { amount: 20, source: "honor" },
        profile,
        lock1.updatedHabits[0]!,
        new Date(2026, 11, 1, 10, 0, 0),
      );

      // Day 2: Partial clear (10 of 20)
      const lock2 = lockDay([rep1.habit], [rep1.quest], new Date(2026, 11, 2, 9, 0, 0));
      const partial2 = reportQuest(
        lock2.quests[0]!,
        { amount: 10, source: "honor" },
        rep1.profile,
        lock2.updatedHabits[0]!,
        new Date(2026, 11, 2, 18, 0, 0),
      );
      expect(partial2.quest.status).toBe("partial");
      expect(partial2.habit.streak.current).toBe(1);

      // Day 3: Partial is NOT overwritten to missed, streak holds intact, normal quest issued
      const lock3 = lockDay(
        [partial2.habit],
        [rep1.quest, partial2.quest],
        new Date(2026, 11, 3, 9, 0, 0),
      );
      expect(lock3.rolledOverQuests).toHaveLength(0);
      expect(lock3.updatedHabits[0]?.streak.health).toBe("intact");
      expect(lock3.updatedHabits[0]?.streak.current).toBe(1);
      expect(lock3.quests[0]?.kind).toBe("standard");
      expect(lock3.quests[0]?.target).toBe(20);
    });

    it("breaks streak if a recovery quest only reaches partial and is never cleared", () => {
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      const profile = createProfile("Hunter", day1);
      const habit = makeSquatsHabit(day1, 20);

      // Miss day 1 -> day 2 is recovery (12 reps)
      const lock1 = lockDay([habit], [], day1);
      const lock2 = lockDay(lock1.updatedHabits, lock1.quests, new Date(2026, 11, 2, 9, 0, 0));
      expect(lock2.quests[0]?.kind).toBe("recovery");

      // Only do partial on recovery (6 of 12)
      const partialRecovery = reportQuest(
        lock2.quests[0]!,
        { amount: 6, source: "honor" },
        profile,
        lock2.updatedHabits[0]!,
        new Date(2026, 11, 2, 18, 0, 0),
      );

      // Day 3: Failing to clear recovery breaks the streak and steps down target
      const lock3 = lockDay(
        [partialRecovery.habit],
        [lock2.rolledOverQuests[0]!, partialRecovery.quest],
        new Date(2026, 11, 3, 9, 0, 0),
      );
      expect(lock3.updatedHabits[0]?.streak.health).toBe("broken");
      expect(lock3.quests[0]?.kind).toBe("step_down");
      expect(lock3.quests[0]?.target).toBe(16);
    });

    it("rolls over retired habit's prior open quest to missed without locking a new quest today", () => {
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      const habit = makeSquatsHabit(day1, 20);
      const lock1 = lockDay([habit], [], day1);
      const retired = retireHabit(lock1.updatedHabits[0]!, new Date(2026, 11, 1, 15, 0, 0));

      const lock2 = lockDay([retired], lock1.quests, new Date(2026, 11, 2, 9, 0, 0));
      expect(lock2.rolledOverQuests).toHaveLength(1);
      expect(lock2.rolledOverQuests[0]?.status).toBe("missed");
      expect(lock2.quests).toHaveLength(0);
    });
  });

  describe("isDaySatisfied", () => {
    it("returns true only when there is at least one quest and all are cleared", () => {
      expect(isDaySatisfied([])).toBe(false);
      const day1 = new Date(2026, 11, 1, 9, 0, 0);
      const profile = createProfile("Hunter", day1);
      const habit = makeSquatsHabit(day1, 20);
      const lock1 = lockDay([habit], [], day1);

      expect(isDaySatisfied(lock1.quests)).toBe(false);

      const rep = reportQuest(
        lock1.quests[0]!,
        { amount: 20, source: "honor" },
        profile,
        lock1.updatedHabits[0]!,
        new Date(2026, 11, 1, 10, 0, 0),
      );
      expect(isDaySatisfied([rep.quest])).toBe(true);
    });
  });
});
