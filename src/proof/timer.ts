import type { LockedQuest } from "../game/types";
import type { ActiveTimer, Proof, ProofProvider } from "./types";

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60_000;

export type ElapsedMinuteRounding = "floor" | "round" | "ceil" | "exact";

export interface TimerSessionOutcome {
  timer: ActiveTimer;
  stoppedAt: Date;
}

export type TimerSessionRunner = (
  quest: LockedQuest,
) => Promise<TimerSessionOutcome | null> | TimerSessionOutcome | null;

/**
 * Starts a timestamp-backed timer for a duration quest.
 * Because elapsed time is derived from `startedAt` and `now`, leaving or closing
 * the app never freezes or loses timer progress.
 */
export function startQuestTimer(quest: LockedQuest, now: Date): ActiveTimer {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to startQuestTimer.");
  }
  if (quest.measure !== "duration") {
    throw new Error(
      `Timer proof only applies to duration quests, not "${quest.measure}".`,
    );
  }
  if (quest.status === "cleared" || quest.status === "missed") {
    throw new Error(
      `Cannot start timer for quest "${quest.id}" in "${quest.status}" status.`,
    );
  }

  return {
    questId: quest.id,
    habitId: quest.habitId,
    dayKey: quest.dayKey,
    startedAt: now.toISOString(),
  };
}

/**
 * Computes elapsed milliseconds since `timer.startedAt` as of `now`.
 * Negative values (e.g. from system clock drift) are clamped to 0.
 */
export function getElapsedMs(timer: ActiveTimer, now: Date): number {
  const nowMs = now.getTime();
  if (Number.isNaN(nowMs)) {
    throw new Error("Invalid Date passed to getElapsedMs.");
  }
  const startMs = Date.parse(timer.startedAt);
  if (Number.isNaN(startMs)) {
    throw new Error(`Invalid startedAt timestamp "${timer.startedAt}" in ActiveTimer.`);
  }

  return Math.max(0, nowMs - startMs);
}

/**
 * Computes whole elapsed seconds since `timer.startedAt` as of `now`.
 */
export function getElapsedSeconds(timer: ActiveTimer, now: Date): number {
  return Math.floor(getElapsedMs(timer, now) / MS_PER_SECOND);
}

/**
 * Computes elapsed minutes since `timer.startedAt` as of `now`.
 * Defaults to `"floor"` so a 24m 59s session does not prematurely round up to a 25m full clear.
 */
export function getElapsedMinutes(
  timer: ActiveTimer,
  now: Date,
  rounding: ElapsedMinuteRounding = "floor",
): number {
  const exactMinutes = getElapsedMs(timer, now) / MS_PER_MINUTE;

  switch (rounding) {
    case "floor":
      return Math.floor(exactMinutes);
    case "round":
      return Math.round(exactMinutes);
    case "ceil":
      return Math.ceil(exactMinutes);
    case "exact":
      return exactMinutes;
  }
}

/**
 * Returns remaining milliseconds needed to finish `quest`'s locked target (accounting for
 * any prior `quest.reportedAmount`), clamped to 0 once reached.
 */
export function getRemainingMs(
  timer: ActiveTimer,
  quest: LockedQuest,
  now: Date,
): number {
  const remainingMinutes = Math.max(0, quest.target - quest.reportedAmount);
  const targetMs = remainingMinutes * MS_PER_MINUTE;
  return Math.max(0, targetMs - getElapsedMs(timer, now));
}

/**
 * Returns true once the running timer has reached or passed the quest's remaining target.
 */
export function isTimerTargetReached(
  timer: ActiveTimer,
  quest: LockedQuest,
  now: Date,
): boolean {
  return getRemainingMs(timer, quest, now) === 0;
}

/**
 * Formats a non-negative millisecond duration as `"MM:SS"` (or `"H:MM:SS"` for >= 1 hour).
 */
export function formatDurationClock(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = Math.floor(safeMs / MS_PER_SECOND);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");

  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/**
 * Creates a validated `"timer"` `Proof` for a positive duration in minutes.
 */
export function createTimerProof(minutes: number): Proof {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    throw new Error("Timer proof minutes must be a positive number.");
  }
  return {
    amount: minutes,
    source: "timer",
  };
}

/**
 * Finalizes an `ActiveTimer` at `now` into a `"timer"` `Proof` (whole elapsed minutes).
 * Returns `null` if less than 1 full minute elapsed so accidental start/stop taps award no EXP.
 */
export function completeQuestTimer(timer: ActiveTimer, now: Date): Proof | null {
  const elapsedMinutes = getElapsedMinutes(timer, now, "floor");
  if (elapsedMinutes < 1) {
    return null;
  }
  return createTimerProof(elapsedMinutes);
}

/**
 * Builds a `"timer"` `ProofProvider` that delegates interactive session start/stop
 * to `runner` and calculates elapsed minutes strictly from `timer.startedAt` and `stoppedAt`.
 */
export function createTimerProofProvider(runner: TimerSessionRunner): ProofProvider {
  return {
    source: "timer",
    async run(quest: LockedQuest): Promise<Proof | null> {
      if (quest.measure !== "duration") {
        throw new Error(
          `Timer ProofProvider only supports duration quests, not "${quest.measure}".`,
        );
      }

      const outcome = await runner(quest);
      if (outcome === null) {
        return null;
      }
      if (outcome.timer.questId !== quest.id) {
        throw new Error(
          `ActiveTimer questId "${outcome.timer.questId}" does not match quest "${quest.id}".`,
        );
      }

      return completeQuestTimer(outcome.timer, outcome.stoppedAt);
    },
  };
}
