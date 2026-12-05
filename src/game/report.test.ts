import { describe, expect, it } from "vitest";
import { lockDay } from "./lock";
import { createHabit, createProfile } from "./profile";
import { previewReport, reportQuest } from "./report";
import type { NewHabitInput } from "./types";

const day1 = new Date(2026, 11, 3, 9, 0, 0);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute, 0);

function lockOne(input: NewHabitInput) {
  const habit = createHabit(input, [], day1, "h1");
  const { lockedQuests, habits } = lockDay([habit], [], day1);
  return { quest: lockedQuests[0]!, habit: habits[0]! };
}

describe("reportQuest", () => {
  it("awards full-clear EXP by weight and never more", () => {
    const { quest, habit } = lockOne({
      name: "Squats",
      measure: "count",
      target: 20,
      weight: "brutal",
      physical: true,
    });

    const result = reportQuest(quest, { amount: 1000, source: "honor" }, createProfile("Hunter", day1), habit, at(3, 10));

    expect(result.quest.status).toBe("cleared");
    expect(result.quest.reportedAmount).toBe(1000);
    expect(result.quest.expAwarded).toBe(30);
    expect(result.expDelta).toBe(30);
    expect(result.profile.lifetimeExp).toBe(30);
    expect(result.habit.streak.current).toBe(1);
    expect(result.habit.streak.best).toBe(1);
  });

  it("awards only the EXP delta across partial reports and a same-day completion", () => {
    const { quest, habit } = lockOne({
      name: "Deep work",
      measure: "duration",
      target: 25,
      weight: "hard",
      physical: false,
    });

    const r1 = reportQuest(quest, { amount: 10, source: "timer" }, createProfile("Hunter", day1), habit, at(3, 10));
    expect(r1.quest.status).toBe("partial");
    expect(r1.quest.expAwarded).toBe(8);
    expect(r1.expDelta).toBe(8);
    expect(r1.habit).toBe(habit);

    const r2 = reportQuest(r1.quest, { amount: 10, source: "timer" }, r1.profile, r1.habit, at(3, 11), "increment");
    expect(r2.quest.status).toBe("partial");
    expect(r2.quest.reportedAmount).toBe(20);
    expect(r2.quest.expAwarded).toBe(16);
    expect(r2.expDelta).toBe(8);

    expect(() =>
      reportQuest(r2.quest, { amount: 15, source: "honor" }, r2.profile, r2.habit, at(3, 11, 30)),
    ).toThrow(/above the 20 already logged/i);

    const r3 = reportQuest(r2.quest, { amount: 5, source: "timer" }, r2.profile, r2.habit, at(3, 12), "increment");
    expect(r3.quest.status).toBe("cleared");
    expect(r3.quest.expAwarded).toBe(20);
    expect(r3.expDelta).toBe(4);
    expect(r3.profile.lifetimeExp).toBe(20);
    expect(r3.habit.streak.current).toBe(1);

    const overtime = reportQuest(
      r3.quest,
      { amount: 10, source: "honor" },
      r3.profile,
      r3.habit,
      at(3, 13),
      "increment",
    );
    expect(overtime.quest.status).toBe("cleared");
    expect(overtime.quest.reportedAmount).toBe(35);
    expect(overtime.quest.expAwarded).toBe(20);
    expect(overtime.expDelta).toBe(0);
    expect(overtime.profile.lifetimeExp).toBe(20);
    expect(overtime.habit.streak.current).toBe(1);
  });

  it("rejects extra logs on a sealed check-in", () => {
    const { quest, habit } = lockOne({
      name: "Cold shower",
      measure: "checkin",
      target: 1,
      weight: "standard",
      physical: false,
    });
    const cleared = reportQuest(quest, { amount: 1, source: "honor" }, createProfile("Hunter", day1), habit, at(3, 10));
    expect(() =>
      reportQuest(cleared.quest, { amount: 1, source: "honor" }, cleared.profile, cleared.habit, at(3, 11)),
    ).toThrow(/already sealed/i);
  });

  it("reports rank promotions", () => {
    const { quest, habit } = lockOne({
      name: "Check-in",
      measure: "checkin",
      target: 1,
      weight: "standard",
      physical: false,
    });
    const profile = { ...createProfile("Hunter", day1), lifetimeExp: 95 };

    const result = reportQuest(quest, { amount: 1, source: "honor" }, profile, habit, at(3, 10));

    expect(result.previousRank.code).toBe("E");
    expect(result.rank.code).toBe("D");
    expect(result.profile.lifetimeExp).toBe(105);
  });

  it("forbids reporting future and past quests, honouring the 04:00 rollover", () => {
    const { quest, habit } = lockOne({
      name: "Squats",
      measure: "count",
      target: 20,
      weight: "standard",
      physical: true,
    });
    const profile = createProfile("Hunter", day1);
    const twenty = { amount: 20, source: "honor" as const };

    expect(() => reportQuest(quest, twenty, profile, habit, at(2, 12))).toThrow(/future quest/i);

    const lateNight = reportQuest(quest, { amount: 10, source: "honor" }, profile, habit, at(4, 3, 30));
    expect(lateNight.quest.status).toBe("partial");

    expect(() =>
      reportQuest(lateNight.quest, twenty, lateNight.profile, lateNight.habit, at(4, 4)),
    ).toThrow(/past quest/i);
  });
});

describe("previewReport", () => {
  const { quest, habit } = lockOne({
    name: "Deep work",
    measure: "duration",
    target: 25,
    weight: "hard",
    physical: false,
  });
  const partial = { ...quest, status: "partial" as const, reportedAmount: 10, expAwarded: 8 };

  it("previews totals and increments against what is already logged", () => {
    expect(previewReport(partial, habit, 20, "total")).toEqual({
      total: 20,
      isFullClear: false,
      expDelta: 8,
      mendsFracture: false,
    });
    expect(previewReport(partial, habit, 15, "increment")).toMatchObject({
      total: 25,
      isFullClear: true,
      expDelta: 12,
    });
  });

  it("returns null when the amount records no new progress", () => {
    expect(previewReport(partial, habit, 10, "total")).toBeNull();
    expect(previewReport(partial, habit, 0, "increment")).toBeNull();
    expect(previewReport(partial, habit, Number.NaN, "total")).toBeNull();
  });

  it("flags a full clear that would mend a fractured streak", () => {
    const fractured = { ...habit, streak: { ...habit.streak, consecutiveMisses: 1 } };
    expect(previewReport(quest, fractured, 25, "total")?.mendsFracture).toBe(true);
    expect(previewReport(quest, fractured, 24, "total")?.mendsFracture).toBe(false);
  });
});
