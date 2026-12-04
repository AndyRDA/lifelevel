import { describe, expect, it } from "vitest";
import { lockDay } from "./lock";
import { createHabit, createProfile } from "./profile";
import { applyRecall, getRecallableQuests } from "./recall";
import { reportQuest } from "./report";
import { getStreakHealth } from "./streak";

const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 0, 0);
const squats = { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true } as const;

describe("weekly Recall", () => {
  it("recalls yesterday's missed quest once per ISO week and mends the fracture", () => {
    const habit = createHabit(squats, [], at(1), "h1");
    const lockTue = lockDay([habit], [], at(1));
    const repTue = reportQuest(
      lockTue.lockedQuests[0]!,
      { amount: 20, source: "honor" },
      createProfile("Hunter", at(1)),
      lockTue.habits[0]!,
      at(1, 18),
    );

    const lockWed = lockDay([repTue.habit], [repTue.quest], at(2));
    const lockThu = lockDay(lockWed.habits, [repTue.quest, lockWed.lockedQuests[0]!], at(3));
    const fractured = lockThu.habits[0]!;
    const wedMissed = lockThu.missedQuests[0]!;
    const thuQuest = lockThu.lockedQuests[0]!;
    expect(wedMissed.status).toBe("missed");
    expect(getStreakHealth(fractured.streak)).toBe("fractured");

    const allQuests = [repTue.quest, wedMissed, thuQuest];
    expect(getRecallableQuests(repTue.profile, allQuests, "2026-12-03")).toEqual([wedMissed]);

    const recalled = applyRecall(wedMissed, repTue.profile, fractured, at(3));
    expect(recalled.quest.status).toBe("cleared");
    expect(recalled.quest.recalled).toBe(true);
    expect(recalled.quest.proofSource).toBe("honor");
    expect(recalled.quest.expAwarded).toBe(10);
    expect(recalled.expDelta).toBe(10);
    expect(recalled.mendedFracture).toBe(true);
    expect(recalled.profile.lifetimeExp).toBe(20);
    expect(recalled.profile.lastRecallWeekKey).toBe("2026-W49");
    expect(getStreakHealth(recalled.habit.streak)).toBe("intact");
    expect(recalled.habit.streak.consecutiveMisses).toBe(0);
    expect(recalled.habit.streak.current).toBe(2);
    expect(recalled.habit.streak.best).toBe(2);

    expect(
      getRecallableQuests(recalled.profile, [repTue.quest, recalled.quest, thuQuest], "2026-12-06"),
    ).toEqual([]);
  });

  it("awards only the remaining EXP when recalling yesterday's partial quest", () => {
    const habit = createHabit(
      { name: "Reading", measure: "count", target: 10, weight: "hard", physical: false },
      [],
      at(2),
      "h1",
    );
    const lockWed = lockDay([habit], [], at(2));
    const partial = reportQuest(
      lockWed.lockedQuests[0]!,
      { amount: 5, source: "honor" },
      createProfile("Hunter", at(2)),
      lockWed.habits[0]!,
      at(2, 18),
    );
    expect(partial.quest.expAwarded).toBe(10);

    const recalled = applyRecall(partial.quest, partial.profile, partial.habit, at(3));
    expect(recalled.expDelta).toBe(10);
    expect(recalled.quest.expAwarded).toBe(20);
    expect(recalled.profile.lifetimeExp).toBe(20);
    expect(recalled.habit.streak.current).toBe(1);
    expect(recalled.mendedFracture).toBe(false);
  });

  it("resets each ISO week (Monday 04:00) and never banks unused recalls", () => {
    const profile = { ...createProfile("Hunter", at(6)), lastRecallWeekKey: "2026-W46" };
    const h1 = createHabit(squats, [], at(6), "h1");
    const h2 = createHabit({ ...squats, name: "Reading", physical: false }, [h1], at(6), "h2");

    const lockSun = lockDay([h1, h2], [], at(6));
    const monW50 = new Date(2026, 11, 7, 4, 0, 0);
    const lockMon = lockDay(lockSun.habits, lockSun.lockedQuests, monW50);
    const [missed1, missed2] = lockMon.missedQuests;

    const r1 = applyRecall(missed1!, profile, lockMon.habits[0]!, monW50);
    expect(r1.profile.lastRecallWeekKey).toBe("2026-W50");
    expect(() => applyRecall(missed2!, r1.profile, lockMon.habits[1]!, monW50)).toThrow(
      /already been used/i,
    );
  });

  it("rejects today's quest, quests older than yesterday, and already-cleared quests", () => {
    const profile = createProfile("Hunter", at(1));
    const lock1 = lockDay([createHabit(squats, [], at(1), "h1")], [], at(1));
    const quest = lock1.lockedQuests[0]!;
    const habit = lock1.habits[0]!;

    expect(() => applyRecall(quest, profile, habit, at(1))).toThrow(/yesterday/i);
    expect(() => applyRecall(quest, profile, habit, at(3))).toThrow(/yesterday/i);

    const cleared = reportQuest(quest, { amount: 20, source: "honor" }, profile, habit, at(1, 12));
    expect(() => applyRecall(cleared.quest, cleared.profile, cleared.habit, at(2))).toThrow(
      /already cleared/i,
    );
  });
});
