import { getDayKey } from "./day";
import { calculateQuestExp, getRankForExp } from "./rank";
import { advanceStreak, getStreakHealth } from "./streak";
import type { Habit, LockedQuest, Profile, Proof, QuestResolution } from "./types";

/** `total`: the amount is today's running total. `increment`: it adds to what is already logged. */
export type ReportMode = "total" | "increment";

export interface ReportOutcome {
  total: number;
  isFullClear: boolean;
  expDelta: number;
  mendsFracture: boolean;
}

/** What reporting `amount` would do, or null when it would record no new progress. */
export function previewReport(
  quest: LockedQuest,
  habit: Habit,
  amount: number,
  mode: ReportMode,
): ReportOutcome | null {
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  const total = mode === "increment" ? quest.reportedAmount + amount : amount;
  if (total <= quest.reportedAmount) {
    return null;
  }
  const isFullClear = total >= quest.target;
  return {
    total,
    isFullClear,
    expDelta: calculateQuestExp(total, quest.target, quest.weight) - quest.expAwarded,
    mendsFracture: isFullClear && getStreakHealth(habit.streak) === "fractured",
  };
}

export function resolveQuest(
  quest: LockedQuest,
  profile: Profile,
  habit: Habit,
  expDelta: number,
  mendedFracture: boolean,
): QuestResolution {
  const nextProfile = { ...profile, lifetimeExp: profile.lifetimeExp + expDelta };
  return {
    quest,
    profile: nextProfile,
    habit,
    expDelta,
    previousRank: getRankForExp(profile.lifetimeExp),
    rank: getRankForExp(nextProfile.lifetimeExp),
    mendedFracture,
  };
}

/**
 * Today's open/partial quests clear normally. Cleared count/duration quests may log extra
 * amounts the same day (EXP stays capped at a full clear). Yesterday's go through Recall.
 */
export function reportQuest(
  quest: LockedQuest,
  proof: Proof,
  profile: Profile,
  habit: Habit,
  now: Date,
  mode: ReportMode = "total",
): QuestResolution {
  if (quest.habitId !== habit.id) {
    throw new Error(`Quest "${quest.id}" does not belong to habit "${habit.id}".`);
  }
  const todayDayKey = getDayKey(now);
  if (quest.dayKey > todayDayKey) {
    throw new Error(`Cannot report a future quest (${quest.dayKey}).`);
  }
  if (quest.dayKey < todayDayKey) {
    throw new Error(`Cannot report a past quest (${quest.dayKey}). Use Recall for yesterday's.`);
  }
  if (quest.status === "missed") {
    throw new Error(`Quest "${quest.id}" is already missed.`);
  }
  if (quest.status === "cleared" && quest.measure === "checkin") {
    throw new Error(`Check-in "${quest.habitName}" is already sealed for today.`);
  }

  const outcome = previewReport(quest, habit, proof.amount, mode);
  if (!outcome) {
    throw new Error(
      quest.reportedAmount > 0
        ? `Report a total above the ${quest.reportedAmount} already logged today.`
        : "Reported amount must be a positive number.",
    );
  }

  const becomingClear = outcome.isFullClear && quest.status !== "cleared";
  const reported: LockedQuest = {
    ...quest,
    status: outcome.isFullClear ? "cleared" : "partial",
    reportedAmount: outcome.total,
    expAwarded: quest.expAwarded + outcome.expDelta,
    proofSource: proof.source,
    completedAt: now.toISOString(),
  };
  const nextHabit = becomingClear ? advanceStreak(habit, quest.dayKey) : habit;
  return resolveQuest(
    reported,
    profile,
    nextHabit,
    outcome.expDelta,
    becomingClear && outcome.mendsFracture,
  );
}
