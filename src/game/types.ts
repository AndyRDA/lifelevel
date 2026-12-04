/** "YYYY-MM-DD" with the 04:00 local rollover; zero-padded, so string order is day order. */
export type DayKey = string;

/** ISO week "YYYY-Www" (Monday start), used for the once-a-week Recall. */
export type WeekKey = string;

export const MAX_ACTIVE_HABITS = 3;
export const DAY_ROLLOVER_HOUR = 4;
export const BASE_CLEAR_EXP = 10;
export const RECOVERY_TARGET_RATIO = 0.6;
export const STEP_DOWN_RATIO = 0.2;

export const HABIT_MEASURES = ["checkin", "count", "duration"] as const;
export type HabitMeasure = (typeof HABIT_MEASURES)[number];

export const HABIT_WEIGHTS = ["standard", "hard", "brutal"] as const;
export type HabitWeight = (typeof HABIT_WEIGHTS)[number];

export const WEIGHT_MULTIPLIERS: Readonly<Record<HabitWeight, number>> = {
  standard: 1,
  hard: 2,
  brutal: 3,
};

export const HABIT_STATUSES = ["active", "retired"] as const;
export type HabitStatus = (typeof HABIT_STATUSES)[number];

export const QUEST_KINDS = ["standard", "recovery", "step_down"] as const;
export type QuestKind = (typeof QUEST_KINDS)[number];

export const QUEST_STATUSES = ["open", "partial", "cleared", "missed"] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

/** v1 ships honor and timer; camera and health attach later through `ProofProvider`. */
export const PROOF_SOURCES = ["honor", "timer", "camera", "health"] as const;
export type ProofSource = (typeof PROOF_SOURCES)[number];

export interface Proof {
  amount: number;
  source: ProofSource;
}

/** Derived from `consecutiveMisses`: 0 intact, 1 fractured, 2+ broken. */
export type StreakHealth = "intact" | "fractured" | "broken";

export interface HabitStreakState {
  /** Held while fractured so a recovery clear can continue it; reset to 0 on a break. */
  current: number;
  best: number;
  consecutiveMisses: number;
  /** Target steps in effect while broken; each full clear pays one step back. */
  stepDownLevel: number;
  lastEvaluatedDayKey: DayKey | null;
}

export interface Habit {
  id: string;
  name: string;
  measure: HabitMeasure;
  /** 1 for check-in, otherwise a count or minutes. */
  target: number;
  unit?: string;
  weight: HabitWeight;
  physical: boolean;
  proofSource: ProofSource;
  status: HabitStatus;
  createdAt: string;
  retiredAt: string | null;
  streak: HabitStreakState;
}

export interface NewHabitInput {
  name: string;
  measure: HabitMeasure;
  target: number;
  unit?: string;
  weight: HabitWeight;
  physical: boolean;
  proofSource?: ProofSource;
}

export type UpdateHabitInput = Partial<Omit<NewHabitInput, "measure">>;

export interface Profile {
  id: "hunter";
  name: string;
  awakenedAt: string;
  /** Never decreases. */
  lifetimeExp: number;
  lastRecallWeekKey: WeekKey | null;
}

/** Today's snapshot of a habit; editing the habit later changes tomorrow, never this quest. */
export interface LockedQuest {
  /** `${dayKey}:${habitId}` */
  id: string;
  dayKey: DayKey;
  habitId: string;
  habitName: string;
  measure: HabitMeasure;
  unit?: string;
  weight: HabitWeight;
  physical: boolean;
  kind: QuestKind;
  /** The habit's target before recovery or step-down adjustment. */
  baseTarget: number;
  target: number;
  status: QuestStatus;
  reportedAmount: number;
  expAwarded: number;
  proofSource: ProofSource | null;
  recalled: boolean;
  lockedAt: string;
  completedAt: string | null;
}

/** A running duration timer; elapsed time is derived from `startedAt`, so closing the app never pauses it. */
export interface ActiveTimer {
  questId: string;
  habitId: string;
  dayKey: DayKey;
  startedAt: string;
}

export interface RankTier {
  readonly code: "E" | "D" | "C" | "B" | "A" | "S";
  readonly title: string;
  readonly minExp: number;
}

export const RANK_TIERS: readonly RankTier[] = [
  { code: "E", title: "Awakened", minExp: 0 },
  { code: "D", title: "Initiate", minExp: 100 },
  { code: "C", title: "Disciple", minExp: 400 },
  { code: "B", title: "Veteran", minExp: 1200 },
  { code: "A", title: "Elite", minExp: 3500 },
  { code: "S", title: "Sovereign", minExp: 9000 },
];

/** The outcome of resolving a quest by report or by Recall. */
export interface QuestResolution {
  quest: LockedQuest;
  profile: Profile;
  habit: Habit;
  expDelta: number;
  previousRank: RankTier;
  rank: RankTier;
  mendedFracture: boolean;
}
