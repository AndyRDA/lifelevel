import { describe, expect, it } from "vitest";
import {
  addDays,
  compareDayKeys,
  diffDayKeys,
  formatDayKey,
  getDawnInfo,
  getDayKey,
  getNextDawn,
  getNextDayKey,
  getPreviousDayKey,
  getWeekKey,
  parseDayKey,
} from "./day";

describe("day rollover & calendar utilities", () => {
  describe("getDayKey (04:00 local rollover)", () => {
    it("treats 04:00:00.000 local as the start of the new day", () => {
      expect(getDayKey(new Date(2026, 11, 3, 4, 0, 0, 0))).toBe("2026-12-03");
      expect(getDayKey(new Date(2026, 11, 3, 12, 30, 0, 0))).toBe("2026-12-03");
      expect(getDayKey(new Date(2026, 11, 3, 23, 59, 59, 999))).toBe("2026-12-03");
    });

    it("attributes 00:00:00.000 through 03:59:59.999 to the previous day", () => {
      expect(getDayKey(new Date(2026, 11, 3, 0, 0, 0, 0))).toBe("2026-12-02");
      expect(getDayKey(new Date(2026, 11, 3, 2, 15, 0, 0))).toBe("2026-12-02");
      expect(getDayKey(new Date(2026, 11, 3, 3, 59, 59, 999))).toBe("2026-12-02");
    });

    it("handles month, year, and leap-year boundaries before 04:00", () => {
      // Jan 1 at 02:30 belongs to Dec 31 of the previous year.
      expect(getDayKey(new Date(2026, 0, 1, 2, 30, 0, 0))).toBe("2025-12-31");
      expect(getDayKey(new Date(2026, 0, 1, 4, 0, 0, 0))).toBe("2026-01-01");

      // Leap year: Mar 1 2024 at 03:59 belongs to Feb 29 2024.
      expect(getDayKey(new Date(2024, 2, 1, 3, 59, 0, 0))).toBe("2024-02-29");
      // Non-leap year: Mar 1 2026 at 03:59 belongs to Feb 28 2026.
      expect(getDayKey(new Date(2026, 2, 1, 3, 59, 0, 0))).toBe("2026-02-28");
    });

    it("keeps the 04:00 boundary exact across DST spring-forward and fall-back dates", () => {
      // US DST spring-forward (2026-03-08) & EU DST spring-forward (2026-03-29)
      for (const [month, day, prevKey, currKey] of [
        [2, 8, "2026-03-07", "2026-03-08"],
        [2, 29, "2026-03-28", "2026-03-29"],
        // EU DST fall-back (2026-10-25) & US DST fall-back (2026-11-01)
        [9, 25, "2026-10-24", "2026-10-25"],
        [10, 1, "2026-10-31", "2026-11-01"],
      ] as const) {
        expect(getDayKey(new Date(2026, month, day, 0, 30, 0, 0))).toBe(prevKey);
        expect(getDayKey(new Date(2026, month, day, 3, 59, 59, 999))).toBe(prevKey);
        expect(getDayKey(new Date(2026, month, day, 4, 0, 0, 0))).toBe(currKey);
      }
    });

    it("throws on invalid Date", () => {
      expect(() => getDayKey(new Date("invalid"))).toThrow(/Invalid Date/);
    });
  });

  describe("DayKey parsing & arithmetic", () => {
    it("parses and formats valid DayKeys", () => {
      expect(parseDayKey("2026-12-03")).toEqual({ year: 2026, month: 12, day: 3 });
      expect(formatDayKey(2026, 1, 5)).toBe("2026-01-05");
    });

    it("rejects malformed or impossible calendar dates", () => {
      expect(() => parseDayKey("2026-2-3")).toThrow();
      expect(() => parseDayKey("2026-02-29")).toThrow(); // 2026 is not a leap year
      expect(() => parseDayKey("2026-13-01")).toThrow();
      expect(parseDayKey("2024-02-29")).toEqual({ year: 2024, month: 2, day: 29 });
    });

    it("navigates days accurately across month, year, and leap boundaries", () => {
      expect(getPreviousDayKey("2026-01-01")).toBe("2025-12-31");
      expect(getNextDayKey("2025-12-31")).toBe("2026-01-01");
      expect(getPreviousDayKey("2024-03-01")).toBe("2024-02-29");
      expect(addDays("2026-12-03", 30)).toBe("2027-01-02");
      expect(addDays("2026-12-03", -3)).toBe("2026-11-30");
    });

    it("computes signed day differences and comparisons", () => {
      expect(diffDayKeys("2026-12-01", "2026-12-04")).toBe(3);
      expect(diffDayKeys("2026-12-04", "2026-12-01")).toBe(-3);
      expect(diffDayKeys("2026-12-03", "2026-12-03")).toBe(0);

      expect(compareDayKeys("2026-12-01", "2026-12-02")).toBe(-1);
      expect(compareDayKeys("2026-12-02", "2026-12-02")).toBe(0);
      expect(compareDayKeys("2026-12-03", "2026-12-02")).toBe(1);
    });
  });

  describe("getWeekKey (ISO 8601 Monday-start weeks)", () => {
    it("groups Monday through Sunday into the same ISO week", () => {
      // 2026-11-30 is Monday, 2026-12-06 is Sunday -> both 2026-W49
      expect(getWeekKey("2026-11-30")).toBe("2026-W49");
      expect(getWeekKey("2026-12-03")).toBe("2026-W49");
      expect(getWeekKey("2026-12-06")).toBe("2026-W49");
      // Next Monday rolls to W50
      expect(getWeekKey("2026-12-07")).toBe("2026-W50");
    });

    it("respects 04:00 rollover when passed a Date on early Monday morning", () => {
      // Monday Dec 7 at 02:30 AM still belongs to Sunday Dec 6 (W49)
      expect(getWeekKey(new Date(2026, 11, 7, 2, 30, 0, 0))).toBe("2026-W49");
      // Monday Dec 7 at 04:00 AM starts W50
      expect(getWeekKey(new Date(2026, 11, 7, 4, 0, 0, 0))).toBe("2026-W50");
    });

    it("handles ISO week-year boundaries accurately", () => {
      // 2025-12-29 is Monday of 2026-W01
      expect(getWeekKey("2025-12-29")).toBe("2026-W01");
      expect(getWeekKey("2026-01-01")).toBe("2026-W01");
      // 2021-01-01 is Friday of 2020-W53
      expect(getWeekKey("2021-01-01")).toBe("2020-W53");
      expect(getWeekKey("2021-01-04")).toBe("2021-W01");
    });
  });

  describe("getNextDawn & getDawnInfo", () => {
    it("returns today's 04:00 when now is before 04:00", () => {
      const now = new Date(2026, 11, 3, 3, 59, 59, 999);
      const info = getDawnInfo(now);
      expect(info.currentDayKey).toBe("2026-12-02");
      expect(info.nextDawnAt).toEqual(new Date(2026, 11, 3, 4, 0, 0, 0));
      expect(info.msUntilNextDawn).toBe(1);
    });

    it("returns tomorrow's 04:00 when now is at or after 04:00", () => {
      const atDawn = new Date(2026, 11, 3, 4, 0, 0, 0);
      const info = getDawnInfo(atDawn);
      expect(info.currentDayKey).toBe("2026-12-03");
      expect(info.nextDawnAt).toEqual(new Date(2026, 11, 4, 4, 0, 0, 0));
      expect(info.msUntilNextDawn).toBe(24 * 60 * 60 * 1000);

      const evening = new Date(2026, 11, 3, 22, 0, 0, 0);
      expect(getNextDawn(evening)).toEqual(new Date(2026, 11, 4, 4, 0, 0, 0));
      expect(getDawnInfo(evening).msUntilNextDawn).toBe(6 * 60 * 60 * 1000);
    });
  });
});
