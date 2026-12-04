import {
  BASE_CLEAR_EXP,
  RANK_TIERS,
  WEIGHT_MULTIPLIERS,
  type HabitWeight,
  type RankTier,
} from "./types";

export function getFullClearExp(weight: HabitWeight): number {
  return BASE_CLEAR_EXP * WEIGHT_MULTIPLIERS[weight];
}

/**
 * Full EXP once `amount` reaches `target`; below that, proportional EXP clamped to
 * [1, full - 1], so reporting more than the target never pays more than a clear.
 */
export function calculateQuestExp(amount: number, target: number, weight: HabitWeight): number {
  if (!Number.isFinite(amount) || amount <= 0 || target <= 0) {
    return 0;
  }
  const fullExp = getFullClearExp(weight);
  if (amount >= target) {
    return fullExp;
  }
  return Math.min(fullExp - 1, Math.max(1, Math.floor((fullExp * amount) / target)));
}

function rankIndexForExp(lifetimeExp: number): number {
  const index = RANK_TIERS.findLastIndex((tier) => lifetimeExp >= tier.minExp);
  return Math.max(0, index);
}

export function getRankForExp(lifetimeExp: number): RankTier {
  return RANK_TIERS[rankIndexForExp(lifetimeExp)]!;
}

export interface RankProgress {
  current: RankTier;
  next: RankTier | null;
  lifetimeExp: number;
  expIntoRank: number;
  /** 0 at the top rank. */
  expToNextRank: number;
  /** 0–1 toward the next rank; 1 at the top rank. */
  progress: number;
}

export function getRankProgress(rawExp: number): RankProgress {
  const lifetimeExp = Math.max(0, rawExp);
  const index = rankIndexForExp(lifetimeExp);
  const current = RANK_TIERS[index]!;
  const next = RANK_TIERS[index + 1] ?? null;
  const expIntoRank = lifetimeExp - current.minExp;
  if (!next) {
    return { current, next, lifetimeExp, expIntoRank, expToNextRank: 0, progress: 1 };
  }
  const span = next.minExp - current.minExp;
  return {
    current,
    next,
    lifetimeExp,
    expIntoRank,
    expToNextRank: next.minExp - lifetimeExp,
    progress: expIntoRank / span,
  };
}
