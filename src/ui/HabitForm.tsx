import { useState, type FormEvent } from "react";
import {
  getFullClearExp,
  type Habit,
  type HabitMeasure,
  type HabitWeight,
  type NewHabitInput,
  type UpdateHabitInput,
} from "../game";
import { formatMeasureLabel, formatWeightLabel } from "./format";

const MEASURES: readonly {
  value: HabitMeasure;
  label: string;
  hint: string;
}[] = [
  { value: "checkin", label: "Check-in", hint: "Hold to confirm" },
  { value: "count", label: "Count", hint: "Reps, pages, sets" },
  { value: "duration", label: "Duration", hint: "Timer or minutes" },
];

const WEIGHTS: readonly HabitWeight[] = ["standard", "hard", "brutal"];

export interface HabitFormValues {
  name: string;
  measure: HabitMeasure;
  target: number;
  unit?: string;
  weight: HabitWeight;
  physical: boolean;
}

interface HabitFormBaseProps {
  submitLabel: string;
  cancelLabel?: string;
  onCancel?: () => void;
  busy?: boolean;
  notice?: string;
}

interface CreateHabitFormProps extends HabitFormBaseProps {
  mode: "create";
  initialValues?: Partial<HabitFormValues>;
  onSubmit: (input: NewHabitInput) => Promise<void> | void;
}

interface EditHabitFormProps extends HabitFormBaseProps {
  mode: "edit";
  habit: Habit;
  todayLockedTarget?: number | null;
  onSubmit: (updates: UpdateHabitInput) => Promise<void> | void;
}

export type HabitFormProps = CreateHabitFormProps | EditHabitFormProps;

export function HabitForm(props: HabitFormProps) {
  const isEdit = props.mode === "edit";
  const initialMeasure: HabitMeasure = isEdit
    ? props.habit.measure
    : (props.initialValues?.measure ?? "count");

  const [name, setName] = useState(
    isEdit ? props.habit.name : (props.initialValues?.name ?? ""),
  );
  const [measure, setMeasure] = useState<HabitMeasure>(initialMeasure);
  const [targetInput, setTargetInput] = useState(() => {
    if (isEdit) return String(props.habit.target);
    if (props.initialValues?.target !== undefined) {
      return String(props.initialValues.target);
    }
    return initialMeasure === "duration" ? "25" : initialMeasure === "count" ? "20" : "1";
  });
  const [unit, setUnit] = useState(
    isEdit
      ? (props.habit.unit ?? "")
      : (props.initialValues?.unit ?? (initialMeasure === "duration" ? "min" : "")),
  );
  const [weight, setWeight] = useState<HabitWeight>(
    isEdit ? props.habit.weight : (props.initialValues?.weight ?? "standard"),
  );
  const [physical, setPhysical] = useState<boolean>(
    isEdit ? props.habit.physical : (props.initialValues?.physical ?? false),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const handleMeasureChange = (next: HabitMeasure) => {
    if (isEdit) return;
    setMeasure(next);
    setFormError(null);
    if (next === "checkin") {
      setTargetInput("1");
      setUnit("");
    } else if (next === "duration") {
      if (!targetInput || Number(targetInput) <= 1) {
        setTargetInput("25");
      }
      if (!unit.trim()) {
        setUnit("min");
      }
    } else {
      if (!targetInput || Number(targetInput) <= 1) {
        setTargetInput("20");
      }
      if (unit.trim().toLowerCase() === "min") {
        setUnit("");
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Give this habit a name in your own words.");
      return;
    }

    let parsedTarget = 1;
    if (measure !== "checkin") {
      parsedTarget = Math.round(Number(targetInput));
      if (!Number.isFinite(parsedTarget) || parsedTarget < 1) {
        setFormError("Daily target must be at least 1.");
        return;
      }
    }

    const trimmedUnit = measure === "checkin" ? undefined : unit.trim() || undefined;

    try {
      if (props.mode === "edit") {
        const updates: UpdateHabitInput = {
          name: trimmedName,
          target: parsedTarget,
          unit: trimmedUnit,
          weight,
          physical,
        };
        await props.onSubmit(updates);
      } else {
        const input: NewHabitInput = {
          name: trimmedName,
          measure,
          target: parsedTarget,
          ...(trimmedUnit !== undefined ? { unit: trimmedUnit } : {}),
          weight,
          physical,
        };
        await props.onSubmit(input);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save habit.");
    }
  };

  return (
    <form className="ll-form" onSubmit={handleSubmit} noValidate>
      {props.notice && (
        <div className="ll-inline-note" role="note">
          {props.notice}
        </div>
      )}

      {isEdit && props.todayLockedTarget !== undefined && props.todayLockedTarget !== null && (
        <div className="ll-inline-note ll-inline-note--amber" role="note">
          Today&apos;s quest is already locked at{" "}
          <span className="ll-mono">
            {measure === "checkin"
              ? "check-in"
              : `${props.todayLockedTarget}${props.habit.unit ? ` ${props.habit.unit}` : measure === "duration" ? " min" : ""}`}
          </span>
          . Target edits take effect tomorrow at <span className="ll-mono">04:00</span>.
        </div>
      )}

      <div className="ll-field">
        <label className="ll-label" htmlFor="habit-name-input">
          Habit name
        </label>
        <input
          id="habit-name-input"
          className="ll-input"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder='e.g. "Squats", "Pages of the book", "Deep work"'
          maxLength={60}
          autoComplete="off"
          required
        />
      </div>

      <div className="ll-field">
        <span className="ll-label">
          Measure{isEdit ? " (locked after registration)" : ""}
        </span>
        {isEdit ? (
          <div className="ll-readonly-pill">{formatMeasureLabel(measure)}</div>
        ) : (
          <div className="ll-seg-grid ll-seg-grid--3" role="radiogroup" aria-label="Habit measure">
            {MEASURES.map((opt) => {
              const selected = measure === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`ll-seg-btn${selected ? " is-selected" : ""}`}
                  onClick={() => handleMeasureChange(opt.value)}
                >
                  <span className="ll-seg-title">{opt.label}</span>
                  <span className="ll-seg-sub">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {measure !== "checkin" && (
        <div className="ll-field-row">
          <div className="ll-field">
            <label className="ll-label" htmlFor="habit-target-input">
              {measure === "duration" ? "Daily minutes" : "Daily target"}
            </label>
            <input
              id="habit-target-input"
              className="ll-input ll-mono"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              required
            />
          </div>

          <div className="ll-field">
            <label className="ll-label" htmlFor="habit-unit-input">
              Unit <span className="ll-muted-inline">(optional)</span>
            </label>
            <input
              id="habit-unit-input"
              className="ll-input"
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder={measure === "duration" ? "min" : "reps, pages..."}
              maxLength={20}
              autoComplete="off"
            />
          </div>
        </div>
      )}

      <div className="ll-field">
        <span className="ll-label">Quest weight</span>
        <div className="ll-seg-grid ll-seg-grid--3" role="radiogroup" aria-label="Quest weight">
          {WEIGHTS.map((w) => {
            const selected = weight === w;
            return (
              <button
                key={w}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`ll-seg-btn${selected ? " is-selected" : ""}`}
                onClick={() => setWeight(w)}
              >
                <span className="ll-seg-title">{formatWeightLabel(w)}</span>
                <span className="ll-seg-sub ll-mono">+{getFullClearExp(w)} EXP</span>
              </button>
            );
          })}
        </div>
      </div>

      <label className="ll-check-card">
        <input
          type="checkbox"
          checked={physical}
          onChange={(e) => setPhysical(e.target.checked)}
        />
        <span className="ll-check-copy">
          <span className="ll-check-title">Physical habit</span>
          <span className="ll-check-desc">
            Mirrors into Body stat and reserves the future camera / health proof slot.
          </span>
        </span>
      </label>

      {formError && (
        <div className="ll-alert ll-alert--ember" role="alert">
          {formError}
        </div>
      )}

      <div className="ll-form-actions">
        {props.onCancel && (
          <button
            type="button"
            className="ll-btn ll-btn--ghost"
            onClick={props.onCancel}
            disabled={props.busy}
          >
            {props.cancelLabel ?? "Cancel"}
          </button>
        )}
        <button
          type="submit"
          className="ll-btn ll-btn--primary"
          disabled={props.busy}
        >
          {props.busy ? "Saving..." : props.submitLabel}
        </button>
      </div>
    </form>
  );
}
