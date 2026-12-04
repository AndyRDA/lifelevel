import { describe, expect, it } from "vitest";
import { applyRecall, createHabit, createProfile, lockDay, reportQuest } from "../game";
import {
  formatDawnCountdown,
  formatDayHeading,
  formatTarget,
  getSystemNotices,
  previewQuestReport,
} from "./format";

describe("UI formatting and report preview helpers", () => {
  it("formats dawn countdowns in HH:MM:SS tabular form", () => {
    expect(formatDawnCountdown(0)).toBe("00:00:00");
    expect(formatDawnCountdown(5_000)).toBe("00:00:05");
    expect(formatDawnCountdown(3_661_000)).toBe("01:01:01");
  });

  it("formats targets with measure defaults and custom units", () => {
    expect(formatTarget(1, "checkin")).toBe("Daily check-in");
    expect(formatTarget(20, "count", "reps")).toBe("20 reps");
    expect(formatTarget(25, "duration")).toBe("25 min");
    expect(formatTarget(10, "count")).toBe("10");
  });

  it("formats day headings cleanly", () => {
    expect(formatDayHeading("2026-12-03")).toBe("Thu, Dec 3");
  });

  it("matches reportQuest EXP deltas for partial, follow-up, and full clears", () => {
    const now = new Date(2026, 11, 3, 9, 0, 0);
    const profile = createProfile("Hunter", now);
    const habit = createHabit(
      {
        name: "Squats",
        measure: "count",
        target: 20,
        unit: "reps",
        weight: "hard",
        physical: true,
      },
      [],
      now,
      "h1",
    );

    const locked = lockDay([habit], [], now);
    const quest = locked.quests[0]!;

    // Partial preview matches actual reportQuest
    const partialPreview = previewQuestReport(quest, 10, "total", false);
    const partialResult = reportQuest(
      quest,
      { amount: 10, source: "honor" },
      profile,
      locked.updatedHabits[0]!,
      now,
    );
    expect(partialPreview.valid).toBe(true);
    expect(partialPreview.isPartialClear).toBe(true);
    expect(partialPreview.isFullClear).toBe(false);
    expect(partialPreview.expDelta).toBe(partialResult.expDelta);

    // Follow-up full clear preview matches actual delta
    const finishPreview = previewQuestReport(
      partialResult.quest,
      20,
      "total",
      false,
    );
    const finishResult = reportQuest(
      partialResult.quest,
      { amount: 20, source: "honor" },
      partialResult.profile,
      partialResult.habit,
      now,
    );
    expect(finishPreview.isFullClear).toBe(true);
    expect(finishPreview.expDelta).toBe(finishResult.expDelta);
    expect(finishPreview.totalExpForQuest).toBe(20);
  });

  it("drops today's recovery notice once Recall has mended the fracture", () => {
    const day1 = new Date(2026, 11, 1, 9, 0, 0);
    const day2 = new Date(2026, 11, 2, 9, 0, 0);
    const day3 = new Date(2026, 11, 3, 9, 0, 0);
    const profile = createProfile("Hunter", day1);
    const habit = createHabit(
      { name: "Squats", measure: "count", target: 20, weight: "standard", physical: true },
      [],
      day1,
      "h1",
    );

    const lock1 = lockDay([habit], [], day1);
    const cleared = reportQuest(
      lock1.quests[0]!,
      { amount: 20, source: "honor" },
      profile,
      lock1.updatedHabits[0]!,
      day1,
    );
    const lock2 = lockDay([cleared.habit], [cleared.quest], day2);
    const lock3 = lockDay(lock2.updatedHabits, [cleared.quest, ...lock2.quests], day3);
    const recoveryQuest = lock3.quests[0]!;
    const missedQuest = lock3.rolledOverQuests[0]!;
    expect(recoveryQuest.kind).toBe("recovery");

    expect(getSystemNotices([recoveryQuest], lock3.updatedHabits)).toEqual([
      recoveryQuest.systemNotice,
    ]);

    const recalled = applyRecall(missedQuest, cleared.profile, lock3.updatedHabits[0]!, day3);
    expect(recalled.habit.streak.health).toBe("intact");
    expect(getSystemNotices([recoveryQuest], [recalled.habit])).toEqual([]);
  });

  it("computes incremental duration timer previews and fracture mending accurately", () => {
    const now = new Date(2026, 11, 3, 9, 0, 0);
    const habit = createHabit(
      {
        name: "Deep work",
        measure: "duration",
        target: 25,
        weight: "standard",
        physical: false,
      },
      [],
      now,
      "h-dur",
    );
    const locked = lockDay([habit], [], now);
    const partialQuest = {
      ...locked.quests[0]!,
      status: "partial" as const,
      reportedAmount: 10,
      expAwarded: 4,
    };

    const preview = previewQuestReport(partialQuest, 15, "increment", true);
    expect(preview.valid).toBe(true);
    expect(preview.resultingTotal).toBe(25);
    expect(preview.isFullClear).toBe(true);
    expect(preview.expDelta).toBe(6);
    expect(preview.mendsFracture).toBe(true);
  });
});
