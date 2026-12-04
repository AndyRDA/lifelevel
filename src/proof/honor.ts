import type { LockedQuest } from "../game/types";
import type { Proof, ProofProvider } from "./types";

export type HonorCollector = (
  quest: LockedQuest,
) => Promise<number | null> | number | null;

/**
 * Creates a validated `"honor"` `Proof` for a manually reported count, duration, or check-in.
 */
export function createHonorProof(amount: number): Proof {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Honor proof amount must be a positive number.");
  }
  return {
    amount,
    source: "honor",
  };
}

/**
 * Convenience helper for check-in quests confirmed via press-and-hold ceremony.
 */
export function createCheckinHonorProof(): Proof {
  return {
    amount: 1,
    source: "honor",
  };
}

/**
 * Builds an `"honor"` `ProofProvider` backed by a caller-supplied collector
 * (e.g. a report sheet modal or test stub). Returning `null` from the collector
 * cancels the report cleanly.
 */
export function createHonorProofProvider(collector: HonorCollector): ProofProvider {
  return {
    source: "honor",
    async run(quest: LockedQuest): Promise<Proof | null> {
      const amount = await collector(quest);
      if (amount === null) {
        return null;
      }
      return createHonorProof(amount);
    },
  };
}
