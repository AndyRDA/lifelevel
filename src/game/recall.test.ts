import { describe, expect, it } from "vitest";
import { lockDay } from "./lock";
import { createHabit, createProfile } from "./profile";
import { applyRecall, getRecallEligibility } from "./recall";
import { reportQuest } from "./report";

describe("weekly Recall", () => {
  it("allows recalling yesterday's missed quest once per ISO week and mends the fracture", () => {
    // 2026-12-01 (Tue) -> 2026-12-02 (Wed) -> 2026-12-03 (Thu) all in 2026-W49
    const tue = new Date(2026, 11, 1, 9, 0, 0);
    let profile = createProfile("Hunter", tue);
    let habit = createHabit(
      { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
      [],
      tue,
      "h1",
    );

    // Tue: Clear quest -> streak 1
    const lockTue = lockDay([habit], [], tue);
    const repTue = reportQuest(
      lockTue.quests[0]!,
      { amount: 20, source: "honor" },
      profile,
      lockTue.updatedHabits[0]!,
      new Date(2026, 11, 1, 18, 0, 0),
    );
    profile = repTue.profile;
    habit = repTue.habit;

    // Wed: Lock and forget to report
    const wed = new Date(2026, 11, 2, 9, 0, 0);
    const lockWed = lockDay([habit], [repTue.quest], wed);
    habit = lockWed.updatedHabits[0]!;

    // Thu: Lock day -> Wed rolls over to missed, streak fractures (current still 1)
    const thu = new Date(2026, 11, 3, 9, 0, 0);
    const lockThu = lockDay([habit], [repTue.quest, lockWed.quests[0]!], thu);
    habit = lockThu.updatedHabits[0]!;
    const wedMissedQuest = lockThu.rolledOverQuests[0]!;
    const thuQuest = lockThu.quests[0]!;

    expect(wedMissedQuest.status).toBe("missed");
    expect(habit.streak.health).toBe("fractured");

    const allQuests = [repTue.quest, wedMissedQuest, thuQuest];
    const eligibility = getRecallEligibility(profile, allQuests, thu);
    expect(eligibility.weekKey).toBe("2026-W49");
    expect(eligibility.availableThisWeek).toBe(true);
    expect(eligibility.yesterdayDayKey).toBe("2026-12-02");
    expect(eligibility.eligibleQuestIds).toEqual([wedMissedQuest.id]);

    // Apply Recall to Wednesday's missed quest
    const recalled = applyRecall(wedMissedQuest, profile, habit, thu);
    expect(recalled.quest.status).toBe("cleared");
    expect(recalled.quest.recalled).toBe(true);
    expect(recalled.quest.proofSource).toBe("honor");
    expect(recalled.quest.expAwarded).toBe(10);
    expect(recalled.expDelta).toBe(10);
    expect(recalled.profile.lifetimeExp).toBe(20);
    expect(recalled.profile.lastRecallWeekKey).toBe("2026-W49");

    // Fracture mended and streak advanced from 1 -> 2!
    expect(recalled.habit.streak.health).toBe("intact");
    expect(recalled.habit.streak.consecutiveMisses).toBe(0);
    expect(recalled.habit.streak.current).toBe(2);
    expect(recalled.habit.streak.best).toBe(2);

    // No longer available for the rest of 2026-W49
    const afterEligibility = getRecallEligibility(
      recalled.profile,
      [repTue.quest, recalled.quest, thuQuest],
      new Date(2026, 11, 6, 20, 0, 0), // Sunday of W49
    );
    expect(afterEligibility.availableThisWeek).toBe(false);
    expect(afterEligibility.eligibleQuestIds).toEqual([]);
  });

  it("awards only delta EXP when recalling yesterday's partial quest", () => {
    const wed = new Date(2026, 11, 2, 9, 0, 0);
    const profile = createProfile("Hunter", wed);
    const habit = createHabit(
      { name: "Reading", measure: "count", target: 10, weight: "hard", physical: false },
      [],
      wed,
      "h1",
    );

    const lockWed = lockDay([habit], [], wed);
    const partial = reportQuest(
      lockWed.quests[0]!,
      { amount: 5, source: "honor" },
      profile,
      lockWed.updatedHabits[0]!,
      new Date(2026, 11, 2, 18, 0, 0),
    );
    expect(partial.quest.expAwarded).toBe(10); // half of 20

    const thu = new Date(2026, 11, 3, 9, 0, 0);
    const recalled = applyRecall(partial.quest, partial.profile, partial.habit, thu);
    expect(recalled.expDelta).toBe(10); // remaining delta only
    expect(recalled.quest.expAwarded).toBe(20);
    expect(recalled.profile.lifetimeExp).toBe(20);
    expect(recalled.habit.streak.current).toBe(1);
  });

  it("resets once per new ISO week (Monday 04:00) and never banks unused recalls", () => {
    const sunW49 = new Date(2026, 11, 6, 9, 0, 0);
    const profile = { ...createProfile("Hunter", sunW49), lastRecallWeekKey: "2026-W46" };
    // Skipped W47, W48, W49 -> still only 1 recall in W50!
    const h1 = createHabit(
      { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
      [],
      sunW49,
      "h1",
    );
    const h2 = createHabit(
      { name: "Reading", measure: "count", target: 10, weight: "standard", physical: false },
      [h1],
      sunW49,
      "h2",
    );

    const lockSun = lockDay([h1, h2], [], sunW49);
    // Monday Dec 7 at 04:00 AM starts 2026-W50
    const monW50 = new Date(2026, 11, 7, 4, 0, 0);
    const lockMon = lockDay(lockSun.updatedHabits, lockSun.quests, monW50);
    const [missed1, missed2] = lockMon.rolledOverQuests;

    // Recall first quest in W50 succeeds
    const r1 = applyRecall(missed1!, profile, lockMon.updatedHabits[0]!, monW50);
    expect(r1.profile.lastRecallWeekKey).toBe("2026-W50");

    // Second recall in the same week fails even though prior weeks were unused
    expect(() =>
      applyRecall(missed2!, r1.profile, lockMon.updatedHabits[1]!, monW50),
    ).toThrow(/already been used/i);
  });

  it("rejects recalling today's quest, quests older than yesterday, or already-cleared quests", () => {
    const day1 = new Date(2026, 11, 1, 9, 0, 0);
    const profile = createProfile("Hunter", day1);
    const habit = createHabit(
      { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
      [],
      day1,
      "h1",
    );

    const lock1 = lockDay([habit], [], day1);
    // Cannot recall today's quest
    expect(() => applyRecall(lock1.quests[0]!, profile, lock1.updatedHabits[0]!, day1)).toThrow(
      /yesterday/i,
    );

    // Cannot recall a quest from 2 days ago
    const day3 = new Date(2026, 11, 3, 9, 0, 0);
    expect(() => applyRecall(lock1.quests[0]!, profile, lock1.updatedHabits[0]!, day3)).toThrow(
      /yesterday/i,
    );

    // Cannot recall an already-cleared yesterday quest
    const cleared1 = reportQuest(
      lock1.quests[0]!,
      { amount: 20, source: "honor" },
      profile,
      lock1.updatedHabits[0]!,
      new Date(2026, 11, 1, 12, 0, 0),
    );
    const day2 = new Date(2026, 11, 2, 9, 0, 0);
    expect(() => applyRecall(cleared1.quest, cleared1.profile, cleared1.habit, day2)).toThrow(
      /already cleared/i,
    );
  });
});
