import { describe, expect, it } from "vitest";
import {
  calculatePartialExp,
  calculateQuestExp,
  getFullClearExp,
  getRankForExp,
  getRankProgress,
} from "./rank";

describe("rank & EXP calculations", () => {
  describe("getFullClearExp", () => {
    it("awards 10 * weight multiplier", () => {
      expect(getFullClearExp("standard")).toBe(10);
      expect(getFullClearExp("hard")).toBe(20);
      expect(getFullClearExp("brutal")).toBe(30);
    });
  });

  describe("calculatePartialExp & calculateQuestExp", () => {
    it("awards proportional EXP with minimum 1 and strictly below full clear for partials", () => {
      // Standard (10 EXP)
      expect(calculatePartialExp(10, 20, "standard")).toBe(5);
      expect(calculatePartialExp(1, 100, "standard")).toBe(1); // minimum 1
      expect(calculatePartialExp(99, 100, "standard")).toBe(9); // strictly < 10

      // Hard (20 EXP)
      expect(calculatePartialExp(5, 10, "hard")).toBe(10);
      expect(calculatePartialExp(1, 200, "hard")).toBe(1);

      // Brutal (30 EXP)
      expect(calculatePartialExp(15, 30, "brutal")).toBe(15);
      expect(calculatePartialExp(29, 30, "brutal")).toBe(29);
    });

    it("caps EXP at full-clear reward even when reported amount far exceeds target", () => {
      expect(calculateQuestExp(1000, 20, "standard")).toBe(10);
      expect(calculateQuestExp(500, 20, "hard")).toBe(20);
      expect(calculateQuestExp(9999, 25, "brutal")).toBe(30);
    });

    it("returns 0 for non-positive or invalid values", () => {
      expect(calculateQuestExp(0, 20, "standard")).toBe(0);
      expect(calculateQuestExp(-5, 20, "standard")).toBe(0);
      expect(calculatePartialExp(0, 20, "hard")).toBe(0);
      expect(calculatePartialExp(5, 0, "hard")).toBe(0);
    });
  });

  describe("getRankForExp & getRankProgress", () => {
    it("maps exact thresholds for every rank tier", () => {
      expect(getRankForExp(0)).toEqual({ code: "E", title: "Awakened", minExp: 0 });
      expect(getRankForExp(99)).toEqual({ code: "E", title: "Awakened", minExp: 0 });
      expect(getRankForExp(100)).toEqual({ code: "D", title: "Initiate", minExp: 100 });
      expect(getRankForExp(399)).toEqual({ code: "D", title: "Initiate", minExp: 100 });
      expect(getRankForExp(400)).toEqual({ code: "C", title: "Disciple", minExp: 400 });
      expect(getRankForExp(1199)).toEqual({ code: "C", title: "Disciple", minExp: 400 });
      expect(getRankForExp(1200)).toEqual({ code: "B", title: "Veteran", minExp: 1200 });
      expect(getRankForExp(3499)).toEqual({ code: "B", title: "Veteran", minExp: 1200 });
      expect(getRankForExp(3500)).toEqual({ code: "A", title: "Elite", minExp: 3500 });
      expect(getRankForExp(8999)).toEqual({ code: "A", title: "Elite", minExp: 3500 });
      expect(getRankForExp(9000)).toEqual({ code: "S", title: "Sovereign", minExp: 9000 });
      expect(getRankForExp(25000)).toEqual({ code: "S", title: "Sovereign", minExp: 9000 });
    });

    it("clamps negative EXP to E Awakened", () => {
      expect(getRankForExp(-50).code).toBe("E");
      expect(getRankProgress(-50).lifetimeExp).toBe(0);
    });

    it("computes progress metrics accurately between tiers and at max rank", () => {
      const midD = getRankProgress(250);
      expect(midD.current.code).toBe("D");
      expect(midD.next?.code).toBe("C");
      expect(midD.expIntoRank).toBe(150);
      expect(midD.expToNextRank).toBe(150);
      expect(midD.progress).toBeCloseTo(0.5);

      const sovereign = getRankProgress(12500);
      expect(sovereign.current.code).toBe("S");
      expect(sovereign.next).toBeNull();
      expect(sovereign.expIntoRank).toBe(3500);
      expect(sovereign.expToNextRank).toBe(0);
      expect(sovereign.progress).toBe(1);
    });
  });
});
