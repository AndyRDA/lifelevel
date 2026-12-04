import { useState } from "react";
import {
  MAX_ACTIVE_HABITS,
  getStreakHealth,
  type Habit,
  type LockedQuest,
  type NewHabitInput,
  type UpdateHabitInput,
} from "../game";
import { ErrorAlert } from "./controls";
import { HabitForm } from "./HabitForm";
import { MEASURE_LABELS, STREAK_HEALTH_LABELS, formatShortDate, formatTarget, formatWeightWithExp } from "./format";
import { useAsyncAction } from "./hooks";

interface LoadoutViewProps {
  activeHabits: Habit[];
  retiredHabits: Habit[];
  todayQuests: LockedQuest[];
  onAddHabit: (input: NewHabitInput) => Promise<void>;
  onEditHabit: (habitId: string, updates: UpdateHabitInput) => Promise<void>;
  onRetireHabit: (habitId: string) => Promise<void>;
  onReplaceHabit: (retireHabitId: string, input: NewHabitInput) => Promise<void>;
}

type Panel = { kind: "add" } | { kind: "edit" | "replace" | "retire"; habitId: string } | null;

export function LoadoutView({
  activeHabits,
  retiredHabits,
  todayQuests,
  onAddHabit,
  onEditHabit,
  onRetireHabit,
  onReplaceHabit,
}: LoadoutViewProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const action = useAsyncAction();
  const canAddMore = activeHabits.length < MAX_ACTIVE_HABITS;

  const openPanel = (next: Panel) => {
    action.setError(null);
    setPanel(next);
  };

  const submit = async (work: () => Promise<void>) => {
    if (await action.run(work)) setPanel(null);
  };

  const panelFor = (habitId: string) =>
    panel && panel.kind !== "add" && panel.habitId === habitId ? panel.kind : null;

  return (
    <div className="ll-view-stack">
      <header className="ll-section-header">
        <div>
          <p className="ll-kicker">LOADOUT &middot; MAX {MAX_ACTIVE_HABITS}</p>
          <h1 className="ll-section-title">Active Habits</h1>
        </div>
        <span className="ll-slot-counter ll-mono">
          {activeHabits.length} / {MAX_ACTIVE_HABITS} SLOTS
        </span>
      </header>

      <p className="ll-subcopy">
        Three habits keep the System focused. Changing a target applies from tomorrow at{" "}
        <span className="ll-mono">04:00</span> — today&apos;s locked quest stays fixed.
      </p>

      <ErrorAlert message={action.error} />

      {activeHabits.length === 0 ? (
        <section className="ll-card ll-empty-card">
          <p className="ll-card-title">Loadout is empty</p>
          <p className="ll-subcopy">
            Register up to {MAX_ACTIVE_HABITS} habits to generate today&apos;s locked quests.
          </p>
        </section>
      ) : (
        <ul className="ll-plain-list ll-loadout-list">
          {activeHabits.map((habit) => {
            const todayQuest = todayQuests.find((quest) => quest.habitId === habit.id);
            const health = getStreakHealth(habit.streak);
            const open = panelFor(habit.id);

            return (
              <li key={habit.id} className="ll-card ll-habit-card">
                <div className="ll-habit-top">
                  <div>
                    <h2 className="ll-habit-name">{habit.name}</h2>
                    <p className="ll-habit-spec ll-mono">
                      {MEASURE_LABELS[habit.measure]} &middot; {formatTarget(habit.target, habit.measure, habit.unit)}{" "}
                      &middot; {formatWeightWithExp(habit.weight)}
                    </p>
                  </div>
                  {habit.physical && <span className="ll-tag ll-tag--stone">Physical</span>}
                </div>

                {todayQuest && todayQuest.target !== habit.target && (
                  <div className="ll-inline-note ll-inline-note--amber ll-mono">
                    Today locked at {formatTarget(todayQuest.target, todayQuest.measure, todayQuest.unit)} &middot;
                    Tomorrow: {formatTarget(habit.target, habit.measure, habit.unit)}
                  </div>
                )}

                <div className="ll-habit-stats ll-mono">
                  <span className={`ll-streak-badge ll-streak-badge--${health}`}>
                    Streak {habit.streak.current}d ({STREAK_HEALTH_LABELS[health]})
                  </span>
                  <span>Best {habit.streak.best}d</span>
                </div>

                {open === "edit" && (
                  <div className="ll-subpanel">
                    <p className="ll-kicker">EDIT HABIT</p>
                    <HabitForm
                      mode="edit"
                      habit={habit}
                      todayLockedTarget={todayQuest?.target ?? null}
                      submitLabel="Save for Tomorrow"
                      onCancel={() => openPanel(null)}
                      onSubmit={(updates) => submit(() => onEditHabit(habit.id, updates))}
                      busy={action.busy}
                    />
                  </div>
                )}

                {open === "replace" && (
                  <div className="ll-subpanel">
                    <p className="ll-kicker">RETIRE &amp; REPLACE</p>
                    <HabitForm
                      mode="create"
                      notice={`Retiring "${habit.name}" preserves all past quest logs and EXP. The replacement habit locks immediately for today.`}
                      submitLabel={`Retire "${habit.name}" & Lock New`}
                      onCancel={() => openPanel(null)}
                      onSubmit={(input) => submit(() => onReplaceHabit(habit.id, input))}
                      busy={action.busy}
                    />
                  </div>
                )}

                {open === "retire" && (
                  <div className="ll-subpanel">
                    <p className="ll-inline-note">
                      Retire <strong>{habit.name}</strong> from your active loadout? Past logs, EXP, and best streak (
                      <span className="ll-mono">{habit.streak.best}d</span>) stay permanently in your chronicle.
                    </p>
                    <div className="ll-form-actions">
                      <button
                        type="button"
                        className="ll-btn ll-btn--ghost ll-btn--sm"
                        onClick={() => openPanel(null)}
                        disabled={action.busy}
                      >
                        Keep Active
                      </button>
                      <button
                        type="button"
                        className="ll-btn ll-btn--danger ll-btn--sm"
                        onClick={() => void submit(() => onRetireHabit(habit.id))}
                        disabled={action.busy}
                      >
                        {action.busy ? "Retiring..." : "Confirm Retire"}
                      </button>
                    </div>
                  </div>
                )}

                {!open && (
                  <div className="ll-habit-actions">
                    <button
                      type="button"
                      className="ll-btn ll-btn--secondary ll-btn--sm"
                      onClick={() => openPanel({ kind: "edit", habitId: habit.id })}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ll-btn ll-btn--ghost ll-btn--sm"
                      onClick={() => openPanel({ kind: "replace", habitId: habit.id })}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      className="ll-btn ll-btn--ghost ll-btn--sm"
                      onClick={() => openPanel({ kind: "retire", habitId: habit.id })}
                    >
                      Retire
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!canAddMore ? (
        <div className="ll-inline-note">
          All {MAX_ACTIVE_HABITS} active slots are filled. Use <strong>Replace</strong> or <strong>Retire</strong> on
          an active habit to swap your loadout.
        </div>
      ) : panel?.kind === "add" ? (
        <section className="ll-card" aria-label="Register New Habit">
          <p className="ll-kicker">NEW LOADOUT SLOT</p>
          <h2 className="ll-card-title">Register Habit</h2>
          <HabitForm
            mode="create"
            submitLabel="Register & Lock Today"
            onCancel={() => openPanel(null)}
            onSubmit={(input) => submit(() => onAddHabit(input))}
            busy={action.busy}
          />
        </section>
      ) : (
        <button
          type="button"
          className="ll-btn ll-btn--primary ll-btn--full"
          onClick={() => openPanel({ kind: "add" })}
        >
          + Register Habit ({activeHabits.length}/{MAX_ACTIVE_HABITS})
        </button>
      )}

      {retiredHabits.length > 0 && (
        <section className="ll-retired-section" aria-labelledby="retired-habits-heading">
          <div className="ll-section-header">
            <div>
              <p className="ll-kicker">ARCHIVE</p>
              <h2 id="retired-habits-heading" className="ll-section-title">
                Retired Habits
              </h2>
            </div>
            <span className="ll-slot-counter ll-mono">{retiredHabits.length}</span>
          </div>
          <ul className="ll-plain-list">
            {retiredHabits.map((habit) => (
              <li key={habit.id} className="ll-row-item ll-retired-item">
                <div>
                  <div className="ll-retired-name">{habit.name}</div>
                  <div className="ll-retired-meta ll-mono">
                    {MEASURE_LABELS[habit.measure]} &middot; {formatTarget(habit.target, habit.measure, habit.unit)}{" "}
                    &middot; Best {habit.streak.best}d
                  </div>
                </div>
                {habit.retiredAt && (
                  <span className="ll-retired-date ll-mono">Retired {formatShortDate(habit.retiredAt)}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
