import { describe, expect, it } from "vitest";
import { createHabit, lockDay } from "../game";
import {
  completeQuestTimer,
  getElapsedMinutes,
  getElapsedMs,
  getRemainingMs,
  startQuestTimer,
} from "./timer";

describe("timestamp-based duration timer", () => {
  const day1 = new Date(2026, 11, 3, 9, 0, 0);
  const durationHabit = createHabit(
    { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false },
    [],
    day1,
    "h-focus",
  );
  const countHabit = createHabit(
    { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
    [durationHabit],
    day1,
    "h-squats",
  );
  const { lockedQuests } = lockDay([durationHabit, countHabit], [], day1);
  const durationQuest = lockedQuests.find((q) => q.habitId === "h-focus")!;
  const countQuest = lockedQuests.find((q) => q.habitId === "h-squats")!;

  it("measures elapsed time from startedAt alone, so suspending the app never freezes it", () => {
    const startedAt = new Date(2026, 11, 3, 23, 50, 0, 0);
    const timer = startQuestTimer(durationQuest, startedAt);
    expect(timer).toEqual({
      questId: durationQuest.id,
      habitId: durationQuest.habitId,
      dayKey: durationQuest.dayKey,
      startedAt: startedAt.toISOString(),
    });

    const at24m59s = new Date(startedAt.getTime() + (24 * 60 + 59) * 1000);
    expect(getElapsedMs(timer, at24m59s)).toBe((24 * 60 + 59) * 1000);
    expect(getElapsedMinutes(timer, at24m59s)).toBe(24);
    expect(getRemainingMs(timer, durationQuest, at24m59s)).toBe(1000);
    expect(completeQuestTimer(timer, at24m59s)).toEqual({ amount: 24, source: "timer" });

    const at25m00s = new Date(startedAt.getTime() + 25 * 60 * 1000);
    expect(getElapsedMinutes(timer, at25m00s)).toBe(25);
    expect(getRemainingMs(timer, durationQuest, at25m00s)).toBe(0);
    expect(completeQuestTimer(timer, at25m00s)).toEqual({ amount: 25, source: "timer" });
  });

  it("counts minutes already logged when computing the remaining time", () => {
    const partialQuest = { ...durationQuest, status: "partial" as const, reportedAmount: 10 };
    const startedAt = new Date(2026, 11, 3, 14, 0, 0);
    const timer = startQuestTimer(partialQuest, startedAt);

    expect(getRemainingMs(timer, partialQuest, new Date(startedAt.getTime() + 10 * 60_000))).toBe(5 * 60_000);
    expect(getRemainingMs(timer, partialQuest, new Date(startedAt.getTime() + 15 * 60_000))).toBe(0);
  });

  it("returns null under one full minute and clamps a clock moved backwards to 0", () => {
    const startedAt = new Date(2026, 11, 3, 14, 0, 0);
    const timer = startQuestTimer(durationQuest, startedAt);

    expect(completeQuestTimer(timer, new Date(startedAt.getTime() + 45_000))).toBeNull();
    const beforeStart = new Date(startedAt.getTime() - 10_000);
    expect(getElapsedMs(timer, beforeStart)).toBe(0);
    expect(completeQuestTimer(timer, beforeStart)).toBeNull();
  });

  it("only starts on duration quests that are still open", () => {
    expect(() => startQuestTimer(countQuest, day1)).toThrow(/duration/i);
    expect(() => startQuestTimer({ ...durationQuest, status: "cleared" }, day1)).toThrow(/cleared/i);
  });
});
