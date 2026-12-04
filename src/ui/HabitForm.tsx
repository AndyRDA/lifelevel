import { useState, type FormEvent } from "react";
import {
  HABIT_MEASURES,
  HABIT_WEIGHTS,
  getFullClearExp,
  type Habit,
  type HabitMeasure,
  type HabitWeight,
  type NewHabitInput,
  type UpdateHabitInput,
} from "../game";
import { ErrorAlert, SegmentedRadio } from "./controls";
import { MEASURE_LABELS, WEIGHT_LABELS, formatTarget } from "./format";
import { errorMessage } from "./hooks";

const MEASURE_HINTS: Record<HabitMeasure, string> = {
  checkin: "Hold to confirm",
  count: "Reps, pages, sets",
  duration: "Timer or minutes",
};

const DEFAULT_TARGETS: Record<HabitMeasure, string> = { checkin: "1", count: "20", duration: "25" };

const MEASURE_OPTIONS = HABIT_MEASURES.map((measure) => ({
  value: measure,
  title: MEASURE_LABELS[measure],
  sub: MEASURE_HINTS[measure],
}));

const WEIGHT_OPTIONS = HABIT_WEIGHTS.map((weight) => ({
  value: weight,
  title: WEIGHT_LABELS[weight],
  sub: <span className="ll-mono">+{getFullClearExp(weight)} EXP</span>,
}));

interface HabitFormBaseProps {
  submitLabel: string;
  cancelLabel?: string;
  onCancel?: () => void;
  busy?: boolean;
  notice?: string;
}

interface CreateHabitFormProps extends HabitFormBaseProps {
  mode: "create";
  onSubmit: (input: NewHabitInput) => Promise<unknown> | void;
}

interface EditHabitFormProps extends HabitFormBaseProps {
  mode: "edit";
  habit: Habit;
  todayLockedTarget: number | null;
  onSubmit: (updates: UpdateHabitInput) => Promise<unknown> | void;
}

export type HabitFormProps = CreateHabitFormProps | EditHabitFormProps;

export function HabitForm(props: HabitFormProps) {
  const habit = props.mode === "edit" ? props.habit : null;
  const [name, setName] = useState(habit?.name ?? "");
  const [measure, setMeasure] = useState<HabitMeasure>(habit?.measure ?? "count");
  const [targetInput, setTargetInput] = useState(habit ? String(habit.target) : DEFAULT_TARGETS.count);
  const [unit, setUnit] = useState(habit?.unit ?? "");
  const [weight, setWeight] = useState<HabitWeight>(habit?.weight ?? "standard");
  const [physical, setPhysical] = useState(habit?.physical ?? false);
  const [formError, setFormError] = useState<string | null>(null);

  const changeMeasure = (next: HabitMeasure) => {
    setMeasure(next);
    setFormError(null);
    if (next === "checkin" || !targetInput || Number(targetInput) <= 1) {
      setTargetInput(DEFAULT_TARGETS[next]);
    }
    if (next === "checkin") {
      setUnit("");
    } else if (next === "duration" && !unit.trim()) {
      setUnit("min");
    } else if (next === "count" && unit.trim().toLowerCase() === "min") {
      setUnit("");
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError("Give this habit a name in your own words.");
      return;
    }
    const target = measure === "checkin" ? 1 : Math.round(Number(targetInput));
    if (!Number.isFinite(target) || target < 1) {
      setFormError("Daily target must be at least 1.");
      return;
    }
    const fields = {
      name: name.trim(),
      target,
      unit: measure === "checkin" ? undefined : unit.trim() || undefined,
      weight,
      physical,
    };
    try {
      await (props.mode === "edit" ? props.onSubmit(fields) : props.onSubmit({ ...fields, measure }));
    } catch (err) {
      setFormError(errorMessage(err));
    }
  };

  return (
    <form className="ll-form" onSubmit={handleSubmit} noValidate>
      {props.notice && (
        <div className="ll-inline-note" role="note">
          {props.notice}
        </div>
      )}

      {habit && props.mode === "edit" && props.todayLockedTarget !== null && (
        <div className="ll-inline-note ll-inline-note--amber" role="note">
          Today&apos;s quest is already locked at{" "}
          <span className="ll-mono">{formatTarget(props.todayLockedTarget, habit.measure, habit.unit)}</span>.
          Target edits take effect tomorrow at <span className="ll-mono">04:00</span>.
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

      {habit ? (
        <div className="ll-field">
          <span className="ll-label">Measure (locked after registration)</span>
          <div className="ll-readonly-pill">{MEASURE_LABELS[measure]}</div>
        </div>
      ) : (
        <SegmentedRadio
          name="habit-measure"
          legend="Measure"
          options={MEASURE_OPTIONS}
          value={measure}
          onChange={changeMeasure}
        />
      )}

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

      <SegmentedRadio
        name="habit-weight"
        legend="Quest weight"
        options={WEIGHT_OPTIONS}
        value={weight}
        onChange={setWeight}
      />

      <label className="ll-check-card">
        <input type="checkbox" checked={physical} onChange={(e) => setPhysical(e.target.checked)} />
        <span className="ll-check-copy">
          <span className="ll-check-title">Physical habit</span>
          <span className="ll-check-desc">
            Mirrors into Body stat and reserves the future camera / health proof slot.
          </span>
        </span>
      </label>

      <ErrorAlert message={formError} />

      <div className="ll-form-actions">
        {props.onCancel && (
          <button type="button" className="ll-btn ll-btn--ghost" onClick={props.onCancel} disabled={props.busy}>
            {props.cancelLabel ?? "Cancel"}
          </button>
        )}
        <button type="submit" className="ll-btn ll-btn--primary" disabled={props.busy}>
          {props.busy ? "Saving..." : props.submitLabel}
        </button>
      </div>
    </form>
  );
}
