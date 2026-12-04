import {
  calculateQuestExp,
  getFullClearExp,
  parseDayKey,
  type DayKey,
  type Habit,
  type HabitMeasure,
  type HabitWeight,
  type LockedQuest,
  type QuestKind,
  type QuestStatus,
  type StreakHealth,
} from "../game";
import type { ProofSource } from "../proof";

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatMeasureLabel(measure: HabitMeasure): string {
  switch (measure) {
    case "checkin":
      return "Check-in";
    case "count":
      return "Count";
    case "duration":
      return "Duration";
  }
}

export function formatWeightLabel(weight: HabitWeight): string {
  switch (weight) {
    case "standard":
      return "Standard";
    case "hard":
      return "Hard";
    case "brutal":
      return "Brutal";
  }
}

export function formatWeightWithExp(weight: HabitWeight): string {
  return `${formatWeightLabel(weight)} · +${getFullClearExp(weight)} EXP`;
}

export function formatQuestKindLabel(kind: QuestKind): string {
  switch (kind) {
    case "standard":
      return "Daily";
    case "recovery":
      return "Recovery · 60%";
    case "step_down":
      return "Step-Down";
  }
}

export function formatQuestStatusLabel(status: QuestStatus): string {
  switch (status) {
    case "open":
      return "Open";
    case "partial":
      return "Partial";
    case "cleared":
      return "Cleared";
    case "missed":
      return "Missed";
  }
}

export function formatStreakHealthLabel(health: StreakHealth): string {
  switch (health) {
    case "intact":
      return "Intact";
    case "fractured":
      return "Fractured";
    case "broken":
      return "Broken";
  }
}

export function formatProofSourceLabel(source: ProofSource): string {
  switch (source) {
    case "honor":
      return "Honor";
    case "timer":
      return "Timer";
    case "camera":
      return "Camera";
    case "health":
      return "Health";
  }
}

/**
 * Formats a target value with its measure and optional unit.
 */
export function formatTarget(
  target: number,
  measure: HabitMeasure,
  unit?: string,
): string {
  if (measure === "checkin") {
    return "Daily check-in";
  }
  if (unit && unit.trim().length > 0) {
    return `${target} ${unit.trim()}`;
  }
  if (measure === "duration") {
    return `${target} min`;
  }
  return `${target}`;
}

/**
 * Formats reported progress against a quest target (e.g. "12 / 20 reps").
 */
export function formatQuestProgress(quest: LockedQuest): string {
  if (quest.measure === "checkin") {
    return quest.status === "cleared" ? "Confirmed" : "Unconfirmed";
  }
  const suffix = quest.unit
    ? ` ${quest.unit}`
    : quest.measure === "duration"
      ? " min"
      : "";
  return `${quest.reportedAmount} / ${quest.target}${suffix}`;
}

/**
 * Formats a DayKey ("YYYY-MM-DD") into a human-friendly calendar heading ("Thu, Dec 3").
 */
export function formatDayHeading(dayKey: DayKey): string {
  try {
    const { year, month, day } = parseDayKey(dayKey);
    const localDate = new Date(year, month - 1, day, 12, 0, 0, 0);
    const weekday = WEEKDAY_SHORT[localDate.getDay()] ?? "";
    const monthName = MONTH_SHORT[month - 1] ?? "";
    return `${weekday}, ${monthName} ${day}`;
  } catch {
    return dayKey;
  }
}

/**
 * Formats an ISO timestamp into a concise local date ("Dec 3, 2026").
 */
export function formatShortDate(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp;
  }
  const monthName = MONTH_SHORT[date.getMonth()] ?? "";
  return `${monthName} ${date.getDate()}, ${date.getFullYear()}`;
}

/**
 * Formats milliseconds remaining until the next 04:00 dawn as "HH:MM:SS".
 */
export function formatDawnCountdown(msUntilDawn: number): string {
  const safeMs = Number.isFinite(msUntilDawn) ? Math.max(0, msUntilDawn) : 0;
  const totalSeconds = Math.ceil(safeMs / 1_000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * A recovery notice only holds while its habit is still fractured: Recall can mend the
 * fracture after today's recovery quest was locked, and the notice must not outlive it.
 */
export function getSystemNotices(
  todayQuests: readonly LockedQuest[],
  habits: readonly Habit[],
): string[] {
  const notices = new Set<string>();
  for (const quest of todayQuests) {
    if (!quest.systemNotice || quest.status === "cleared") continue;
    const habit = habits.find((h) => h.id === quest.habitId);
    if (quest.kind === "recovery" && habit?.streak.health !== "fractured") continue;
    notices.add(quest.systemNotice);
  }
  return [...notices];
}

export interface ReportPreview {
  valid: boolean;
  resultingTotal: number;
  isFullClear: boolean;
  isPartialClear: boolean;
  totalExpForQuest: number;
  expDelta: number;
  advancesStreak: boolean;
  mendsFracture: boolean;
}

/**
 * Computes an exact, side-effect-free preview of what reporting `rawAmount` will award
 * using the pure EXP helpers from `src/game/rank.ts`.
 */
export function previewQuestReport(
  quest: LockedQuest,
  rawAmount: number,
  mode: "total" | "increment",
  isHabitFractured: boolean,
): ReportPreview {
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
    return {
      valid: false,
      resultingTotal: quest.reportedAmount,
      isFullClear: false,
      isPartialClear: false,
      totalExpForQuest: quest.expAwarded,
      expDelta: 0,
      advancesStreak: false,
      mendsFracture: false,
    };
  }

  const candidateTotal =
    mode === "increment" ? quest.reportedAmount + rawAmount : rawAmount;
  const resultingTotal = Math.max(quest.reportedAmount, candidateTotal);
  const fullExp = getFullClearExp(quest.weight);
  const isFullClear = resultingTotal >= quest.target;
  const calculatedExp = calculateQuestExp(resultingTotal, quest.target, quest.weight);
  const totalExpForQuest = Math.min(fullExp, Math.max(quest.expAwarded, calculatedExp));
  const expDelta = Math.max(0, totalExpForQuest - quest.expAwarded);

  return {
    valid: true,
    resultingTotal,
    isFullClear,
    isPartialClear: !isFullClear,
    totalExpForQuest,
    expDelta,
    advancesStreak: isFullClear,
    mendsFracture: isFullClear && isHabitFractured,
  };
}
