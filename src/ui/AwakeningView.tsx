import { useRef, useState, type ChangeEvent } from "react";
import {
  MAX_ACTIVE_HABITS,
  type NewHabitInput,
} from "../game";
import { BackupValidationError } from "../storage";
import { HabitForm } from "./HabitForm";
import {
  formatMeasureLabel,
  formatTarget,
  formatWeightWithExp,
} from "./format";

export interface AwakeningViewProps {
  onAwaken: (hunterName: string, initialHabits: NewHabitInput[]) => Promise<void>;
  onImportBackup: (rawJson: string) => Promise<void>;
}

export function AwakeningView({ onAwaken, onImportBackup }: AwakeningViewProps) {
  const [hunterName, setHunterName] = useState("");
  const [draftHabits, setDraftHabits] = useState<NewHabitInput[]>([]);
  const [addingHabit, setAddingHabit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canAddMore = draftHabits.length < MAX_ACTIVE_HABITS;

  const handleAddDraft = (input: NewHabitInput) => {
    setDraftHabits((prev) => [...prev, input]);
    setAddingHabit(false);
    setError(null);
  };

  const handleRemoveDraft = (index: number) => {
    setDraftHabits((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      if (next.length === 0) {
        setAddingHabit(true);
      }
      return next;
    });
  };

  const handleAwaken = async () => {
    setError(null);
    const trimmed = hunterName.trim();
    if (!trimmed) {
      setError("Enter a name to register your status.");
      return;
    }
    if (draftHabits.length === 0) {
      setError("Register at least one habit (up to three) before awakening.");
      return;
    }

    setBusy(true);
    try {
      await onAwaken(trimmed, draftHabits);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete awakening.");
      setBusy(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImportError(null);
    setBusy(true);
    try {
      const text = await file.text();
      await onImportBackup(text);
    } catch (err) {
      if (err instanceof BackupValidationError) {
        setImportError(err.message);
      } else {
        setImportError(
          err instanceof Error ? err.message : "Could not import backup file.",
        );
      }
      setBusy(false);
    }
  };

  return (
    <main className="ll-awakening-shell">
      <div className="ll-awakening-frame">
        <header className="ll-awakening-header">
          <p className="ll-kicker">SYSTEM // AWAKENING</p>
          <h1 className="ll-display-title">LifeLevel</h1>
          <p className="ll-lead">
            Name your craft. Each dawn at <span className="ll-mono">04:00</span>, the
            System locks up to <span className="ll-mono">{MAX_ACTIVE_HABITS}</span>{" "}
            daily quests. Clearing them raises your rank.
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
                if (error) setError(null);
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
                {draftHabits.length} / {MAX_ACTIVE_HABITS} SLOTS
              </span>
            </div>
          </div>

          <p className="ll-subcopy">
            Start with one to three habits. Three is the maximum loadout — you can add,
            retire, or replace habits later.
          </p>

          {draftHabits.length > 0 && (
            <ul className="ll-draft-list" aria-label="Registered habits">
              {draftHabits.map((draft, idx) => (
                <li key={`${draft.name}-${idx}`} className="ll-draft-item">
                  <div className="ll-draft-meta">
                    <div className="ll-draft-title-row">
                      <span className="ll-draft-name">{draft.name}</span>
                      {draft.physical && (
                        <span className="ll-tag ll-tag--stone">Physical</span>
                      )}
                    </div>
                    <div className="ll-draft-sub ll-mono">
                      {formatMeasureLabel(draft.measure)} &middot;{" "}
                      {formatTarget(draft.target, draft.measure, draft.unit)} &middot;{" "}
                      {formatWeightWithExp(draft.weight)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ll-btn ll-btn--ghost ll-btn--sm"
                    onClick={() => handleRemoveDraft(idx)}
                    aria-label={`Remove ${draft.name}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}

          {addingHabit && canAddMore ? (
            <div className="ll-subpanel">
              <HabitForm
                mode="create"
                submitLabel={
                  draftHabits.length === 0
                    ? "Add First Habit"
                    : `Add Habit (${draftHabits.length + 1} of ${MAX_ACTIVE_HABITS})`
                }
                cancelLabel="Done adding"
                onCancel={draftHabits.length > 0 ? () => setAddingHabit(false) : undefined}
                onSubmit={handleAddDraft}
                busy={busy}
              />
            </div>
          ) : canAddMore ? (
            <button
              type="button"
              className="ll-btn ll-btn--secondary ll-btn--full"
              onClick={() => setAddingHabit(true)}
            >
              + Add Another Habit ({draftHabits.length}/{MAX_ACTIVE_HABITS})
            </button>
          ) : (
            <p className="ll-inline-note">
              All {MAX_ACTIVE_HABITS} loadout slots are filled.
            </p>
          )}
        </section>

        {error && (
          <div className="ll-alert ll-alert--ember" role="alert">
            {error}
          </div>
        )}

        <div className="ll-awakening-cta">
          <button
            type="button"
            className="ll-btn ll-btn--primary ll-btn--lg ll-btn--full"
            onClick={handleAwaken}
            disabled={busy || draftHabits.length === 0 || !hunterName.trim()}
          >
            {busy
              ? "Locking Today's Quests..."
              : `Awaken & Lock ${draftHabits.length === 1 ? "Today's Quest" : "Today's Quests"}`}
          </button>
          {draftHabits.length === 0 && (
            <p className="ll-cta-hint">
              Add at least one habit above to unlock Awakening.
            </p>
          )}
        </div>

        <footer className="ll-awakening-restore">
          <p className="ll-subcopy">
            Already have a hunter record on another device?
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="ll-sr-only"
            onChange={handleFileChange}
            aria-label="Import LifeLevel JSON backup"
          />
          <button
            type="button"
            className="ll-btn ll-btn--ghost ll-btn--sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            Restore from JSON Backup
          </button>
          {importError && (
            <div className="ll-alert ll-alert--ember" role="alert">
              <strong>Backup rejected:</strong> {importError}
            </div>
          )}
        </footer>
      </div>
    </main>
  );
}
