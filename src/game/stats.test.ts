import { describe, expect, it } from "vitest";
import { lockDay } from "./lock";
import { createHabit, createProfile, retireHabit } from "./profile";
import { reportQuest } from "./report";
import { calculateMirroredStats } from "./stats";
import type { Habit } from "./types";

describe("calculateMirroredStats", () => {
  it("derives body from physical clears, focus from duration clears, and will from best streaks", () => {
    const day1 = new Date(2026, 11, 1, 9, 0, 0);
    const physicalCount = createHabit(
      { name: "Squats", measure: "count", target: 20, weight: "brutal", physical: true },
      [],
      day1,
      "h-body",
    );
    const focusDuration = createHabit(
      { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false },
      [physicalCount],
      day1,
      "h-focus",
    );
    const physicalDuration = createHabit(
      { name: "Zone 2 Run", measure: "duration", target: 30, weight: "standard", physical: true },
      [physicalCount, focusDuration],
      day1,
      "h-both",
    );

    const lock = lockDay([physicalCount, focusDuration, physicalDuration], [], day1);
    let profile = createProfile("Hunter", day1);
    const report = (index: number, amount: number) => {
      const result = reportQuest(
        lock.lockedQuests[index]!,
        { amount, source: "honor" },
        profile,
        lock.habits[index]!,
        new Date(2026, 11, 1, 10 + index, 0, 0),
      );
      profile = result.profile;
      return result;
    };
    const results = [report(0, 20), report(1, 10), report(2, 30)];
    const habits: Habit[] = results.map((result) => result.habit);
    const quests = results.map((result) => result.quest);

    expect(calculateMirroredStats(habits, quests)).toEqual({ body: 2, focus: 1, will: 2 });

    const retired = [retireHabit(habits[0]!, new Date(2026, 11, 1, 20, 0, 0)), habits[1]!, habits[2]!];
    expect(calculateMirroredStats(retired, quests)).toEqual({ body: 2, focus: 1, will: 2 });
  });
});
