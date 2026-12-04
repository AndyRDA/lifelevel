import type { DayKey, LockedQuest } from "../game/types";

/**
 * Verification source recorded when a quest is reported.
 * Version one ships "honor" and "timer"; "camera" and "health" plug in later
 * through the same ProofProvider contract without altering game rules.
 */
export type ProofSource = "honor" | "timer" | "camera" | "health";

/** Result emitted by a ProofProvider for a quest report attempt. */
export type Proof = {
  amount: number;
  source: ProofSource;
};

/**
 * Pluggable proof boundary. Each verification mode implements `run(quest)`
 * and resolves to a `Proof` or `null` if the user cancels.
 */
export interface ProofProvider {
  readonly source: Proof["source"];
  run(quest: LockedQuest): Promise<Proof | null>;
}

/**
 * Persisted start timestamp for a running duration quest timer so leaving or
 * reloading the app does not freeze or lose elapsed time.
 */
export interface ActiveTimer {
  questId: string;
  habitId: string;
  dayKey: DayKey;
  /** ISO-8601 timestamp recorded when the timer started. */
  startedAt: string;
}
