import { describe, expect, it } from "vitest";
import { applyRecall, createHabit, createProfile, lockDay, reportQuest } from "../game";
import { formatClock, formatDayHeading, formatQuestNotice, formatShortDate, formatTarget } from "./format";

describe("UI formatting", () => {
  it("formats clocks, padding the hour only when asked", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(65_999)).toBe("01:05");
    expect(formatClock((3600 + 5 * 60 + 9) * 1000)).toBe("1:05:09");
    expect(formatClock(-5000)).toBe("00:00");
    expect(formatClock(5_000, { padHours: true })).toBe("00:00:05");
    expect(formatClock(3_661_000, { padHours: true })).toBe("01:01:01");
  });

  it("formats targets with measure defaults and custom units", () => {
    expect(formatTarget(1, "checkin")).toBe("Daily check-in");
    expect(formatTarget(20, "count", "reps")).toBe("20 reps");
    expect(formatTarget(25, "duration")).toBe("25 min");
    expect(formatTarget(10, "count")).toBe("10");
  });

  it("formats day headings and short dates", () => {
    expect(formatDayHeading("2026-12-03")).toBe("Thu, Dec 3");
    expect(formatShortDate(new Date(2026, 11, 3, 15).toISOString())).toBe("Dec 3, 2026");
  });
});

describe("formatQuestNotice", () => {
  const day1 = new Date(2026, 11, 1, 9, 0, 0);
  const habit = createHabit(
    { name: "Squats", measure: "count", target: 20, unit: "reps", weight: "standard", physical: true },
    [],
    day1,
    "h1",
  );

  it("drops today's recovery notice once Recall has mended the fracture", () => {
    const lock1 = lockDay([habit], [], day1);
    const cleared = reportQuest(
      lock1.lockedQuests[0]!,
      { amount: 20, source: "honor" },
      createProfile("Hunter", day1),
      lock1.habits[0]!,
      day1,
    );
    const lock2 = lockDay([cleared.habit], [cleared.quest], new Date(2026, 11, 2, 9));
    const day3 = new Date(2026, 11, 3, 9);
    const lock3 = lockDay(lock2.habits, [cleared.quest, ...lock2.lockedQuests], day3);
    const recoveryQuest = lock3.lockedQuests[0]!;
    expect(recoveryQuest.kind).toBe("recovery");

    expect(formatQuestNotice(recoveryQuest, lock3.habits[0])).toBe(
      'Streak fractured on "Squats". Recovery target set to 12 reps — clear to mend for full EXP.',
    );

    const recalled = applyRecall(lock3.missedQuests[0]!, cleared.profile, lock3.habits[0]!, day3);
    expect(formatQuestNotice(recoveryQuest, recalled.habit)).toBeNull();
  });

  it("announces a step-down until the quest is cleared", () => {
    const lock = lockDay([habit], [], new Date(2026, 11, 4, 9));
    const stepDown = lock.lockedQuests[0]!;
    expect(stepDown.kind).toBe("step_down");

    expect(formatQuestNotice(stepDown, lock.habits[0])).toBe(
      'Streak broken on "Squats". Target stepped down to 12 reps; rank holds.',
    );
    expect(formatQuestNotice({ ...stepDown, status: "cleared" }, lock.habits[0])).toBeNull();
  });
});
