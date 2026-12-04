import { useState } from "react";
import { MAX_ACTIVE_HABITS, type NewHabitInput } from "../game";
import { ErrorAlert, JsonFilePicker } from "./controls";
import { HabitForm } from "./HabitForm";
import { MEASURE_LABELS, formatTarget, formatWeightWithExp } from "./format";
import { useAsyncAction } from "./hooks";

interface AwakeningViewProps {
  onAwaken: (hunterName: string, habits: NewHabitInput[]) => Promise<void>;
  onImportBackup: (json: string) => Promise<void>;
}

export function AwakeningView({ onAwaken, onImportBackup }: AwakeningViewProps) {
  const [hunterName, setHunterName] = useState("");
  const [drafts, setDrafts] = useState<NewHabitInput[]>([]);
  const [adding, setAdding] = useState(true);
  const awaken = useAsyncAction();
  const restore = useAsyncAction();
  const busy = awaken.busy || restore.busy;
  const canAddMore = drafts.length < MAX_ACTIVE_HABITS;

  const removeDraft = (index: number) => {
    const next = drafts.filter((_, i) => i !== index);
    setDrafts(next);
    if (next.length === 0) setAdding(true);
  };

  return (
    <main className="ll-awakening-shell">
      <div className="ll-awakening-frame">
        <header className="ll-awakening-header">
          <p className="ll-kicker">SYSTEM // AWAKENING</p>
          <h1 className="ll-display-title">LifeLevel</h1>
          <p className="ll-lead">
            Name your craft. Each dawn at <span className="ll-mono">04:00</span>, the System locks up to{" "}
            <span className="ll-mono">{MAX_ACTIVE_HABITS}</span> daily quests. Clearing them raises your rank.
          </p>
        </header>

        <section className="ll-card" aria-labelledby="awakening-identity-heading">
          <div className="ll-card-head">
            <span className="ll-step-tag ll-mono">01</span>
            <h2 id="awakening-identity-heading" className="ll-card-title">
              Identity
            </h2>
          </div>
          <div className="ll-field">
            <label className="ll-label" htmlFor="hunter-name-input">
              Hunter name
            </label>
            <input
              id="hunter-name-input"
              className="ll-input"
              type="text"
              value={hunterName}
              onChange={(e) => {
                setHunterName(e.target.value);
                awaken.setError(null);
              }}
              placeholder="Enter your name"
              maxLength={40}
              autoComplete="off"
              autoFocus
            />
          </div>
        </section>

        <section className="ll-card" aria-labelledby="awakening-loadout-heading">
          <div className="ll-card-head">
            <span className="ll-step-tag ll-mono">02</span>
            <div className="ll-card-head-text">
              <h2 id="awakening-loadout-heading" className="ll-card-title">
                Initial Loadout
              </h2>
              <span className="ll-slot-counter ll-mono">
                {drafts.length} / {MAX_ACTIVE_HABITS} SLOTS
              </span>
            </div>
          </div>

          <p className="ll-subcopy">
            Start with one to three habits. Three is the maximum loadout — you can add, retire, or replace habits
            later.
          </p>

          {drafts.length > 0 && (
            <ul className="ll-plain-list ll-draft-list" aria-label="Registered habits">
              {drafts.map((draft, index) => (
                <li key={`${draft.name}-${index}`} className="ll-row-item">
                  <div className="ll-draft-meta">
                    <div className="ll-draft-title-row">
                      <span className="ll-draft-name">{draft.name}</span>
                      {draft.physical && <span className="ll-tag ll-tag--stone">Physical</span>}
                    </div>
                    <div className="ll-draft-sub ll-mono">
                      {MEASURE_LABELS[draft.measure]} &middot; {formatTarget(draft.target, draft.measure, draft.unit)}{" "}
                      &middot; {formatWeightWithExp(draft.weight)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ll-btn ll-btn--ghost ll-btn--sm"
                    onClick={() => removeDraft(index)}
                    aria-label={`Remove ${draft.name}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          {adding && canAddMore ? (
            <div className="ll-subpanel">
              <HabitForm
                mode="create"
                submitLabel={
                  drafts.length === 0 ? "Add First Habit" : `Add Habit (${drafts.length + 1} of ${MAX_ACTIVE_HABITS})`
                }
                cancelLabel="Done adding"
                onCancel={drafts.length > 0 ? () => setAdding(false) : undefined}
                onSubmit={(input) => {
                  setDrafts([...drafts, input]);
                  setAdding(false);
                  awaken.setError(null);
                }}
                busy={busy}
              />
            </div>
          ) : canAddMore ? (
            <button type="button" className="ll-btn ll-btn--secondary ll-btn--full" onClick={() => setAdding(true)}>
              + Add Another Habit ({drafts.length}/{MAX_ACTIVE_HABITS})
            </button>
          ) : (
            <p className="ll-inline-note">All {MAX_ACTIVE_HABITS} loadout slots are filled.</p>
          )}
        </section>

        <ErrorAlert message={awaken.error} />

        <div className="ll-awakening-cta">
          <button
            type="button"
            className="ll-btn ll-btn--primary ll-btn--lg ll-btn--full"
            onClick={() => void awaken.run(() => onAwaken(hunterName, drafts))}
            disabled={busy || drafts.length === 0 || !hunterName.trim()}
          >
            {awaken.busy
              ? "Locking Today's Quests..."
              : `Awaken & Lock ${drafts.length === 1 ? "Today's Quest" : "Today's Quests"}`}
          </button>
          {drafts.length === 0 && <p className="ll-cta-hint">Add at least one habit above to unlock Awakening.</p>}
        </div>

        <footer className="ll-awakening-restore">
          <p className="ll-subcopy">Already have a hunter record on another device?</p>
          <JsonFilePicker
            className="ll-btn ll-btn--ghost ll-btn--sm"
            disabled={busy}
            onPick={(file) => void restore.run(async () => onImportBackup(await file.text()))}
          >
            Restore from JSON Backup
          </JsonFilePicker>
          <ErrorAlert label="Backup rejected:" message={restore.error} />
        </footer>
      </div>
    </main>
  );
}
