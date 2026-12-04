import { addDays, diffDayKeys, getDayKey } from "./day";
import { getStreakHealth } from "./streak";
import {
  RECOVERY_TARGET_RATIO,
  STEP_DOWN_RATIO,
  type DayKey,
  type Habit,
  type LockedQuest,
  type QuestKind,
} from "./types";

export function makeQuestId(dayKey: DayKey, habitId: string): string {
  return `${dayKey}:${habitId}`;
}

export function computeRecoveryTarget(baseTarget: number): number {
  return Math.max(1, Math.round(baseTarget * RECOVERY_TARGET_RATIO));
}

export function computeStepDownTarget(baseTarget: number, stepDownLevel: number): number {
  const stepSize = Math.max(1, Math.round(baseTarget * STEP_DOWN_RATIO));
  return Math.max(1, baseTarget - stepSize * stepDownLevel);
}

/** Applies every not-yet-evaluated day before today to the habit's streak. */
function evaluateMissedDays(
  habit: Habit,
  todayDayKey: DayKey,
  questsById: ReadonlyMap<string, LockedQuest>,
): Habit {
  const startDayKey =
    habit.streak.lastEvaluatedDayKey === null
      ? getDayKey(new Date(habit.createdAt))
      : addDays(habit.streak.lastEvaluatedDayKey, 1);
  const dayCount = diffDayKeys(startDayKey, todayDayKey);
  if (dayCount <= 0) {
    return habit;
  }

  const streak = { ...habit.streak };
  for (let offset = 0; offset < dayCount; offset += 1) {
    const dayKey = addDays(startDayKey, offset);
    const quest = questsById.get(makeQuestId(dayKey, habit.id));
    // A partial clear holds the streak, except on a recovery quest, where it fails recovery.
    const held =
      quest?.status === "cleared" || (quest?.status === "partial" && quest.kind !== "recovery");

    if (!held) {
      streak.consecutiveMisses += 1;
      if (streak.consecutiveMisses >= 2) {
        streak.current = 0;
        // Every missed day after the break steps down once more, app opened or not,
        // until the stepped target reaches the floor of 1.
        if (computeStepDownTarget(habit.target, streak.stepDownLevel) > 1) {
          streak.stepDownLevel += 1;
        }
      }
    }
    streak.lastEvaluatedDayKey = dayKey;
  }
  return { ...habit, streak };
}

function createQuest(habit: Habit, dayKey: DayKey, now: Date): LockedQuest {
  const health = getStreakHealth(habit.streak);
  const kind: QuestKind =
    health === "fractured" ? "recovery" : health === "broken" ? "step_down" : "standard";
  const target =
    kind === "recovery"
      ? computeRecoveryTarget(habit.target)
      : kind === "step_down"
        ? computeStepDownTarget(habit.target, habit.streak.stepDownLevel)
        : habit.target;

  return {
    id: makeQuestId(dayKey, habit.id),
    dayKey,
    habitId: habit.id,
    habitName: habit.name,
    measure: habit.measure,
    unit: habit.unit,
    weight: habit.weight,
    physical: habit.physical,
    kind,
    baseTarget: habit.target,
    target,
    status: "open",
    reportedAmount: 0,
    expAwarded: 0,
    proofSource: null,
    recalled: false,
    lockedAt: now.toISOString(),
    completedAt: null,
  };
}

export interface LockDayResult {
  dayKey: DayKey;
  /** Same order as the input; habits that needed no evaluation keep their identity. */
  habits: Habit[];
  lockedQuests: LockedQuest[];
  missedQuests: LockedQuest[];
}

/**
 * Rolls earlier open quests over to missed and locks today's quest for each active habit.
 * A quest already locked today is never touched, so calling this again the same day is a no-op.
 */
export function lockDay(
  habits: readonly Habit[],
  quests: readonly LockedQuest[],
  now: Date,
): LockDayResult {
  const dayKey = getDayKey(now);
  const questsById = new Map<string, LockedQuest>();
  const missedQuests: LockedQuest[] = [];
  for (const quest of quests) {
    if (quest.status === "open" && quest.dayKey < dayKey) {
      const missed: LockedQuest = { ...quest, status: "missed" };
      missedQuests.push(missed);
      questsById.set(missed.id, missed);
    } else {
      questsById.set(quest.id, quest);
    }
  }

  const lockedQuests: LockedQuest[] = [];
  const nextHabits = habits.map((habit) => {
    if (habit.status !== "active" || questsById.has(makeQuestId(dayKey, habit.id))) {
      return habit;
    }
    const evaluated = evaluateMissedDays(habit, dayKey, questsById);
    lockedQuests.push(createQuest(evaluated, dayKey, now));
    return evaluated;
  });

  return { dayKey, habits: nextHabits, lockedQuests, missedQuests };
}

export function isDaySatisfied(todayQuests: readonly LockedQuest[]): boolean {
  return todayQuests.length > 0 && todayQuests.every((quest) => quest.status === "cleared");
}
