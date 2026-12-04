import { createInitialStreak } from "./streak";
import {
  MAX_ACTIVE_HABITS,
  type Habit,
  type HabitMeasure,
  type NewHabitInput,
  type Profile,
  type UpdateHabitInput,
} from "./types";

function requireName(name: string, label: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new Error(`${label} cannot be empty.`);
  }
  return trimmed;
}

function normalizeTarget(measure: HabitMeasure, target: number): number {
  if (measure === "checkin") {
    return 1;
  }
  if (!Number.isFinite(target) || target < 1) {
    throw new Error("Habit target must be at least 1.");
  }
  return Math.round(target);
}

function normalizeUnit(unit: string | undefined): string | undefined {
  return unit?.trim() || undefined;
}

export function createProfile(name: string, now: Date): Profile {
  return {
    id: "hunter",
    name: requireName(name, "Hunter name"),
    awakenedAt: now.toISOString(),
    lifetimeExp: 0,
    lastRecallWeekKey: null,
  };
}

export function getActiveHabits(habits: readonly Habit[]): Habit[] {
  return habits.filter((habit) => habit.status === "active");
}

export function canAddHabit(habits: readonly Habit[]): boolean {
  return getActiveHabits(habits).length < MAX_ACTIVE_HABITS;
}

export function createHabit(
  input: NewHabitInput,
  existingHabits: readonly Habit[],
  now: Date,
  id: string = crypto.randomUUID(),
): Habit {
  if (!canAddHabit(existingHabits)) {
    throw new Error(
      `Active habit loadout is full (maximum ${MAX_ACTIVE_HABITS}). Retire a habit first.`,
    );
  }
  return {
    id,
    name: requireName(input.name, "Habit name"),
    measure: input.measure,
    target: normalizeTarget(input.measure, input.target),
    unit: normalizeUnit(input.unit),
    weight: input.weight,
    physical: input.physical,
    proofSource: input.proofSource ?? (input.measure === "duration" ? "timer" : "honor"),
    status: "active",
    createdAt: now.toISOString(),
    retiredAt: null,
    streak: createInitialStreak(),
  };
}

/** Today's locked quest keeps its snapshot; the edit applies from the next lock. */
export function updateHabit(habit: Habit, updates: UpdateHabitInput): Habit {
  if (habit.status === "retired") {
    throw new Error(`Cannot update retired habit "${habit.name}".`);
  }
  return {
    ...habit,
    name: updates.name === undefined ? habit.name : requireName(updates.name, "Habit name"),
    target:
      updates.target === undefined ? habit.target : normalizeTarget(habit.measure, updates.target),
    unit: "unit" in updates ? normalizeUnit(updates.unit) : habit.unit,
    weight: updates.weight ?? habit.weight,
    physical: updates.physical ?? habit.physical,
    proofSource: updates.proofSource ?? habit.proofSource,
  };
}

/** Retired habits keep their record and every past quest. */
export function retireHabit(habit: Habit, now: Date): Habit {
  if (habit.status === "retired") {
    return habit;
  }
  return { ...habit, status: "retired", retiredAt: now.toISOString() };
}

export function replaceHabit(
  habits: readonly Habit[],
  retireHabitId: string,
  input: NewHabitInput,
  now: Date,
  newHabitId?: string,
): { retired: Habit; created: Habit } {
  const old = habits.find((habit) => habit.id === retireHabitId && habit.status === "active");
  if (!old) {
    throw new Error(`No active habit "${retireHabitId}" to replace.`);
  }
  const retired = retireHabit(old, now);
  const afterRetire = habits.map((habit) => (habit === old ? retired : habit));
  return { retired, created: createHabit(input, afterRetire, now, newHabitId) };
}
