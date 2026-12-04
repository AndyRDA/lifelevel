import { describe, expect, it } from "vitest";
import {
  canAddHabit,
  createHabit,
  createProfile,
  getActiveHabits,
  replaceHabit,
  retireHabit,
  updateHabit,
} from "./profile";

const now = new Date(2026, 11, 3, 9, 0, 0, 0);

describe("createProfile", () => {
  it("creates a fresh hunter profile with a trimmed name and 0 EXP", () => {
    expect(createProfile("  Kael  ", now)).toEqual({
      id: "hunter",
      name: "Kael",
      awakenedAt: now.toISOString(),
      lifetimeExp: 0,
      lastRecallWeekKey: null,
    });
  });

  it("rejects empty or whitespace-only names", () => {
    expect(() => createProfile("   ", now)).toThrow(/name cannot be empty/i);
  });
});

describe("habit loadout (max 3 active)", () => {
  it("registers up to 3 active habits and rejects a 4th", () => {
    const h1 = createHabit(
      { name: "Squats", measure: "count", target: 20, unit: " reps ", weight: "standard", physical: true },
      [],
      now,
      "h1",
    );
    const h2 = createHabit(
      { name: "Deep work", measure: "duration", target: 25, weight: "hard", physical: false },
      [h1],
      now,
      "h2",
    );
    const h3 = createHabit(
      { name: "Cold shower", measure: "checkin", target: 99, weight: "standard", physical: true },
      [h1, h2],
      now,
      "h3",
    );

    expect(h1.unit).toBe("reps");
    expect(h1.proofSource).toBe("honor");
    expect(h2.proofSource).toBe("timer");
    expect(h3.target).toBe(1);
    expect(canAddHabit([h1, h2])).toBe(true);
    expect(canAddHabit([h1, h2, h3])).toBe(false);
    expect(() =>
      createHabit(
        { name: "Extra", measure: "checkin", target: 1, weight: "standard", physical: false },
        [h1, h2, h3],
        now,
        "h4",
      ),
    ).toThrow(/maximum 3/i);
  });

  it("updates habit settings immutably and rejects invalid targets", () => {
    const original = createHabit(
      { name: "Pages", measure: "count", target: 10, unit: "pages", weight: "standard", physical: false },
      [],
      now,
      "h-book",
    );

    const updated = updateHabit(original, { target: 20, weight: "hard", unit: "" });
    expect(updated.target).toBe(20);
    expect(updated.weight).toBe("hard");
    expect(updated.unit).toBeUndefined();
    expect(original.target).toBe(10);
    expect(original.unit).toBe("pages");
    expect(() => updateHabit(original, { target: 0 })).toThrow(/at least 1/i);
  });

  it("retires and replaces a habit while keeping the retired record", () => {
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
    const { retired, created } = replaceHabit(
      [h1, h2, h3],
      "h1",
      { name: "Push-ups", measure: "count", target: 30, weight: "hard", physical: true },
      later,
      "h4",
    );

    expect(retired.status).toBe("retired");
    expect(retired.retiredAt).toBe(later.toISOString());
    expect(created.id).toBe("h4");
    expect(getActiveHabits([retired, h2, h3, created]).map((h) => h.id)).toEqual(["h2", "h3", "h4"]);
    expect(() => updateHabit(retired, { target: 5 })).toThrow(/retired/i);
    expect(retireHabit(retired, new Date(2026, 11, 12, 9, 0, 0))).toBe(retired);
    expect(() =>
      replaceHabit([retired], "h1", { name: "X", measure: "checkin", target: 1, weight: "standard", physical: false }, later),
    ).toThrow(/no active habit/i);
  });
});
