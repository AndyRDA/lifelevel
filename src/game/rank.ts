import {
  BASE_CLEAR_EXP,
  RANK_TIERS,
  WEIGHT_MULTIPLIERS,
  type HabitWeight,
  type RankProgress,
  type RankTier,
} from "./types";

/**
 * Full-clear EXP for a quest of the given weight: 10 * weight multiplier
 * (Standard = 10, Hard = 20, Brutal = 30).
 */
export function getFullClearExp(weight: HabitWeight): number {
  return BASE_CLEAR_EXP * WEIGHT_MULTIPLIERS[weight];
}

/**
 * Proportional EXP for a partial clear: `floor(fullExp * amount / target)`,
 * clamped to `[1, fullExp - 1]` for any `0 < amount < target`.
 * Returns 0 when `amount <= 0` or `target <= 0`, and `fullExp` if `amount >= target`.
 */
export function calculatePartialExp(
  amount: number,
  target: number,
  weight: HabitWeight,
): number {
  if (!Number.isFinite(amount) || !Number.isFinite(target) || amount <= 0 || target <= 0) {
    return 0;
  }

  const fullExp = getFullClearExp(weight);
  if (amount >= target) {
    return fullExp;
  }

  const raw = Math.floor((fullExp * amount) / target);
  return Math.min(fullExp - 1, Math.max(1, raw));
}

/**
 * Calculates total EXP earned for a given reported amount against a locked target.
 * Inflating `amount` past `target` never awards more than the full-clear EXP.
 */
export function calculateQuestExp(
  amount: number,
  target: number,
  weight: HabitWeight,
): number {
  if (!Number.isFinite(amount) || !Number.isFinite(target) || amount <= 0 || target <= 0) {
    return 0;
  }

  const fullExp = getFullClearExp(weight);
  if (amount >= target) {
    return fullExp;
  }

  return calculatePartialExp(amount, target, weight);
}

/**
 * Returns the rank tier corresponding to the hunter's lifetime EXP.
 * Rank is strictly a function of lifetime EXP and never drops below E Awakened.
 */
export function getRankForExp(lifetimeExp: number): RankTier {
  const safeExp = Number.isFinite(lifetimeExp) ? Math.max(0, lifetimeExp) : 0;

  for (let i = RANK_TIERS.length - 1; i >= 0; i -= 1) {
    const tier = RANK_TIERS[i];
    if (tier && safeExp >= tier.minExp) {
      return tier;
    }
  }

  // RANK_TIERS is non-empty and starts at minExp 0.
  return RANK_TIERS[0] as RankTier;
}

/**
 * Computes detailed rank progression metrics for display in the Status Window.
 */
export function getRankProgress(lifetimeExp: number): RankProgress {
  const safeExp = Number.isFinite(lifetimeExp) ? Math.max(0, lifetimeExp) : 0;

  let currentIndex = 0;
  for (let i = RANK_TIERS.length - 1; i >= 0; i -= 1) {
    const tier = RANK_TIERS[i];
    if (tier && safeExp >= tier.minExp) {
      currentIndex = i;
      break;
    }
  }

  const current = RANK_TIERS[currentIndex] as RankTier;
  const next = currentIndex + 1 < RANK_TIERS.length ? (RANK_TIERS[currentIndex + 1] ?? null) : null;

  if (!next) {
    return {
      current,
      next: null,
      lifetimeExp: safeExp,
      expIntoRank: safeExp - current.minExp,
      expToNextRank: 0,
      progress: 1,
    };
  }

  const span = next.minExp - current.minExp;
  const expIntoRank = safeExp - current.minExp;
  const expToNextRank = Math.max(0, next.minExp - safeExp);
  const progress = span > 0 ? Math.min(1, Math.max(0, expIntoRank / span)) : 1;

  return {
    current,
    next,
    lifetimeExp: safeExp,
    expIntoRank,
    expToNextRank,
    progress,
  };
}
