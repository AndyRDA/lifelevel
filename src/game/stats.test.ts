import { describe, expect, it } from "vitest";
import { lockDay } from "./lock";
import { createHabit, createProfile, retireHabit } from "./profile";
import { reportQuest } from "./report";
import { calculateMirroredStats } from "./stats";
import type { LockedQuest } from "./types";

describe("calculateMirroredStats", () => {
  it("derives body from physical clears, focus from duration clears, and will from best streaks", () => {
    const day1 = new Date(2026, 11, 1, 9, 0, 0);
    let profile = createProfile("Hunter", day1);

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

    let habits = [physicalCount, focusDuration, physicalDuration];
    const quests: LockedQuest[] = [];

    // Day 1: Clear physicalCount and physicalDuration, partial focusDuration
    const lock1 = lockDay(habits, quests, day1);
    habits = lock1.updatedHabits;

    const rBody = reportQuest(
      lock1.quests.find((q) => q.habitId === "h-body")!,
      { amount: 20, source: "honor" },
      profile,
      habits[0]!,
      new Date(2026, 11, 1, 10, 0, 0),
    );
    profile = rBody.profile;

    const rFocusPartial = reportQuest(
      lock1.quests.find((q) => q.habitId === "h-focus")!,
      { amount: 10, source: "timer" },
      profile,
      habits[1]!,
      new Date(2026, 11, 1, 11, 0, 0),
    );
    profile = rFocusPartial.profile;

    const rBoth = reportQuest(
      lock1.quests.find((q) => q.habitId === "h-both")!,
      { amount: 30, source: "timer" },
      profile,
      habits[2]!,
      new Date(2026, 11, 1, 12, 0, 0),
    );
    profile = rBoth.profile;

    habits = [rBody.habit, rFocusPartial.habit, rBoth.habit];
    quests.push(rBody.quest, rFocusPartial.quest, rBoth.quest);

    // Body: 2 (h-body + h-both, NOT weight-multiplied)
    // Focus: 1 (h-both only; h-focus is partial)
    // Will: 2 (best streaks: 1 + 0 + 1)
    expect(calculateMirroredStats(habits, quests)).toEqual({
      body: 2,
      focus: 1,
      will: 2,
    });

    // Retire h-body; historical mirrored stats remain preserved
    const retiredHabits = [
      retireHabit(habits[0]!, new Date(2026, 11, 1, 20, 0, 0)),
      habits[1]!,
      habits[2]!,
    ];
    expect(calculateMirroredStats(retiredHabits, quests)).toEqual({
      body: 2,
      focus: 1,
      will: 2,
    });
  });
});
