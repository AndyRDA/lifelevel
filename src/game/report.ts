import type { Proof } from "../proof/types";
import { compareDayKeys, getDayKey } from "./day";
import { calculatePartialExp, getFullClearExp, getRankForExp } from "./rank";
import type { Habit, LockedQuest, Profile, ReportQuestResult } from "./types";

export type ReportAmountMode = "total" | "increment";

export interface ReportQuestOptions {
  /**
   * - `"total"` (default): `proof.amount` is the total progress done today.
   * - `"increment"`: `proof.amount` is added on top of `quest.reportedAmount`.
   */
  mode?: ReportAmountMode;
}

/**
 * Reports progress against one of today's locked quests.
 *
 * Rules enforced:
 * - Only quests for today (`getDayKey(now)`) may be reported; future and past days are rejected.
 * - Already-cleared or missed quests cannot be reported again.
 * - Full clear awards full EXP (`10 * weight`) even on recovery or step-down quests.
 * - Partial clear awards proportional EXP (min 1, strictly less than full EXP) and does NOT advance streak.
 * - Subsequent reports on the same day award only the delta EXP and never exceed full-clear EXP.
 * - Clearing a recovery quest mends the streak fracture and continues the streak.
 */
export function reportQuest(
  quest: LockedQuest,
  proof: Proof,
  profile: Profile,
  habit: Habit,
  now: Date,
  options: ReportQuestOptions = {},
): ReportQuestResult {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to reportQuest.");
  }

  if (quest.habitId !== habit.id) {
    throw new Error(
      `Quest "${quest.id}" belongs to habit "${quest.habitId}", not "${habit.id}".`,
    );
  }

  const todayDayKey = getDayKey(now);
  const dayComparison = compareDayKeys(quest.dayKey, todayDayKey);
  if (dayComparison > 0) {
    throw new Error(`Cannot report a future quest (${quest.dayKey} > ${todayDayKey}).`);
  }
  if (dayComparison < 0) {
    throw new Error(
      `Cannot report a past quest (${quest.dayKey} < ${todayDayKey}). Use Recall for yesterday's unfinished quest.`,
    );
  }

  if (quest.status === "cleared") {
    throw new Error(`Quest "${quest.id}" is already cleared and cannot be re-cleared.`);
  }
  if (quest.status === "missed") {
    throw new Error(`Quest "${quest.id}" is marked missed and cannot be reported directly.`);
  }

  if (!Number.isFinite(proof.amount) || proof.amount <= 0) {
    throw new Error("Reported proof amount must be a positive number.");
  }

  if (quest.measure === "checkin" && proof.amount < 1) {
    throw new Error("Check-in quests require full confirmation (amount >= 1).");
  }

  const mode = options.mode ?? "total";
  const rawNewAmount =
    mode === "increment" ? quest.reportedAmount + proof.amount : proof.amount;
  const reportedAmount = Math.max(quest.reportedAmount, rawNewAmount);

  const fullExp = getFullClearExp(quest.weight);
  const isFullClear = reportedAmount >= quest.target;
  const targetTotalExp = isFullClear
    ? fullExp
    : calculatePartialExp(reportedAmount, quest.target, quest.weight);

  const nextExpAwarded = Math.min(fullExp, Math.max(quest.expAwarded, targetTotalExp));
  const expDelta = nextExpAwarded - quest.expAwarded;

  const previousRank = getRankForExp(profile.lifetimeExp).code;
  const nextLifetimeExp = profile.lifetimeExp + expDelta;
  const newRank = getRankForExp(nextLifetimeExp).code;
  const rankChanged = newRank !== previousRank;

  const mendedFracture = isFullClear && habit.streak.health === "fractured";

  const updatedQuest: LockedQuest = {
    ...quest,
    status: isFullClear ? "cleared" : "partial",
    reportedAmount,
    expAwarded: nextExpAwarded,
    proofSource: proof.source,
    completedAt: now.toISOString(),
  };

  const updatedProfile: Profile = {
    ...profile,
    lifetimeExp: nextLifetimeExp,
    lastActiveDayKey:
      profile.lastActiveDayKey && compareDayKeys(profile.lastActiveDayKey, quest.dayKey) > 0
        ? profile.lastActiveDayKey
        : quest.dayKey,
  };

  let updatedHabit: Habit;
  if (isFullClear) {
    const nextCurrent = habit.streak.current + 1;
    const nextBest = Math.max(habit.streak.best, nextCurrent);
    const nextStepDownLevel =
      quest.kind === "step_down"
        ? Math.max(0, habit.streak.stepDownLevel - 1)
        : habit.streak.stepDownLevel;

    updatedHabit = {
      ...habit,
      streak: {
        ...habit.streak,
        current: nextCurrent,
        best: nextBest,
        health: "intact",
        consecutiveMisses: 0,
        stepDownLevel: nextStepDownLevel,
        lastClearedDayKey: quest.dayKey,
        lastEvaluatedDayKey: quest.dayKey,
        lastPenaltyNotice: null,
      },
    };
  } else {
    // Partial clear does not advance streak or mend a fracture.
    updatedHabit = {
      ...habit,
      streak: { ...habit.streak },
    };
  }

  return {
    quest: updatedQuest,
    profile: updatedProfile,
    habit: updatedHabit,
    expDelta,
    rankChanged,
    previousRank,
    newRank,
    mendedFracture,
  };
}
