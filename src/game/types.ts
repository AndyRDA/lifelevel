import type { ActiveTimer, ProofSource } from "../proof/types";

/**
 * Local calendar day identifier in "YYYY-MM-DD" format using the 04:00 local
 * rollover boundary (times between 00:00 and 03:59 belong to the previous day).
 */
export type DayKey = string;

/**
 * ISO week identifier in "YYYY-Www" format (Monday-start, derived from DayKey)
 * used to enforce the 1-per-week Recall allowance without banking unused weeks.
 */
export type WeekKey = string;

/** Maximum number of active habits allowed in the hunter's loadout. */
export const MAX_ACTIVE_HABITS = 3 as const;

/** Local hour (0–23) at which a LifeLevel day rolls over. */
export const DAY_ROLLOVER_HOUR = 4 as const;

/** Base EXP awarded for a Standard full clear (multiplied by weight). */
export const BASE_CLEAR_EXP = 10 as const;

/** Recovery quest target ratio after a single missed day (60%, rounded, min 1). */
export const RECOVERY_TARGET_RATIO = 0.6 as const;

/** Current JSON backup schema version. */
export const BACKUP_SCHEMA_VERSION = 1 as const;

export type HabitMeasure = "checkin" | "count" | "duration";

export type HabitWeight = "standard" | "hard" | "brutal";

export const WEIGHT_MULTIPLIERS: Readonly<Record<HabitWeight, number>> = {
  standard: 1,
  hard: 2,
  brutal: 3,
} as const;

export type HabitStatus = "active" | "retired";

export type StreakHealth = "intact" | "fractured" | "broken";

/**
 * Per-habit streak, fracture, and target step-down tracking.
 * - First missed day -> health becomes "fractured", next quest is a 60% recovery quest.
 * - Clearing recovery -> mends fracture, continues streak, awards full EXP.
 * - Second consecutive missed day -> streak breaks (current resets to 0),
 *   stepDownLevel increments for the following quest, and a one-line penalty notice is recorded.
 */
export interface HabitStreakState {
  /** Current consecutive clear count (held intact while fractured so recovery can mend it). */
  current: number;
  /** Longest streak achieved for this habit. */
  best: number;
  /** Current streak condition. */
  health: StreakHealth;
  /** Number of consecutive missed days evaluated before the current day (0, 1, 2+). */
  consecutiveMisses: number;
  /** Number of target step-downs currently in effect after a streak break (0 when none). */
  stepDownLevel: number;
  /** Most recent DayKey evaluated during day rollover for this habit, or null. */
  lastEvaluatedDayKey: DayKey | null;
  /** Most recent DayKey on which this habit was fully cleared (including recovery or Recall). */
  lastClearedDayKey: DayKey | null;
  /** One-line System penalty message emitted when a streak breaks, or null. */
  lastPenaltyNotice: string | null;
}

export interface Habit {
  id: string;
  name: string;
  measure: HabitMeasure;
  /** Daily target: 1 for checkin, positive integer for count, positive minutes for duration. */
  target: number;
  /** Optional unit label displayed next to count/duration targets (e.g. "pages", "reps", "min"). */
  unit?: string;
  weight: HabitWeight;
  /** Marks physical habits for Body mirrored stat and future camera/health proof attachment. */
  physical: boolean;
  /** Proof source configured for this habit (v1 uses "honor" or "timer"). */
  proofSource: ProofSource;
  status: HabitStatus;
  /** ISO-8601 timestamp when registered. */
  createdAt: string;
  /** ISO-8601 timestamp when retired from the active loadout, or null while active. */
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

export interface UpdateHabitInput {
  name?: string;
  target?: number;
  unit?: string;
  weight?: HabitWeight;
  physical?: boolean;
  proofSource?: ProofSource;
}

/** Singleton hunter profile created during Awakening. */
export interface Profile {
  /** Constant IndexedDB primary key for the single local hunter profile. */
  id: "hunter";
  name: string;
  /** ISO-8601 timestamp when the hunter awakened. */
  awakenedAt: string;
  /** Total accumulated EXP across all cleared, partial, and recalled quests. Never decreases. */
  lifetimeExp: number;
  /** ISO WeekKey when Recall was last spent, or null if never used. */
  lastRecallWeekKey: WeekKey | null;
  /** Most recent DayKey locked/opened for this hunter, or null before first lock. */
  lastActiveDayKey: DayKey | null;
}

export type QuestKind = "standard" | "recovery" | "step_down";

export type QuestStatus = "open" | "partial" | "cleared" | "missed";

/**
 * Immutable-target daily quest snapshot created when a day opens.
 * Editing a habit afterward affects future days, never today's locked target.
 */
export interface LockedQuest {
  /** Deterministic key: `${dayKey}:${habitId}` */
  id: string;
  dayKey: DayKey;
  habitId: string;
  /** Snapshotted habit display metadata at lock time. */
  habitName: string;
  measure: HabitMeasure;
  unit?: string;
  weight: HabitWeight;
  physical: boolean;
  /** Whether today's quest is normal, a 60% recovery quest, or stepped down after a streak break. */
  kind: QuestKind;
  /** The habit's configured target at lock time before recovery/step-down adjustment. */
  baseTarget: number;
  /** The locked daily target required to earn a full clear. */
  target: number;
  status: QuestStatus;
  /** Amount reported so far (0 while open). */
  reportedAmount: number;
  /** Total EXP awarded for this quest so far (0 while open/missed). */
  expAwarded: number;
  /** Verification source stored on partial/full clear or Recall; null while open/missed. */
  proofSource: ProofSource | null;
  /** True if resolved retroactively via weekly Recall. */
  recalled: boolean;
  /** Optional one-line System message attached to this quest (e.g. recovery or step-down penalty). */
  systemNotice: string | null;
  /** ISO-8601 timestamp when this quest snapshot was locked. */
  lockedAt: string;
  /** ISO-8601 timestamp when progress or completion was last recorded, or null. */
  completedAt: string | null;
}

export type RankCode = "E" | "D" | "C" | "B" | "A" | "S";

export type RankTitle =
  | "Awakened"
  | "Initiate"
  | "Disciple"
  | "Veteran"
  | "Elite"
  | "Sovereign";

export interface RankTier {
  readonly code: RankCode;
  readonly title: RankTitle;
  readonly minExp: number;
}

export const RANK_TIERS: readonly RankTier[] = [
  { code: "E", title: "Awakened", minExp: 0 },
  { code: "D", title: "Initiate", minExp: 100 },
  { code: "C", title: "Disciple", minExp: 400 },
  { code: "B", title: "Veteran", minExp: 1200 },
  { code: "A", title: "Elite", minExp: 3500 },
  { code: "S", title: "Sovereign", minExp: 9000 },
] as const;

export interface RankProgress {
  current: RankTier;
  next: RankTier | null;
  lifetimeExp: number;
  /** EXP accumulated above the current rank threshold. */
  expIntoRank: number;
  /** Remaining EXP needed for the next rank, or 0 at S rank. */
  expToNextRank: number;
  /** Normalized progress in [0, 1] toward the next rank (1 at S rank). */
  progress: number;
}

/**
 * Three descriptive stats mirrored purely from history (never spent or optimized):
 * - body: derived from physical habit completions
 * - focus: derived from duration habit completions
 * - will: derived from habit streaks
 */
export interface MirroredStats {
  body: number;
  focus: number;
  will: number;
}

/** Weekly Recall availability and eligible yesterday quests. */
export interface RecallEligibility {
  weekKey: WeekKey;
  availableThisWeek: boolean;
  yesterdayDayKey: DayKey;
  eligibleQuestIds: string[];
}

/** Timing metadata for the current day and next 04:00 local dawn. */
export interface DawnInfo {
  currentDayKey: DayKey;
  nextDawnAt: Date;
  msUntilNextDawn: number;
}

/** Output of locking today's quests and rolling over any prior open days. */
export interface LockDayResult {
  dayKey: DayKey;
  quests: LockedQuest[];
  updatedHabits: Habit[];
  rolledOverQuests: LockedQuest[];
  notices: string[];
}

/** Output of reporting progress against a locked quest. */
export interface ReportQuestResult {
  quest: LockedQuest;
  profile: Profile;
  habit: Habit;
  expDelta: number;
  rankChanged: boolean;
  previousRank: RankCode;
  newRank: RankCode;
  mendedFracture: boolean;
}

/** Output of applying weekly Recall to one of yesterday's unfinished quests. */
export interface RecallResult {
  quest: LockedQuest;
  profile: Profile;
  habit: Habit;
  expDelta: number;
  rankChanged: boolean;
  previousRank: RankCode;
  newRank: RankCode;
}

/** Versioned JSON backup payload for full export and restore. */
export interface BackupPayload {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  app: "LifeLevel";
  /** ISO-8601 timestamp when the backup was exported. */
  exportedAt: string;
  profile: Profile | null;
  habits: Habit[];
  quests: LockedQuest[];
  activeTimers?: ActiveTimer[];
}
