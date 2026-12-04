import type { DayKey, Habit, HabitStreakState, StreakHealth } from "./types";

export function createInitialStreak(): HabitStreakState {
  return {
    current: 0,
    best: 0,
    consecutiveMisses: 0,
    stepDownLevel: 0,
    lastEvaluatedDayKey: null,
  };
}

export function getStreakHealth(streak: HabitStreakState): StreakHealth {
  if (streak.consecutiveMisses === 0) return "intact";
  return streak.consecutiveMisses === 1 ? "fractured" : "broken";
}

/** A full clear (reported or recalled) on `dayKey`: mends any fracture or break and pays back one step-down. */
export function advanceStreak(habit: Habit, dayKey: DayKey): Habit {
  const { streak } = habit;
  const current = streak.current + 1;
  const lastEvaluated = streak.lastEvaluatedDayKey;
  return {
    ...habit,
    streak: {
      current,
      best: Math.max(streak.best, current),
      consecutiveMisses: 0,
      stepDownLevel: Math.max(0, streak.stepDownLevel - 1),
      lastEvaluatedDayKey: lastEvaluated !== null && lastEvaluated > dayKey ? lastEvaluated : dayKey,
    },
  };
}
