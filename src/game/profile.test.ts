import { describe, expect, it } from "vitest";
import {
  canAddHabit,
  createHabit,
  createProfile,
  getActiveHabits,
  getRetiredHabits,
  replaceHabit,
  retireHabit,
  updateHabit,
} from "./profile";

describe("profile awakening & habit loadout", () => {
  const now = new Date(2026, 11, 3, 9, 0, 0, 0);

  describe("createProfile", () => {
    it("creates a fresh hunter profile with trimmed name and 0 EXP", () => {
      const profile = createProfile("  Kael  ", now);
      expect(profile).toEqual({
        id: "hunter",
        name: "Kael",
        awakenedAt: now.toISOString(),
        lifetimeExp: 0,
        lastRecallWeekKey: null,
        lastActiveDayKey: null,
      });
    });

    it("rejects empty or whitespace-only names", () => {
      expect(() => createProfile("   ", now)).toThrow(/name cannot be empty/i);
    });
  });

  describe("habit loadout (max 3 active)", () => {
    it("registers up to 3 active habits and rejects a 4th active habit", () => {
      const h1 = createHabit(
        {
          name: "Squats",
          measure: "count",
          target: 20,
          unit: "reps",
          weight: "standard",
          physical: true,
        },
        [],
        now,
        "h1",
      );
      const h2 = createHabit(
        {
          name: "Deep work",
          measure: "duration",
          target: 25,
          unit: "min",
          weight: "hard",
          physical: false,
        },
        [h1],
        now,
        "h2",
      );
      const h3 = createHabit(
        {
          name: "Cold shower",
          measure: "checkin",
          target: 99, // checkin normalizes target to 1
          weight: "standard",
          physical: true,
        },
        [h1, h2],
        now,
        "h3",
      );

      expect(h1.proofSource).toBe("honor");
      expect(h2.proofSource).toBe("timer");
      expect(h3.target).toBe(1);
      expect(canAddHabit([h1, h2])).toBe(true);
      expect(canAddHabit([h1, h2, h3])).toBe(false);

      expect(() =>
        createHabit(
          {
            name: "Extra habit",
            measure: "checkin",
            target: 1,
            weight: "standard",
            physical: false,
          },
          [h1, h2, h3],
          now,
          "h4",
        ),
      ).toThrow(/maximum 3/i);
    });

    it("updates active habit settings immutably for tomorrow", () => {
      const original = createHabit(
        {
          name: "Pages of the book",
          measure: "count",
          target: 10,
          unit: "pages",
          weight: "standard",
          physical: false,
        },
        [],
        now,
        "h-book",
      );

      const updated = updateHabit(original, { target: 20, weight: "hard" });
      expect(updated.target).toBe(20);
      expect(updated.weight).toBe("hard");
      expect(original.target).toBe(10); // immutable
      expect(original.weight).toBe("standard");
    });

    it("retires and replaces a habit while keeping the retired habit record intact", () => {
      const h1 = createHabit(
        { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
        [],
        now,
        "h1",
      );
      const h2 = createHabit(
        { name: "Reading", measure: "count", target: 10, weight: "standard", physical: false },
        [h1],
        now,
        "h2",
      );
      const h3 = createHabit(
        { name: "Focus", measure: "duration", target: 25, weight: "hard", physical: false },
        [h1, h2],
        now,
        "h3",
      );

      const later = new Date(2026, 11, 10, 10, 0, 0, 0);
      const { habits, retiredHabit, createdHabit } = replaceHabit(
        [h1, h2, h3],
        "h1",
        {
          name: "Push-ups",
          measure: "count",
          target: 30,
          unit: "reps",
          weight: "hard",
          physical: true,
        },
        later,
        "h4",
      );

      expect(habits).toHaveLength(4);
      expect(getActiveHabits(habits).map((h) => h.id)).toEqual(["h2", "h3", "h4"]);
      expect(getRetiredHabits(habits).map((h) => h.id)).toEqual(["h1"]);
      expect(retiredHabit.status).toBe("retired");
      expect(retiredHabit.retiredAt).toBe(later.toISOString());
      expect(createdHabit.id).toBe("h4");

      // Cannot update retired habit
      expect(() => updateHabit(retiredHabit, { target: 5 })).toThrow(/retired/i);

      // Retiring again is idempotent
      expect(retireHabit(retiredHabit, new Date(2026, 11, 12, 9, 0, 0))).toEqual(retiredHabit);
    });
  });
});
