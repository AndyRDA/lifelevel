import type { ProofSource } from "../proof/types";
import {
  MAX_ACTIVE_HABITS,
  type Habit,
  type HabitMeasure,
  type HabitStreakState,
  type NewHabitInput,
  type Profile,
  type UpdateHabitInput,
} from "./types";

function generateHabitId(now: Date, existingHabits: readonly Habit[]): string {
  const existingIds = new Set(existingHabits.map((h) => h.id));
  const stamp = now.getTime().toString(36);
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const rand = Math.floor(Math.random() * 1_679_616)
      .toString(36)
      .padStart(4, "0");
    const candidate = `hab_${stamp}_${rand}`;
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }
  return `hab_${stamp}_${existingHabits.length + 1}`;
}

function defaultProofSourceForMeasure(measure: HabitMeasure): ProofSource {
  return measure === "duration" ? "timer" : "honor";
}

function normalizeTarget(measure: HabitMeasure, target: number): number {
  if (measure === "checkin") {
    return 1;
  }

  if (!Number.isFinite(target) || target < 1) {
    throw new Error("Habit target must be a positive number of at least 1.");
  }

  return Math.round(target);
}

function normalizeUnit(unit: string | undefined): string | undefined {
  if (unit === undefined) {
    return undefined;
  }
  const trimmed = unit.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Creates a clean initial streak state for a newly registered habit.
 */
export function createInitialStreakState(): HabitStreakState {
  return {
    current: 0,
    best: 0,
    health: "intact",
    consecutiveMisses: 0,
    stepDownLevel: 0,
    lastEvaluatedDayKey: null,
    lastClearedDayKey: null,
    lastPenaltyNotice: null,
  };
}

/**
 * Awakens a new hunter profile with 0 lifetime EXP and no spent Recall.
 */
export function createProfile(name: string, now: Date): Profile {
  const trimmedName = name.trim();
  if (trimmedName.length === 0) {
    throw new Error("Hunter name cannot be empty.");
  }
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to createProfile.");
  }

  return {
    id: "hunter",
    name: trimmedName,
    awakenedAt: now.toISOString(),
    lifetimeExp: 0,
    lastRecallWeekKey: null,
    lastActiveDayKey: null,
  };
}

/**
 * Returns only currently active habits from a habit list.
 */
export function getActiveHabits(habits: readonly Habit[]): Habit[] {
  return habits.filter((habit) => habit.status === "active");
}

/**
 * Returns only retired habits from a habit list.
 */
export function getRetiredHabits(habits: readonly Habit[]): Habit[] {
  return habits.filter((habit) => habit.status === "retired");
}

/**
 * Returns true if the active loadout has room for another habit (< MAX_ACTIVE_HABITS).
 */
export function canAddHabit(habits: readonly Habit[]): boolean {
  return getActiveHabits(habits).length < MAX_ACTIVE_HABITS;
}

/**
 * Registers a new active habit into the hunter's loadout (enforcing max 3 active habits).
 * Does not mutate `existingHabits`; returns the new `Habit` object.
 */
export function createHabit(
  input: NewHabitInput,
  existingHabits: readonly Habit[],
  now: Date,
  id?: string,
): Habit {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to createHabit.");
  }

  if (!canAddHabit(existingHabits)) {
    throw new Error(
      `Active habit loadout is full (maximum ${MAX_ACTIVE_HABITS}). Retire a habit before registering another.`,
    );
  }

  const trimmedName = input.name.trim();
  if (trimmedName.length === 0) {
    throw new Error("Habit name cannot be empty.");
  }

  const habitId = id ? id.trim() : generateHabitId(now, existingHabits);
  if (habitId.length === 0) {
    throw new Error("Habit id cannot be empty.");
  }
  if (existingHabits.some((h) => h.id === habitId)) {
    throw new Error(`A habit with id "${habitId}" already exists.`);
  }

  const normalizedUnit = normalizeUnit(input.unit);

  return {
    id: habitId,
    name: trimmedName,
    measure: input.measure,
    target: normalizeTarget(input.measure, input.target),
    ...(normalizedUnit !== undefined ? { unit: normalizedUnit } : {}),
    weight: input.weight,
    physical: input.physical,
    proofSource: input.proofSource ?? defaultProofSourceForMeasure(input.measure),
    status: "active",
    createdAt: now.toISOString(),
    retiredAt: null,
    streak: createInitialStreakState(),
  };
}

/**
 * Updates an active habit's configuration for future days.
 * Never modifies already-locked quests for today; returns a new `Habit` object.
 */
export function updateHabit(habit: Habit, updates: UpdateHabitInput): Habit {
  if (habit.status === "retired") {
    throw new Error(`Cannot update retired habit "${habit.name}".`);
  }

  let nextName = habit.name;
  if (updates.name !== undefined) {
    const trimmed = updates.name.trim();
    if (trimmed.length === 0) {
      throw new Error("Habit name cannot be empty.");
    }
    nextName = trimmed;
  }

  const nextTarget =
    updates.target !== undefined
      ? normalizeTarget(habit.measure, updates.target)
      : habit.target;

  const nextUnit =
    "unit" in updates ? normalizeUnit(updates.unit) : habit.unit;

  const updated: Habit = {
    ...habit,
    name: nextName,
    target: nextTarget,
    weight: updates.weight ?? habit.weight,
    physical: updates.physical ?? habit.physical,
    proofSource: updates.proofSource ?? habit.proofSource,
    streak: { ...habit.streak },
  };

  if (nextUnit !== undefined) {
    updated.unit = nextUnit;
  } else {
    delete updated.unit;
  }

  return updated;
}

/**
 * Retires a habit from the active loadout while preserving its record and historical logs.
 * Idempotent if the habit is already retired.
 */
export function retireHabit(habit: Habit, now: Date): Habit {
  if (Number.isNaN(now.getTime())) {
    throw new Error("Invalid Date passed to retireHabit.");
  }

  if (habit.status === "retired") {
    return {
      ...habit,
      streak: { ...habit.streak },
    };
  }

  return {
    ...habit,
    status: "retired",
    retiredAt: now.toISOString(),
    streak: { ...habit.streak },
  };
}

export interface ReplaceHabitResult {
  habits: Habit[];
  retiredHabit: Habit;
  createdHabit: Habit;
}

/**
 * Atomically retires one active habit and registers a replacement habit,
 * keeping the retired habit (and all of its past quest logs) intact.
 */
export function replaceHabit(
  habits: readonly Habit[],
  retireHabitId: string,
  newHabitInput: NewHabitInput,
  now: Date,
  newHabitId?: string,
): ReplaceHabitResult {
  const targetIndex = habits.findIndex((h) => h.id === retireHabitId);
  if (targetIndex === -1) {
    throw new Error(`Habit "${retireHabitId}" not found.`);
  }

  const targetHabit = habits[targetIndex];
  if (!targetHabit || targetHabit.status === "retired") {
    throw new Error(`Habit "${retireHabitId}" is already retired.`);
  }

  const retiredHabit = retireHabit(targetHabit, now);
  const afterRetire = habits.map((h, idx) => (idx === targetIndex ? retiredHabit : h));
  const createdHabit = createHabit(newHabitInput, afterRetire, now, newHabitId);

  return {
    habits: [...afterRetire, createdHabit],
    retiredHabit,
    createdHabit,
  };
}
