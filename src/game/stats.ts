import type { Habit, LockedQuest, MirroredStats } from "./types";

/**
 * Derives the three descriptive mirrored stats purely from quest history and habit streaks:
 * - `body`: total cleared quests marked physical
 * - `focus`: total cleared duration quests
 * - `will`: sum of best streaks achieved across all habits (including retired habits)
 *
 * Mirrored stats describe what the hunter has done; they are never spent or weight-inflated.
 */
export function calculateMirroredStats(
  habits: readonly Habit[],
  quests: readonly LockedQuest[],
): MirroredStats {
  let body = 0;
  let focus = 0;

  for (const quest of quests) {
    if (quest.status !== "cleared") {
      continue;
    }
    if (quest.physical) {
      body += 1;
    }
    if (quest.measure === "duration") {
      focus += 1;
    }
  }

  let will = 0;
  for (const habit of habits) {
    if (habit.streak.best > 0) {
      will += habit.streak.best;
    }
  }

  return { body, focus, will };
}
