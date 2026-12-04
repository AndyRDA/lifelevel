import {
  addDays,
  compareDayKeys,
  diffDayKeys,
  getDayKey,
  getNextDayKey,
  getPreviousDayKey,
} from "./day";
import {
  RECOVERY_TARGET_RATIO,
  type DayKey,
  type Habit,
  type HabitMeasure,
  type HabitStreakState,
  type LockDayResult,
  type LockedQuest,
  type QuestKind,
} from "./types";

/**
 * Builds the deterministic `LockedQuest.id` for a `(dayKey, habitId)` pair.
 */
export function makeQuestId(dayKey: DayKey, habitId: string): string {
  return `${dayKey}:${habitId}`;
}

/**
 * Computes the 60% recovery target (rounded, minimum 1) after a single missed day.
 */
export function computeRecoveryTarget(baseTarget: number, measure: HabitMeasure): number {
  if (measure === "checkin" || baseTarget <= 1) {
    return 1;
  }
  return Math.max(1, Math.round(baseTarget * RECOVERY_TARGET_RATIO));
}

/**
 * Computes the stepped-down target after a streak break (each step drops by 20% of
 * `baseTarget`, at least 1 per step, floored at 1).
 */
export function computeStepDownTarget(
  baseTarget: number,
  stepDownLevel: number,
  measure: HabitMeasure,
): number {
  if (measure === "checkin" || baseTarget <= 1 || stepDownLevel <= 0) {
    return Math.max(1, Math.round(baseTarget));
  }

  const stepSize = Math.max(1, Math.round(baseTarget * 0.2));
  return Math.max(1, Math.round(baseTarget) - stepSize * stepDownLevel);
}

function formatTargetWithUnit(target: number, measure: HabitMeasure, unit?: string): string {
  if (measure === "checkin") {
    return "check-in";
  }
  if (unit) {
    return `${target} ${unit}`;
  }
  if (measure === "duration") {
    return `${target} min`;
  }
  return `${target}`;
}

/**
 * Builds the concise 1-line System penalty notice emitted when a streak breaks.
 */
export function formatStreakBreakNotice(
  habitName: string,
  steppedTarget: number,
  measure: HabitMeasure,
  unit?: string,
): string {
  if (measure === "checkin") {
    return `Streak broken on "${habitName}". Next quest resets to a fresh start; rank holds.`;
  }
  return `Streak broken on "${habitName}". Target stepped down to ${formatTargetWithUnit(steppedTarget, measure, unit)}; rank holds.`;
}

function formatRecoveryNotice(
  habitName: string,
  recoveryTarget: number,
  measure: HabitMeasure,
  unit?: string,
): string {
  if (measure === "checkin") {
    return `Streak fractured on "${habitName}". Clear this recovery quest to mend it for full EXP.`;
  }
  return `Streak fractured on "${habitName}". Recovery target set to ${formatTargetWithUnit(recoveryTarget, measure, unit)} — clear to mend for full EXP.`;
}

/**
 * Evaluates a single habit across all unevaluated days strictly prior to `todayDayKey`.
 */
function evaluateMissedDaysForHabit(
  habit: Habit,
  todayDayKey: DayKey,
  questsById: ReadonlyMap<string, LockedQuest>,
): { habit: Habit; newPenaltyNotice: string | null } {
  const yesterdayDayKey = getPreviousDayKey(todayDayKey);
  const createdDayKey = getDayKey(new Date(habit.createdAt));

  // Find earliest day that still needs evaluation.
  let startDayKey: DayKey;
  if (habit.streak.lastEvaluatedDayKey !== null) {
    startDayKey = getNextDayKey(habit.streak.lastEvaluatedDayKey);
  } else {
    // Never evaluated yet: begin at the earlier of habit creation day or any prior quest day.
    startDayKey = createdDayKey;
    for (const quest of questsById.values()) {
      if (
        quest.habitId === habit.id &&
        compareDayKeys(quest.dayKey, todayDayKey) < 0 &&
        compareDayKeys(quest.dayKey, startDayKey) < 0
      ) {
        startDayKey = quest.dayKey;
      }
    }
  }

  // Nothing prior to today needs evaluation.
  if (compareDayKeys(startDayKey, yesterdayDayKey) > 0) {
    return {
      habit: { ...habit, streak: { ...habit.streak } },
      newPenaltyNotice: null,
    };
  }

  const streak: HabitStreakState = { ...habit.streak };
  let newPenaltyNotice: string | null = null;
  const totalDays = diffDayKeys(startDayKey, yesterdayDayKey) + 1;

  for (let offset = 0; offset < totalDays; offset += 1) {
    const evalDayKey = addDays(startDayKey, offset);
    const quest = questsById.get(makeQuestId(evalDayKey, habit.id));

    if (quest?.status === "cleared") {
      // Already cleared; keep streak state intact and record evaluation.
      streak.lastEvaluatedDayKey = evalDayKey;
      continue;
    }

    if (quest?.status === "partial") {
      // A partial clear on a standard/step_down quest holds the streak without advancing
      // or fracturing it. Failing to finish a recovery quest, however, fails recovery.
      if (quest.kind !== "recovery") {
        streak.lastEvaluatedDayKey = evalDayKey;
        continue;
      }
    }

    // Missed day (either quest stayed open -> missed, failed recovery, or app not opened).
    const wasAlreadyBroken = streak.health === "broken";
    streak.consecutiveMisses += 1;

    if (streak.consecutiveMisses === 1) {
      streak.health = "fractured";
      streak.lastPenaltyNotice = null;
    } else {
      streak.health = "broken";
      streak.current = 0;

      // Drop target by one step on the transition to broken (2nd consecutive miss),
      // or when a locked step_down quest itself was missed on a later day.
      if (!wasAlreadyBroken || quest !== undefined) {
        streak.stepDownLevel += 1;
      }

      const steppedTarget = computeStepDownTarget(
        habit.target,
        streak.stepDownLevel,
        habit.measure,
      );
      const penalty = formatStreakBreakNotice(
        habit.name,
        steppedTarget,
        habit.measure,
        habit.unit,
      );
      streak.lastPenaltyNotice = penalty;
      newPenaltyNotice = penalty;
    }

    streak.lastEvaluatedDayKey = evalDayKey;
  }

  return {
    habit: {
      ...habit,
      streak,
    },
    newPenaltyNotice,
  };
}

/**
 * Locks today's quests for all active habits and rolls over any prior-day open quests.
 *
 * Guarantees:
 * - Already-locked quests for `todayDayKey` are NEVER overwritten (target lock immutability).
 * - Prior-day quests still in `"open"` status are rolled over to `"missed"`.
 * - 1st missed day fractures the streak and issues a 60% recovery quest (rounded, min 1).
 * - 2nd consecutive missed day breaks the streak, steps the target down by one step for
 *   the following quest, and attaches a 1-line System penalty notice.
 * - Idempotent when called repeatedly on the same day.
 */
export function lockDay(
  habits: readonly Habit[],
  existingQuests: readonly LockedQuest[],
  now: Date,
): LockDayResult {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to lockDay.");
  }

  const todayDayKey = getDayKey(now);
  const lockedAtIso = now.toISOString();

  // Step 1: Roll over any prior-day "open" quests to "missed" (do not mutate inputs).
  const rolledOverQuests: LockedQuest[] = [];
  const questsById = new Map<string, LockedQuest>();

  for (const quest of existingQuests) {
    if (compareDayKeys(quest.dayKey, todayDayKey) < 0 && quest.status === "open") {
      const missedQuest: LockedQuest = {
        ...quest,
        status: "missed",
      };
      rolledOverQuests.push(missedQuest);
      questsById.set(missedQuest.id, missedQuest);
    } else {
      questsById.set(quest.id, { ...quest });
    }
  }

  // Step 2: Evaluate missed days and lock today's quest for each active habit.
  const updatedHabits: Habit[] = [];
  const notices: string[] = [];
  const todayQuestsById = new Map<string, LockedQuest>();

  for (const quest of questsById.values()) {
    if (quest.dayKey === todayDayKey) {
      todayQuestsById.set(quest.id, quest);
    }
  }

  for (const habit of habits) {
    if (habit.status !== "active") {
      updatedHabits.push({ ...habit, streak: { ...habit.streak } });
      continue;
    }

    const todayQuestId = makeQuestId(todayDayKey, habit.id);
    const existingTodayQuest = todayQuestsById.get(todayQuestId);

    if (existingTodayQuest) {
      // Today is already locked for this habit: preserve locked snapshot verbatim.
      updatedHabits.push({ ...habit, streak: { ...habit.streak } });
      continue;
    }

    const { habit: evaluatedHabit, newPenaltyNotice } = evaluateMissedDaysForHabit(
      habit,
      todayDayKey,
      questsById,
    );

    let kind: QuestKind = "standard";
    let target = evaluatedHabit.target;
    let systemNotice: string | null = null;

    if (evaluatedHabit.streak.health === "fractured") {
      kind = "recovery";
      target = computeRecoveryTarget(evaluatedHabit.target, evaluatedHabit.measure);
      systemNotice = formatRecoveryNotice(
        evaluatedHabit.name,
        target,
        evaluatedHabit.measure,
        evaluatedHabit.unit,
      );
      notices.push(systemNotice);
    } else if (
      evaluatedHabit.streak.health === "broken" &&
      evaluatedHabit.streak.stepDownLevel > 0
    ) {
      kind = "step_down";
      target = computeStepDownTarget(
        evaluatedHabit.target,
        evaluatedHabit.streak.stepDownLevel,
        evaluatedHabit.measure,
      );
      systemNotice =
        newPenaltyNotice ??
        evaluatedHabit.streak.lastPenaltyNotice ??
        formatStreakBreakNotice(
          evaluatedHabit.name,
          target,
          evaluatedHabit.measure,
          evaluatedHabit.unit,
        );
      notices.push(systemNotice);
    }

    const lockedQuest: LockedQuest = {
      id: todayQuestId,
      dayKey: todayDayKey,
      habitId: evaluatedHabit.id,
      habitName: evaluatedHabit.name,
      measure: evaluatedHabit.measure,
      ...(evaluatedHabit.unit !== undefined ? { unit: evaluatedHabit.unit } : {}),
      weight: evaluatedHabit.weight,
      physical: evaluatedHabit.physical,
      kind,
      baseTarget: evaluatedHabit.target,
      target,
      status: "open",
      reportedAmount: 0,
      expAwarded: 0,
      proofSource: null,
      recalled: false,
      systemNotice,
      lockedAt: lockedAtIso,
      completedAt: null,
    };

    todayQuestsById.set(lockedQuest.id, lockedQuest);
    updatedHabits.push(evaluatedHabit);
  }

  return {
    dayKey: todayDayKey,
    quests: Array.from(todayQuestsById.values()),
    updatedHabits,
    rolledOverQuests,
    notices,
  };
}

/**
 * Returns true when today has at least one locked quest and every quest for today is cleared.
 */
export function isDaySatisfied(todayQuests: readonly LockedQuest[]): boolean {
  return todayQuests.length > 0 && todayQuests.every((quest) => quest.status === "cleared");
}
