import { describe, expect, it } from "vitest";
import { lockDay } from "./lock";
import { createHabit, createProfile } from "./profile";
import { reportQuest } from "./report";

describe("reportQuest", () => {
  const day1 = new Date(2026, 11, 3, 9, 0, 0);

  it("awards full clear EXP by weight and never inflates beyond full EXP", () => {
    const profile = createProfile("Hunter", day1);
    const brutalHabit = createHabit(
      { name: "Squats", measure: "count", target: 20, weight: "brutal", physical: true },
      [],
      day1,
      "h1",
    );
    const { quests, updatedHabits } = lockDay([brutalHabit], [], day1);

    const result = reportQuest(
      quests[0]!,
      { amount: 1000, source: "honor" }, // massively inflated count
      profile,
      updatedHabits[0]!,
      new Date(2026, 11, 3, 10, 0, 0),
    );

    expect(result.quest.status).toBe("cleared");
    expect(result.quest.reportedAmount).toBe(1000);
    expect(result.quest.expAwarded).toBe(30); // strictly 10 * 3
    expect(result.expDelta).toBe(30);
    expect(result.profile.lifetimeExp).toBe(30);
    expect(result.habit.streak.current).toBe(1);
    expect(result.habit.streak.best).toBe(1);
  });

  it("handles partial clears followed by same-day completion awarding strictly delta EXP", () => {
    const profile = createProfile("Hunter", day1);
    const habit = createHabit(
      { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false },
      [],
      day1,
      "h-focus",
    );
    const { quests, updatedHabits } = lockDay([habit], [], day1);

    // First session: 10 of 25 min -> floor(20 * 10 / 25) = 8 EXP, partial, streak does NOT advance
    const r1 = reportQuest(
      quests[0]!,
      { amount: 10, source: "timer" },
      profile,
      updatedHabits[0]!,
      new Date(2026, 11, 3, 10, 0, 0),
    );
    expect(r1.quest.status).toBe("partial");
    expect(r1.quest.expAwarded).toBe(8);
    expect(r1.expDelta).toBe(8);
    expect(r1.habit.streak.current).toBe(0);

    // Second session (increment mode): +10 min -> total 20 of 25 -> floor(20 * 20 / 25) = 16 -> delta 8
    const r2 = reportQuest(
      r1.quest,
      { amount: 10, source: "timer" },
      r1.profile,
      r1.habit,
      new Date(2026, 11, 3, 11, 0, 0),
      { mode: "increment" },
    );
    expect(r2.quest.status).toBe("partial");
    expect(r2.quest.reportedAmount).toBe(20);
    expect(r2.quest.expAwarded).toBe(16);
    expect(r2.expDelta).toBe(8);
    expect(r2.habit.streak.current).toBe(0);

    // Reporting a lower total never reduces EXP
    const rLower = reportQuest(
      r2.quest,
      { amount: 15, source: "honor" },
      r2.profile,
      r2.habit,
      new Date(2026, 11, 3, 11, 30, 0),
      { mode: "total" },
    );
    expect(rLower.expDelta).toBe(0);
    expect(rLower.quest.reportedAmount).toBe(20);
    expect(rLower.profile.lifetimeExp).toBe(16);

    // Final session: +5 min -> total 25 -> full clear (20 EXP), delta 4, streak advances to 1
    const r3 = reportQuest(
      rLower.quest,
      { amount: 5, source: "timer" },
      rLower.profile,
      rLower.habit,
      new Date(2026, 11, 3, 12, 0, 0),
      { mode: "increment" },
    );
    expect(r3.quest.status).toBe("cleared");
    expect(r3.quest.expAwarded).toBe(20);
    expect(r3.expDelta).toBe(4);
    expect(r3.profile.lifetimeExp).toBe(20);
    expect(r3.habit.streak.current).toBe(1);
    expect(r3.habit.streak.best).toBe(1);

    // Re-clearing a cleared quest is rejected
    expect(() =>
      reportQuest(
        r3.quest,
        { amount: 25, source: "honor" },
        r3.profile,
        r3.habit,
        new Date(2026, 11, 3, 13, 0, 0),
      ),
    ).toThrow(/already cleared/i);
  });

  it("detects rank promotions accurately", () => {
    const profile = { ...createProfile("Hunter", day1), lifetimeExp: 95 };
    const habit = createHabit(
      { name: "Check-in", measure: "checkin", target: 1, weight: "standard", physical: false },
      [],
      day1,
      "h1",
    );
    const { quests, updatedHabits } = lockDay([habit], [], day1);

    const result = reportQuest(
      quests[0]!,
      { amount: 1, source: "honor" },
      profile,
      updatedHabits[0]!,
      new Date(2026, 11, 3, 10, 0, 0),
    );

    expect(result.rankChanged).toBe(true);
    expect(result.previousRank).toBe("E");
    expect(result.newRank).toBe("D");
    expect(result.profile.lifetimeExp).toBe(105);
  });

  it("forbids reporting future quests and past quests (including across 04:00 rollover)", () => {
    const profile = createProfile("Hunter", day1);
    const habit = createHabit(
      { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
      [],
      day1,
      "h1",
    );
    const { quests, updatedHabits } = lockDay([habit], [], day1);
    const quest = quests[0]!;

    // Yesterday relative to quest (quest is in the future!)
    expect(() =>
      reportQuest(
        quest,
        { amount: 20, source: "honor" },
        profile,
        updatedHabits[0]!,
        new Date(2026, 11, 2, 12, 0, 0),
      ),
    ).toThrow(/future quest/i);

    // Late night at 03:30 AM next calendar day is STILL today (2026-12-03) -> ALLOWED!
    const lateNightResult = reportQuest(
      quest,
      { amount: 10, source: "honor" },
      profile,
      updatedHabits[0]!,
      new Date(2026, 11, 4, 3, 30, 0),
    );
    expect(lateNightResult.quest.status).toBe("partial");

    // 04:00 AM next calendar day rolls over to 2026-12-04 -> quest is now past -> FORBIDDEN!
    expect(() =>
      reportQuest(
        lateNightResult.quest,
        { amount: 20, source: "honor" },
        lateNightResult.profile,
        lateNightResult.habit,
        new Date(2026, 11, 4, 4, 0, 0),
      ),
    ).toThrow(/past quest/i);
  });
});
