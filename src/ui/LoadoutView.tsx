import { useState } from "react";
import {
  MAX_ACTIVE_HABITS,
  type Habit,
  type LockedQuest,
  type NewHabitInput,
  type UpdateHabitInput,
} from "../game";
import { HabitForm } from "./HabitForm";
import {
  formatMeasureLabel,
  formatShortDate,
  formatStreakHealthLabel,
  formatTarget,
  formatWeightWithExp,
} from "./format";

export interface LoadoutViewProps {
  activeHabits: Habit[];
  retiredHabits: Habit[];
  todayQuestsByHabitId: ReadonlyMap<string, LockedQuest>;
  canAddMore: boolean;
  onAddHabit: (input: NewHabitInput) => Promise<void>;
  onEditHabit: (habitId: string, updates: UpdateHabitInput) => Promise<void>;
  onRetireHabit: (habitId: string) => Promise<void>;
  onReplaceHabit: (
    retireHabitId: string,
    newHabitInput: NewHabitInput,
  ) => Promise<void>;
}

type PanelMode =
  | { kind: "none" }
  | { kind: "add" }
  | { kind: "edit"; habitId: string }
  | { kind: "replace"; habitId: string }
  | { kind: "confirmRetire"; habitId: string };

export function LoadoutView({
  activeHabits,
  retiredHabits,
  todayQuestsByHabitId,
  canAddMore,
  onAddHabit,
  onEditHabit,
  onRetireHabit,
  onReplaceHabit,
}: LoadoutViewProps) {
  const [panel, setPanel] = useState<PanelMode>({ kind: "none" });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const closePanel = () => {
    setPanel({ kind: "none" });
    setActionError(null);
  };

  const handleAdd = async (input: NewHabitInput) => {
    setBusy(true);
    setActionError(null);
    try {
      await onAddHabit(input);
      closePanel();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not add habit.");
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = async (habitId: string, updates: UpdateHabitInput) => {
    setBusy(true);
    setActionError(null);
    try {
      await onEditHabit(habitId, updates);
      closePanel();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update habit.");
    } finally {
      setBusy(false);
    }
  };

  const handleRetire = async (habitId: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await onRetireHabit(habitId);
      closePanel();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not retire habit.");
    } finally {
      setBusy(false);
    }
  };

  const handleReplace = async (retireHabitId: string, input: NewHabitInput) => {
    setBusy(true);
    setActionError(null);
    try {
      await onReplaceHabit(retireHabitId, input);
      closePanel();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not replace habit.");
    } finally {
      setBusy(false);
    }
  };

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

      {actionError && (
        <div className="ll-alert ll-alert--ember" role="alert">
          {actionError}
        </div>
      )}

      {/* Active Habit List */}
      {activeHabits.length === 0 ? (
        <section className="ll-card ll-empty-card">
          <p className="ll-card-title">Loadout is empty</p>
          <p className="ll-subcopy">
            Register up to {MAX_ACTIVE_HABITS} habits to generate today&apos;s locked
            quests.
          </p>
        </section>
      ) : (
        <ul className="ll-loadout-list">
          {activeHabits.map((habit) => {
            const todayQuest = todayQuestsByHabitId.get(habit.id);
            const isEditing = panel.kind === "edit" && panel.habitId === habit.id;
            const isReplacing = panel.kind === "replace" && panel.habitId === habit.id;
            const isConfirmingRetire =
              panel.kind === "confirmRetire" && panel.habitId === habit.id;

            const targetDiffersFromToday =
              todayQuest !== undefined && todayQuest.target !== habit.target;

            return (
              <li key={habit.id} className="ll-card ll-habit-card">
                <div className="ll-habit-top">
                  <div>
                    <h2 className="ll-habit-name">{habit.name}</h2>
                    <p className="ll-habit-spec ll-mono">
                      {formatMeasureLabel(habit.measure)} &middot;{" "}
                      {formatTarget(habit.target, habit.measure, habit.unit)} &middot;{" "}
                      {formatWeightWithExp(habit.weight)}
                    </p>
                  </div>

                  {habit.physical && (
                    <span className="ll-tag ll-tag--stone">Physical</span>
                  )}
                </div>

                {targetDiffersFromToday && todayQuest && (
                  <div className="ll-inline-note ll-inline-note--amber ll-mono">
                    Today locked at{" "}
                    {formatTarget(
                      todayQuest.target,
                      todayQuest.measure,
                      todayQuest.unit,
                    )}{" "}
                    &middot; Tomorrow: {formatTarget(habit.target, habit.measure, habit.unit)}
                  </div>
                )}

                <div className="ll-habit-stats ll-mono">
                  <span className={`ll-streak-badge ll-streak-badge--${habit.streak.health}`}>
                    Streak {habit.streak.current}d ({formatStreakHealthLabel(habit.streak.health)})
                  </span>
                  <span>Best {habit.streak.best}d</span>
                </div>

                {/* Inline Edit Form */}
                {isEditing && (
                  <div className="ll-subpanel">
                    <p className="ll-kicker">EDIT HABIT</p>
                    <HabitForm
                      mode="edit"
                      habit={habit}
                      todayLockedTarget={todayQuest ? todayQuest.target : null}
                      submitLabel="Save for Tomorrow"
                      onCancel={closePanel}
                      onSubmit={(updates) => handleEdit(habit.id, updates)}
                      busy={busy}
                    />
                  </div>
                )}

                {/* Inline Retire & Replace Form */}
                {isReplacing && (
                  <div className="ll-subpanel">
                    <p className="ll-kicker">RETIRE &amp; REPLACE</p>
                    <HabitForm
                      mode="create"
                      notice={`Retiring "${habit.name}" preserves all past quest logs and EXP. The replacement habit locks immediately for today.`}
                      submitLabel={`Retire "${habit.name}" & Lock New`}
                      onCancel={closePanel}
                      onSubmit={(input) => handleReplace(habit.id, input)}
                      busy={busy}
                    />
                  </div>
                )}

                {/* Inline Retire Confirmation */}
                {isConfirmingRetire && (
                  <div className="ll-subpanel">
                    <p className="ll-inline-note">
                      Retire <strong>{habit.name}</strong> from your active loadout? Past
                      logs, EXP, and best streak (<span className="ll-mono">{habit.streak.best}d</span>)
                      stay permanently in your chronicle.
                    </p>
                    <div className="ll-form-actions">
                      <button
                        type="button"
                        className="ll-btn ll-btn--ghost ll-btn--sm"
                        onClick={closePanel}
                        disabled={busy}
                      >
                        Keep Active
                      </button>
                      <button
                        type="button"
                        className="ll-btn ll-btn--danger ll-btn--sm"
                        onClick={() => void handleRetire(habit.id)}
                        disabled={busy}
                      >
                        {busy ? "Retiring..." : "Confirm Retire"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Card Action Row */}
                {!isEditing && !isReplacing && !isConfirmingRetire && (
                  <div className="ll-habit-actions">
                    <button
                      type="button"
                      className="ll-btn ll-btn--secondary ll-btn--sm"
                      onClick={() => {
                        setActionError(null);
                        setPanel({ kind: "edit", habitId: habit.id });
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="ll-btn ll-btn--ghost ll-btn--sm"
                      onClick={() => {
                        setActionError(null);
                        setPanel({ kind: "replace", habitId: habit.id });
                      }}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      className="ll-btn ll-btn--ghost ll-btn--sm"
                      onClick={() => {
                        setActionError(null);
                        setPanel({ kind: "confirmRetire", habitId: habit.id });
                      }}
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

      {/* Add New Habit (when < 3 active) */}
      {canAddMore ? (
        panel.kind === "add" ? (
          <section className="ll-card" aria-label="Register New Habit">
            <p className="ll-kicker">NEW LOADOUT SLOT</p>
            <h2 className="ll-card-title">Register Habit</h2>
            <HabitForm
              mode="create"
              submitLabel="Register & Lock Today"
              onCancel={closePanel}
              onSubmit={handleAdd}
              busy={busy}
            />
          </section>
        ) : (
          <button
            type="button"
            className="ll-btn ll-btn--primary ll-btn--full"
            onClick={() => {
              setActionError(null);
              setPanel({ kind: "add" });
            }}
          >
            + Register Habit ({activeHabits.length}/{MAX_ACTIVE_HABITS})
          </button>
        )
      ) : (
        <div className="ll-inline-note">
          All {MAX_ACTIVE_HABITS} active slots are filled. Use <strong>Replace</strong> or{" "}
          <strong>Retire</strong> on an active habit to swap your loadout.
        </div>
      )}

      {/* Retired Habits Archive */}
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

          <ul className="ll-retired-list">
            {retiredHabits.map((habit) => (
              <li key={habit.id} className="ll-retired-item">
                <div>
                  <div className="ll-retired-name">{habit.name}</div>
                  <div className="ll-retired-meta ll-mono">
                    {formatMeasureLabel(habit.measure)} &middot;{" "}
                    {formatTarget(habit.target, habit.measure, habit.unit)} &middot; Best{" "}
                    {habit.streak.best}d
                  </div>
                </div>
                {habit.retiredAt && (
                  <span className="ll-retired-date ll-mono">
                    Retired {formatShortDate(habit.retiredAt)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
