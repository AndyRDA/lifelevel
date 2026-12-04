import {
  getFullClearExp,
  getStreakHealth,
  parseDayKey,
  type DayKey,
  type Habit,
  type HabitMeasure,
  type HabitWeight,
  type LockedQuest,
  type ProofSource,
  type QuestKind,
  type QuestStatus,
  type StreakHealth,
} from "../game";

export const MEASURE_LABELS: Record<HabitMeasure, string> = {
  checkin: "Check-in",
  count: "Count",
  duration: "Duration",
};

export const WEIGHT_LABELS: Record<HabitWeight, string> = {
  standard: "Standard",
  hard: "Hard",
  brutal: "Brutal",
};

export const QUEST_KIND_LABELS: Record<QuestKind, string> = {
  standard: "Daily",
  recovery: "Recovery · 60%",
  step_down: "Step-Down",
};

export const QUEST_STATUS_LABELS: Record<QuestStatus, string> = {
  open: "Open",
  partial: "Partial",
  cleared: "Cleared",
  missed: "Missed",
};

export const STREAK_HEALTH_LABELS: Record<StreakHealth, string> = {
  intact: "Intact",
  fractured: "Fractured",
  broken: "Broken",
};

export const PROOF_SOURCE_LABELS: Record<ProofSource, string> = {
  honor: "Honor",
  timer: "Timer",
  camera: "Camera",
  health: "Health",
};

export function formatWeightWithExp(weight: HabitWeight): string {
  return `${WEIGHT_LABELS[weight]} · +${getFullClearExp(weight)} EXP`;
}

export function formatTarget(target: number, measure: HabitMeasure, unit?: string): string {
  if (measure === "checkin") {
    return "Daily check-in";
  }
  if (unit) {
    return `${target} ${unit}`;
  }
  return measure === "duration" ? `${target} min` : `${target}`;
}

export function formatQuestProgress(quest: LockedQuest): string {
  if (quest.measure === "checkin") {
    return quest.status === "cleared" ? "Confirmed" : "Unconfirmed";
  }
  const suffix = quest.unit ? ` ${quest.unit}` : quest.measure === "duration" ? " min" : "";
  return `${quest.reportedAmount} / ${quest.target}${suffix}`;
}

const dayHeadingFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});
const shortDateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

/** "Thu, Dec 3" */
export function formatDayHeading(dayKey: DayKey): string {
  const { year, month, day } = parseDayKey(dayKey);
  return dayHeadingFormat.format(new Date(year, month - 1, day, 12));
}

/** "Dec 3, 2026" */
export function formatShortDate(isoTimestamp: string): string {
  return shortDateFormat.format(new Date(isoTimestamp));
}

/** "MM:SS", or "H:MM:SS" past an hour; `padHours` always shows a two-digit hour. */
export function formatClock(ms: number, { padHours = false } = {}): string {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const mm = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const ss = String(totalSeconds % 60).padStart(2, "0");
  if (padHours) {
    return `${String(hours).padStart(2, "0")}:${mm}:${ss}`;
  }
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * The System line for today's recovery or step-down quest. A recovery notice only holds while
 * the habit is still fractured, because Recall can mend the fracture after the quest was locked.
 */
export function formatQuestNotice(quest: LockedQuest, habit: Habit | undefined): string | null {
  if (quest.status === "cleared") {
    return null;
  }
  const target = formatTarget(quest.target, quest.measure, quest.unit);
  if (quest.kind === "recovery" && habit && getStreakHealth(habit.streak) === "fractured") {
    return quest.measure === "checkin"
      ? `Streak fractured on "${quest.habitName}". Clear this recovery quest to mend it for full EXP.`
      : `Streak fractured on "${quest.habitName}". Recovery target set to ${target} — clear to mend for full EXP.`;
  }
  if (quest.kind === "step_down") {
    return quest.measure === "checkin"
      ? `Streak broken on "${quest.habitName}". Next quest resets to a fresh start; rank holds.`
      : `Streak broken on "${quest.habitName}". Target stepped down to ${target}; rank holds.`;
  }
  return null;
}
