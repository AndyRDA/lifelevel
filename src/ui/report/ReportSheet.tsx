import { useEffect, useRef, useState, type RefObject } from "react";
import {
  getFullClearExp,
  getStreakHealth,
  type ActiveTimer,
  type Habit,
  type LockedQuest,
  type Proof,
  type ReportMode,
} from "../../game";
import { ErrorAlert, SegmentedRadio } from "../controls";
import { QUEST_KIND_LABELS, formatQuestProgress, formatTarget, formatWeightWithExp } from "../format";
import { useAsyncAction } from "../hooks";
import { AmountForm } from "./AmountForm";
import { HoldToConfirm } from "./HoldToConfirm";
import { TimerPanel } from "./TimerPanel";

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), [href], [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside the dialog, closes on Escape, and hands focus back to the opener on unmount. */
function useDialogFocus(dialogRef: RefObject<HTMLElement | null>, onEscape: () => void) {
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      (dialog.querySelector<HTMLElement>(FOCUSABLE) ?? dialog).focus();
    }
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [dialogRef]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (e.key === "Escape") {
        onEscape();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) {
        e.preventDefault();
      } else if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [dialogRef, onEscape]);
}

export interface ReportSheetProps {
  quest: LockedQuest;
  habit: Habit;
  timer: ActiveTimer | null;
  onClose: () => void;
  onReport: (questId: string, proof: Proof, mode: ReportMode) => Promise<void>;
  onStartTimer: (questId: string) => Promise<void>;
  onCancelTimer: (questId: string) => Promise<void>;
  onStopTimer: (questId: string) => Promise<boolean>;
}

export function ReportSheet({
  quest,
  habit,
  timer,
  onClose,
  onReport,
  onStartTimer,
  onCancelTimer,
  onStopTimer,
}: ReportSheetProps) {
  const action = useAsyncAction();
  const [durationMode, setDurationMode] = useState<"timer" | "honor">("timer");
  const dialogRef = useRef<HTMLDivElement>(null);
  const fullExp = getFullClearExp(quest.weight);
  const close = () => {
    if (!action.busy) onClose();
  };
  useDialogFocus(dialogRef, close);

  const runAndClose = async (work: () => Promise<unknown>) => {
    const ok = await action.run(work);
    if (ok) onClose();
    return ok;
  };
  const reportAmount = (amount: number) =>
    runAndClose(() => onReport(quest.id, { amount, source: "honor" }, "total"));

  return (
    <div
      className="ll-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div ref={dialogRef} className="ll-sheet" role="dialog" aria-modal="true" aria-labelledby="report-sheet-title" tabIndex={-1}>
        <div className="ll-sheet-handle" aria-hidden="true" />

        <header className="ll-sheet-header">
          <div>
            <p className="ll-kicker">
              {quest.status === "cleared" ? "EXTRA LOG" : "REPORT CEREMONY"}
              {quest.kind !== "standard" && ` · ${QUEST_KIND_LABELS[quest.kind].toUpperCase()}`}
            </p>
            <h2 id="report-sheet-title" className="ll-sheet-title">
              {quest.habitName}
            </h2>
            <p className="ll-sheet-meta ll-mono">
              Target: {formatTarget(quest.target, quest.measure, quest.unit)} &middot; {formatWeightWithExp(quest.weight)}
              {quest.status === "cleared" ? " · sealed · no more EXP" : ""}
            </p>
          </div>
          <button
            type="button"
            className="ll-icon-close"
            onClick={close}
            disabled={action.busy}
            aria-label="Close report dialog"
          >
            &times;
          </button>
        </header>

        {quest.reportedAmount > 0 && (
          <div className="ll-inline-note ll-mono">
            Already logged today: {formatQuestProgress(quest)} (+{quest.expAwarded} / {fullExp} EXP)
          </div>
        )}

        {quest.measure === "checkin" && (
          <>
            <HoldToConfirm
              label={`Hold to confirm ${quest.habitName} for +${fullExp} EXP`}
              expLabel={`+${fullExp} EXP`}
              busy={action.busy}
              idleHint={
                getStreakHealth(habit.streak) === "fractured"
                  ? "Completing this recovery check-in mends your fractured streak."
                  : "Keyboard: focus button and hold Space or Enter."
              }
              onConfirm={() => runAndClose(() => onReport(quest.id, { amount: 1, source: "honor" }, "total"))}
            />
            <ErrorAlert message={action.error} />
          </>
        )}

        {quest.measure === "count" && (
          <>
            {quest.status === "cleared" && (
              <p className="ll-inline-note">
                Quest is already sealed. Enter a higher total for today — amount updates, EXP does not.
              </p>
            )}
            <AmountForm quest={quest} habit={habit} kind="count" action={action} onSubmit={reportAmount} onCancel={close} />
          </>
        )}

        {quest.measure === "duration" && quest.status === "cleared" && (
          <>
            <p className="ll-inline-note">
              Quest is already sealed. Enter a higher total for today — amount updates, EXP does not.
            </p>
            <AmountForm quest={quest} habit={habit} kind="minutes" action={action} onSubmit={reportAmount} onCancel={close} />
          </>
        )}

        {quest.measure === "duration" && quest.status !== "cleared" && (
          <div className="ll-duration-wrap">
            <SegmentedRadio
              name="duration-mode"
              legend="Duration reporting mode"
              hideLegend
              options={[
                { value: "timer", title: "Live Timer", sub: timer ? "Running now" : "Timestamp-backed" },
                { value: "honor", title: "Honor Entry", sub: "Manual minutes · Same EXP" },
              ]}
              value={durationMode}
              onChange={(mode) => {
                setDurationMode(mode);
                action.setError(null);
              }}
            />
            {durationMode === "timer" ? (
              <TimerPanel
                quest={quest}
                habit={habit}
                timer={timer}
                action={action}
                onStart={() => void action.run(() => onStartTimer(quest.id))}
                onStop={() => void runAndClose(() => onStopTimer(quest.id))}
                onDiscard={() => void action.run(() => onCancelTimer(quest.id))}
                onClose={close}
              />
            ) : (
              <AmountForm quest={quest} habit={habit} kind="minutes" action={action} onSubmit={reportAmount} onCancel={close} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
