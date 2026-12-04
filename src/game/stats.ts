import type { Habit, LockedQuest } from "./types";

/** Descriptive only: Body counts physical clears, Focus duration clears, Will the best streaks. */
export interface MirroredStats {
  body: number;
  focus: number;
  will: number;
}

export function calculateMirroredStats(
  habits: readonly Habit[],
  quests: readonly LockedQuest[],
): MirroredStats {
  const cleared = quests.filter((quest) => quest.status === "cleared");
  return {
    body: cleared.filter((quest) => quest.physical).length,
    focus: cleared.filter((quest) => quest.measure === "duration").length,
    will: habits.reduce((sum, habit) => sum + habit.streak.best, 0),
  };
}
