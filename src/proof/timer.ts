import type { ActiveTimer, LockedQuest, Proof } from "../game/types";

const MS_PER_MINUTE = 60_000;

export function startQuestTimer(quest: LockedQuest, now: Date): ActiveTimer {
  if (quest.measure !== "duration") {
    throw new Error(`Timers only apply to duration quests, not "${quest.measure}".`);
  }
  if (quest.status === "cleared" || quest.status === "missed") {
    throw new Error(`Cannot start a timer for a ${quest.status} quest.`);
  }
  return {
    questId: quest.id,
    habitId: quest.habitId,
    dayKey: quest.dayKey,
    startedAt: now.toISOString(),
  };
}

/** Clamped at 0 so a clock moved backwards never yields negative time. */
export function getElapsedMs(timer: ActiveTimer, now: Date): number {
  return Math.max(0, now.getTime() - Date.parse(timer.startedAt));
}

/** Whole minutes only, so 24m 59s never rounds up to a 25-minute clear. */
export function getElapsedMinutes(timer: ActiveTimer, now: Date): number {
  return Math.floor(getElapsedMs(timer, now) / MS_PER_MINUTE);
}

/** Time still needed to reach the quest's target, counting minutes already logged. */
export function getRemainingMs(timer: ActiveTimer, quest: LockedQuest, now: Date): number {
  const remainingMinutes = Math.max(0, quest.target - quest.reportedAmount);
  return Math.max(0, remainingMinutes * MS_PER_MINUTE - getElapsedMs(timer, now));
}

/** Null under one full minute, so an accidental start and stop awards nothing. */
export function completeQuestTimer(timer: ActiveTimer, now: Date): Proof | null {
  const minutes = getElapsedMinutes(timer, now);
  return minutes < 1 ? null : { amount: minutes, source: "timer" };
}
