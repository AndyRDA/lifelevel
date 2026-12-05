import { useState, type FormEvent } from "react";
import { previewReport, type Habit, type LockedQuest } from "../../game";
import { ErrorAlert } from "../controls";
import type { AsyncAction } from "../hooks";
import { PreviewBox } from "./PreviewBox";

interface AmountFormProps {
  quest: LockedQuest;
  habit: Habit;
  /** "minutes" is the honor entry for a duration quest; same EXP as the timer. */
  kind: "count" | "minutes";
  action: AsyncAction;
  onSubmit: (amount: number) => Promise<unknown>;
  onCancel: () => void;
}

export function AmountForm({ quest, habit, kind, action, onSubmit, onCancel }: AmountFormProps) {
  const overtime = quest.status === "cleared";
  const [input, setInput] = useState(
    overtime ? String(quest.reportedAmount + 1) : quest.reportedAmount > 0 ? String(quest.target) : "",
  );
  const amount = input.trim() === "" ? Number.NaN : Math.round(Number(input));
  const outcome = previewReport(quest, habit, amount, "total");
  const continuing = quest.reportedAmount > 0;
  const belowLogged = continuing && amount > 0 && amount <= quest.reportedAmount;
  const unitSuffix = kind === "minutes" ? " min" : quest.unit ? ` ${quest.unit}` : "";

  const label =
    kind === "minutes"
      ? continuing
        ? "Total minutes completed today"
        : "Minutes completed"
      : `${continuing ? "Total done today" : "Amount completed"}${quest.unit ? ` (${quest.unit})` : ""}`;

  const submitLabel = action.busy
    ? "Recording..."
    : !outcome
      ? kind === "minutes"
        ? "Confirm Honor Entry"
        : "Confirm Report"
      : overtime || outcome.expDelta === 0
        ? "Log Extra (no additional EXP)"
        : outcome.isFullClear
          ? `${kind === "minutes" ? "Confirm Honor Clear" : "Confirm Clear"} (+${outcome.expDelta} EXP)`
          : `Log Partial (+${outcome.expDelta} EXP)`;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (outcome) void onSubmit(amount);
  };

  return (
    <form className="ll-form" onSubmit={handleSubmit} noValidate>
      <div className="ll-field">
        <div className="ll-label-row">
          <label className="ll-label" htmlFor="report-amount-input">
            {label}
          </label>
          {!overtime && (
            <button type="button" className="ll-link-btn ll-mono" onClick={() => setInput(String(quest.target))}>
              Set target ({quest.target}
              {kind === "minutes" ? " min" : ""})
            </button>
          )}
        </div>
        <input
          id="report-amount-input"
          className="ll-input ll-input--lg ll-mono"
          type="number"
          inputMode="numeric"
          min={quest.reportedAmount + 1}
          step={1}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            action.setError(null);
          }}
          placeholder={String(quest.target)}
          autoFocus
          required
        />
      </div>

      {outcome && (
        <PreviewBox
          quest={quest}
          outcome={outcome}
          note={kind === "minutes" ? "Recorded with proof source honor — same EXP as the timer." : undefined}
        />
      )}

      {belowLogged && (
        <p className="ll-inline-note">
          Already logged{" "}
          <span className="ll-mono">
            {quest.reportedAmount}
            {unitSuffix}
          </span>{" "}
          today. Enter a higher total to record additional progress.
        </p>
      )}

      <ErrorAlert message={action.error} />

      <div className="ll-form-actions">
        <button type="button" className="ll-btn ll-btn--ghost" onClick={onCancel} disabled={action.busy}>
          Cancel
        </button>
        <button type="submit" className="ll-btn ll-btn--primary" disabled={action.busy || !outcome}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
