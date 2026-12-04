import type { LockedQuest, Proof } from "../game/types";

/**
 * The seam for future camera or health proof: a provider runs its own session for a quest
 * and resolves to a `Proof`, or null if the user cancels. v1 reports honor and timer proof directly.
 */
export interface ProofProvider {
  readonly source: Proof["source"];
  run(quest: LockedQuest): Promise<Proof | null>;
}
