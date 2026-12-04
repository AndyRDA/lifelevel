import { describe, expect, it } from "vitest";
import { createHabit, lockDay } from "../game";
import {
  completeQuestTimer,
  createCheckinHonorProof,
  createHonorProof,
  createHonorProofProvider,
  createTimerProof,
  createTimerProofProvider,
  formatDurationClock,
  getElapsedMinutes,
  getElapsedMs,
  getElapsedSeconds,
  getRemainingMs,
  isTimerTargetReached,
  startQuestTimer,
} from "./index";

describe("proof providers & timestamp timer utilities", () => {
  const day1 = new Date(2026, 11, 3, 9, 0, 0);
  const durationHabit = createHabit(
    { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false },
    [],
    day1,
    "h-focus",
  );
  const countHabit = createHabit(
    { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
    [durationHabit],
    day1,
    "h-squats",
  );

  const locked = lockDay([durationHabit, countHabit], [], day1);
  const durationQuest = locked.quests.find((q) => q.habitId === "h-focus")!;
  const countQuest = locked.quests.find((q) => q.habitId === "h-squats")!;

  describe("honor proof", () => {
    it("creates validated honor proofs", () => {
      expect(createHonorProof(20)).toEqual({ amount: 20, source: "honor" });
      expect(createCheckinHonorProof()).toEqual({ amount: 1, source: "honor" });
      expect(() => createHonorProof(0)).toThrow(/positive/i);
      expect(() => createHonorProof(-3)).toThrow(/positive/i);
      expect(() => createHonorProof(Number.NaN)).toThrow(/positive/i);
    });

    it("runs collector and returns null when user cancels", async () => {
      const confirmProvider = createHonorProofProvider(async () => 15);
      expect(confirmProvider.source).toBe("honor");
      await expect(confirmProvider.run(countQuest)).resolves.toEqual({
        amount: 15,
        source: "honor",
      });

      const cancelProvider = createHonorProofProvider(() => null);
      await expect(cancelProvider.run(countQuest)).resolves.toBeNull();
    });
  });

  describe("timestamp-based duration timer", () => {
    it("calculates elapsed time purely from startedAt so app suspension never freezes progress", () => {
      const startedAt = new Date(2026, 11, 3, 23, 50, 0, 0);
      const timer = startQuestTimer(durationQuest, startedAt);
      expect(timer).toEqual({
        questId: durationQuest.id,
        habitId: durationQuest.habitId,
        dayKey: durationQuest.dayKey,
        startedAt: startedAt.toISOString(),
      });

      // App closed and reopened 24m 59s later (across midnight!)
      const at24m59s = new Date(startedAt.getTime() + (24 * 60 + 59) * 1000);
      expect(getElapsedSeconds(timer, at24m59s)).toBe(24 * 60 + 59);
      expect(getElapsedMinutes(timer, at24m59s)).toBe(24); // floor: does not prematurely hit 25
      expect(getElapsedMinutes(timer, at24m59s, "round")).toBe(25);
      expect(getElapsedMinutes(timer, at24m59s, "ceil")).toBe(25);
      expect(getElapsedMinutes(timer, at24m59s, "exact")).toBeCloseTo(24 + 59 / 60);
      expect(getRemainingMs(timer, durationQuest, at24m59s)).toBe(1000);
      expect(isTimerTargetReached(timer, durationQuest, at24m59s)).toBe(false);
      expect(completeQuestTimer(timer, at24m59s)).toEqual({ amount: 24, source: "timer" });

      // 1 second later: 25m 00s -> target reached!
      const at25m00s = new Date(startedAt.getTime() + 25 * 60 * 1000);
      expect(getElapsedMinutes(timer, at25m00s)).toBe(25);
      expect(getRemainingMs(timer, durationQuest, at25m00s)).toBe(0);
      expect(isTimerTargetReached(timer, durationQuest, at25m00s)).toBe(true);
      expect(completeQuestTimer(timer, at25m00s)).toEqual({ amount: 25, source: "timer" });
    });

    it("accounts for prior partial reportedAmount when computing remaining time", () => {
      const partialQuest = { ...durationQuest, status: "partial" as const, reportedAmount: 10 };
      const startedAt = new Date(2026, 11, 3, 14, 0, 0);
      const timer = startQuestTimer(partialQuest, startedAt);

      // 15 minutes remaining (25 - 10)
      const after10m = new Date(startedAt.getTime() + 10 * 60_000);
      expect(getRemainingMs(timer, partialQuest, after10m)).toBe(5 * 60_000);
      expect(isTimerTargetReached(timer, partialQuest, after10m)).toBe(false);

      const after15m = new Date(startedAt.getTime() + 15 * 60_000);
      expect(getRemainingMs(timer, partialQuest, after15m)).toBe(0);
      expect(isTimerTargetReached(timer, partialQuest, after15m)).toBe(true);
    });

    it("returns null when stopped before 1 full minute and clamps negative clock drift to 0", () => {
      const startedAt = new Date(2026, 11, 3, 14, 0, 0);
      const timer = startQuestTimer(durationQuest, startedAt);

      const after45s = new Date(startedAt.getTime() + 45_000);
      expect(completeQuestTimer(timer, after45s)).toBeNull();

      const beforeStart = new Date(startedAt.getTime() - 10_000);
      expect(getElapsedMs(timer, beforeStart)).toBe(0);
      expect(completeQuestTimer(timer, beforeStart)).toBeNull();
    });

    it("formats duration clocks cleanly", () => {
      expect(formatDurationClock(0)).toBe("00:00");
      expect(formatDurationClock(65_000)).toBe("01:05");
      expect(formatDurationClock(25 * 60_000)).toBe("25:00");
      expect(formatDurationClock((1 * 3600 + 5 * 60 + 9) * 1000)).toBe("1:05:09");
      expect(formatDurationClock(-5000)).toBe("00:00");
    });

    it("validates timer proofs and timer ProofProvider boundaries", async () => {
      expect(createTimerProof(25)).toEqual({ amount: 25, source: "timer" });
      expect(() => createTimerProof(0)).toThrow(/positive/i);

      // Cannot start timer on non-duration or finalized quest
      expect(() => startQuestTimer(countQuest, day1)).toThrow(/duration/i);
      expect(() =>
        startQuestTimer({ ...durationQuest, status: "cleared" }, day1),
      ).toThrow(/cleared/i);

      // Timer ProofProvider
      const startedAt = new Date(2026, 11, 3, 15, 0, 0);
      const stoppedAt = new Date(startedAt.getTime() + 25 * 60_000);

      const provider = createTimerProofProvider(async (quest) => ({
        timer: startQuestTimer(quest, startedAt),
        stoppedAt,
      }));
      expect(provider.source).toBe("timer");
      await expect(provider.run(durationQuest)).resolves.toEqual({
        amount: 25,
        source: "timer",
      });
      await expect(provider.run(countQuest)).rejects.toThrow(/duration/i);

      const cancelledProvider = createTimerProofProvider(() => null);
      await expect(cancelledProvider.run(durationQuest)).resolves.toBeNull();
    });
  });
});
