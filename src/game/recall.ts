import { compareDayKeys, getDayKey, getPreviousDayKey, getWeekKey } from "./day";
import { getFullClearExp, getRankForExp } from "./rank";
import type {
  Habit,
  LockedQuest,
  Profile,
  RecallEligibility,
  RecallResult,
} from "./types";

/**
 * Determines whether Weekly Recall is available for the current ISO week and which
 * of yesterday's unfinished quests are eligible.
 * Unused recalls never bank up across weeks.
 */
export function getRecallEligibility(
  profile: Profile,
  quests: readonly LockedQuest[],
  now: Date,
): RecallEligibility {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to getRecallEligibility.");
  }

  const todayDayKey = getDayKey(now);
  const weekKey = getWeekKey(todayDayKey);
  const yesterdayDayKey = getPreviousDayKey(todayDayKey);
  const availableThisWeek = profile.lastRecallWeekKey !== weekKey;

  const eligibleQuestIds = availableThisWeek
    ? quests
        .filter((quest) => quest.dayKey === yesterdayDayKey && quest.status !== "cleared")
        .map((quest) => quest.id)
    : [];

  return {
    weekKey,
    availableThisWeek,
    yesterdayDayKey,
    eligibleQuestIds,
  };
}

/**
 * Spends this ISO week's single Recall allowance to mark one of yesterday's unfinished
 * quests (`open`, `missed`, or `partial`) as cleared.
 *
 * - Awards only the remaining delta EXP up to the quest's full-clear EXP.
 * - Mends any streak fracture caused by missing yesterday and advances the habit's streak.
 * - Records `profile.lastRecallWeekKey = weekKey` so Recall cannot be used again this week.
 */
export function applyRecall(
  quest: LockedQuest,
  profile: Profile,
  habit: Habit,
  now: Date,
): RecallResult {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to applyRecall.");
  }

  if (quest.habitId !== habit.id) {
    throw new Error(
      `Quest "${quest.id}" belongs to habit "${quest.habitId}", not "${habit.id}".`,
    );
  }

  const todayDayKey = getDayKey(now);
  const weekKey = getWeekKey(todayDayKey);
  const yesterdayDayKey = getPreviousDayKey(todayDayKey);

  if (profile.lastRecallWeekKey === weekKey) {
    throw new Error(`Weekly Recall has already been used for week ${weekKey}.`);
  }

  if (quest.dayKey !== yesterdayDayKey) {
    throw new Error(
      `Recall can only be applied to yesterday's quest (${yesterdayDayKey}), not ${quest.dayKey}.`,
    );
  }

  if (quest.status === "cleared") {
    throw new Error(`Quest "${quest.id}" is already cleared.`);
  }

  const fullExp = getFullClearExp(quest.weight);
  const expDelta = Math.max(0, fullExp - quest.expAwarded);

  const previousRank = getRankForExp(profile.lifetimeExp).code;
  const nextLifetimeExp = profile.lifetimeExp + expDelta;
  const newRank = getRankForExp(nextLifetimeExp).code;
  const rankChanged = newRank !== previousRank;

  const updatedQuest: LockedQuest = {
    ...quest,
    status: "cleared",
    reportedAmount: Math.max(quest.reportedAmount, quest.target),
    expAwarded: fullExp,
    proofSource: "honor",
    recalled: true,
    completedAt: now.toISOString(),
  };

  const updatedProfile: Profile = {
    ...profile,
    lifetimeExp: nextLifetimeExp,
    lastRecallWeekKey: weekKey,
  };

  const nextCurrent = habit.streak.current + 1;
  const nextBest = Math.max(habit.streak.best, nextCurrent);
  const nextStepDownLevel =
    habit.streak.health === "broken"
      ? Math.max(0, habit.streak.stepDownLevel - 1)
      : habit.streak.stepDownLevel;

  const nextLastClearedDayKey =
    habit.streak.lastClearedDayKey &&
    compareDayKeys(habit.streak.lastClearedDayKey, yesterdayDayKey) > 0
      ? habit.streak.lastClearedDayKey
      : yesterdayDayKey;

  const nextLastEvaluatedDayKey =
    habit.streak.lastEvaluatedDayKey &&
    compareDayKeys(habit.streak.lastEvaluatedDayKey, yesterdayDayKey) > 0
      ? habit.streak.lastEvaluatedDayKey
      : yesterdayDayKey;

  const updatedHabit: Habit = {
    ...habit,
    streak: {
      ...habit.streak,
      current: nextCurrent,
      best: nextBest,
      health: "intact",
      consecutiveMisses: 0,
      stepDownLevel: nextStepDownLevel,
      lastClearedDayKey: nextLastClearedDayKey,
      lastEvaluatedDayKey: nextLastEvaluatedDayKey,
      lastPenaltyNotice: null,
    },
  };

  return {
    quest: updatedQuest,
    profile: updatedProfile,
    habit: updatedHabit,
    expDelta,
    rankChanged,
    previousRank,
    newRank,
  };
}
