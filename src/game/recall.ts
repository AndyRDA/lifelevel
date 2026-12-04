import { addDays, getDayKey, getWeekKey } from "./day";
import { getFullClearExp } from "./rank";
import { resolveQuest } from "./report";
import { advanceStreak, getStreakHealth } from "./streak";
import type { DayKey, Habit, LockedQuest, Profile, QuestResolution } from "./types";

/** Why `quest` cannot be recalled today, or null if it can. Unused recalls never bank up. */
function recallBlocker(quest: LockedQuest, profile: Profile, todayDayKey: DayKey): string | null {
  const weekKey = getWeekKey(todayDayKey);
  if (profile.lastRecallWeekKey === weekKey) {
    return `Weekly Recall has already been used for week ${weekKey}.`;
  }
  if (quest.dayKey !== addDays(todayDayKey, -1)) {
    return `Recall only applies to yesterday's quests, not ${quest.dayKey}.`;
  }
  if (quest.status === "cleared") {
    return `Quest "${quest.id}" is already cleared.`;
  }
  return null;
}

export function getRecallableQuests(
  profile: Profile,
  quests: readonly LockedQuest[],
  todayDayKey: DayKey,
): LockedQuest[] {
  return quests.filter((quest) => recallBlocker(quest, profile, todayDayKey) === null);
}

/** Spends this week's Recall to clear one of yesterday's unfinished quests for its remaining EXP. */
export function applyRecall(
  quest: LockedQuest,
  profile: Profile,
  habit: Habit,
  now: Date,
): QuestResolution {
  if (quest.habitId !== habit.id) {
    throw new Error(`Quest "${quest.id}" does not belong to habit "${habit.id}".`);
  }
  const todayDayKey = getDayKey(now);
  const blocker = recallBlocker(quest, profile, todayDayKey);
  if (blocker) {
    throw new Error(blocker);
  }

  const fullExp = getFullClearExp(quest.weight);
  const recalled: LockedQuest = {
    ...quest,
    status: "cleared",
    reportedAmount: Math.max(quest.reportedAmount, quest.target),
    expAwarded: fullExp,
    proofSource: "honor",
    recalled: true,
    completedAt: now.toISOString(),
  };
  return resolveQuest(
    recalled,
    { ...profile, lastRecallWeekKey: getWeekKey(todayDayKey) },
    advanceStreak(habit, quest.dayKey),
    fullExp - quest.expAwarded,
    getStreakHealth(habit.streak) === "fractured",
  );
}
